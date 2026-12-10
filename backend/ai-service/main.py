"""PetNova AI service (Python / FastAPI / PyTorch / YOLOS / CLIP).

POST /analyze   multipart "files" (1-5 images)
  -> per-photo pet verification + detected species, and ONE embedding (mean of the pet photos) for matching.

YOLOS detects common pet/livestock objects locally; CLIP provides a broader species fallback and image embeddings
for matching. Embeddings use horizontal-flip test-time augmentation, and several photos are averaged.

IMPORTANT: matching thresholds must be calibrated on real photo pairs before you rely on them (Admin > AI matching).
"""
import io
import os
import time
from datetime import datetime, timezone
from urllib.parse import quote
from uuid import UUID, uuid4

import httpx
import torch
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageOps
from transformers import CLIPModel, CLIPProcessor, YolosForObjectDetection, YolosImageProcessor

# The database column is vector(512). Keep a 512-d model (ViT-B/32 or ViT-B/16) unless you change the schema.
MODEL_ID = os.getenv("CLIP_MODEL", "openai/clip-vit-base-patch32")
EMBEDDING_MODEL = MODEL_ID.rsplit("/", 1)[-1].lower()
PET_THRESHOLD = float(os.getenv("PET_THRESHOLD", "0.60"))
DETECTOR_THRESHOLD = float(os.getenv("DETECTOR_THRESHOLD", "0.35"))
DETECTOR_MODEL_ID = os.getenv("PET_DETECTOR_MODEL", "hustvl/yolos-small")
MAX_FILES = 5
MAX_BYTES = 8 * 1024 * 1024
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()]
PET_SPECIES = {"Dog", "Cat", "Bird", "Cow", "Goat", "Horse", "Rabbit", "Sheep", "Pig", "Other"}

# label -> species name used by PetNova
ANIMALS = {
    "a dog": "Dog", "a puppy": "Dog", "a cat": "Cat", "a kitten": "Cat",
    "a bird": "Bird", "a parrot": "Bird", "a pigeon": "Bird",
    "a cow": "Cow", "a calf": "Cow", "a buffalo": "Cow", "an ox": "Cow",
    "a goat": "Goat", "a horse": "Horse", "a pony": "Horse", "a rabbit": "Rabbit",
    "a sheep": "Sheep", "a lamb": "Sheep", "a pig": "Pig", "a piglet": "Pig",
    "a hamster": "Other", "a guinea pig": "Other", "a tortoise": "Other",
}
NOT_PETS = [
    "a person", "a human face", "a selfie", "a car", "a motorcycle", "a building", "a landscape", "a plate of food",
    "a document with text", "a screenshot", "a cartoon drawing", "a toy", "a plant", "a piece of furniture",
    "a logo", "a wild animal in a forest", "an empty background",
]
TEMPLATES = ["a photo of {}.", "a close-up photo of {}.", "a blurry photo of {}.", "a photo of {} outdoors."]

device = "cuda" if torch.cuda.is_available() else "cpu"
model = CLIPModel.from_pretrained(MODEL_ID).to(device).eval()
processor = CLIPProcessor.from_pretrained(MODEL_ID)
detector = YolosForObjectDetection.from_pretrained(DETECTOR_MODEL_ID).to(device).eval()
detector_processor = YolosImageProcessor.from_pretrained(DETECTOR_MODEL_ID)
LABELS = list(ANIMALS) + NOT_PETS
DETECTOR_ANIMALS = {
    "bird": "Bird",
    "cat": "Cat",
    "cow": "Cow",
    "dog": "Dog",
    "horse": "Horse",
    "sheep": "Sheep",
}


@torch.no_grad()
def _text_features() -> torch.Tensor:
    rows = []
    for label in LABELS:
        tok = processor(text=[t.format(label) for t in TEMPLATES], return_tensors="pt", padding=True).to(device)
        f = _feature_tensor(model.get_text_features(**tok))
        f = f / f.norm(dim=-1, keepdim=True)
        f = f.mean(dim=0)
        rows.append(f / f.norm())
    return torch.stack(rows)


def _feature_tensor(output) -> torch.Tensor:
    if isinstance(output, torch.Tensor):
        return output
    if hasattr(output, "pooler_output") and isinstance(output.pooler_output, torch.Tensor):
        return output.pooler_output
    if isinstance(output, tuple) and output and isinstance(output[0], torch.Tensor):
        return output[0]
    raise TypeError("CLIP returned an unsupported feature output.")


TEXT = _text_features()
SCALE = model.logit_scale.exp().item()

app = FastAPI(title="PetNova AI", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["POST", "GET"], allow_headers=["*"])

_token_cache: dict[str, tuple[float, str]] = {}


async def require_verified_user(authorization: str | None) -> str | None:
    """If SUPABASE_URL and SUPABASE_ANON_KEY are set, only signed-in users with a confirmed e-mail may call the API."""
    if not (SUPABASE_URL and SUPABASE_ANON_KEY):
        return None
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Sign in required")
    token = authorization.split(" ", 1)[1]
    cached = _token_cache.get(token)
    if cached and cached[0] > time.time():
        return cached[1]
    async with httpx.AsyncClient(timeout=8) as client:
        r = await client.get(f"{SUPABASE_URL}/auth/v1/user", headers={"Authorization": f"Bearer {token}", "apikey": SUPABASE_ANON_KEY})
    if r.status_code != 200:
        raise HTTPException(401, "Invalid session")
    user = r.json()
    if not user.get("email_confirmed_at"):
        raise HTTPException(403, "Verify your e-mail address first")
    if len(_token_cache) > 2000:
        _token_cache.clear()
    _token_cache[token] = (time.time() + 60, user["id"])
    return user["id"]


def _open(data: bytes) -> Image.Image:
    try:
        img = Image.open(io.BytesIO(data))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except Exception:
        raise HTTPException(400, "One of the files is not a readable image")
    img.thumbnail((1600, 1600))
    return img


def _verified_pet_images(data_list: list[bytes], species: str | None = None) -> tuple[list[bytes], list[float], str]:
    if species is not None and species not in PET_SPECIES:
        raise HTTPException(422, "This pet type is not supported.")
    if not 1 <= len(data_list) <= 3:
        raise HTTPException(422, "Upload between 1 and 3 pet photos.")

    photos, embeddings = [], []
    detected_species = species
    for index, data in enumerate(data_list, start=1):
        if len(data) > MAX_BYTES:
            raise HTTPException(413, f"Photo {index} is larger than 8 MB.")
        image = _open(data)
        verdict, embedding = _analyze_image(image)
        if not verdict["is_pet"]:
            raise HTTPException(422, f"Photo {index} does not appear to show a pet. Upload a clear photo of your animal.")
        photo_species = verdict["detected_species"]
        if detected_species is None:
            detected_species = photo_species
        if photo_species != detected_species:
            detected = (verdict["detected_species"] or "another animal").lower()
            raise HTTPException(422, f"Photo {index} looks like {detected}, not the same animal type as the other photos. Upload photos of one pet.")
        output = io.BytesIO()
        image.save(output, format="JPEG", quality=90)
        photos.append(output.getvalue())
        embeddings.append(embedding)

    mean_embedding = torch.stack(embeddings).mean(dim=0)
    mean_embedding = (mean_embedding / mean_embedding.norm()).cpu().tolist()
    return photos, mean_embedding, detected_species


def _require_pet_write_config() -> None:
    if not (SUPABASE_URL and SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY):
        raise HTTPException(503, "Secure pet registration is not configured. Please try again later.")


async def _service_request(method: str, path: str, *, json_body=None, content: bytes | None = None, content_type: str | None = None, prefer: str | None = None):
    _require_pet_write_config()
    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
    }
    if content_type:
        headers["Content-Type"] = content_type
    if prefer:
        headers["Prefer"] = prefer
    async with httpx.AsyncClient(timeout=20) as client:
        return await client.request(method, f"{SUPABASE_URL}{path}", headers=headers, json=json_body, content=content)


async def _upload_pet_photos(user_id: str, pet_id: str, photos: list[bytes]) -> tuple[list[str], list[str]]:
    urls, paths = [], []
    try:
        for index, image in enumerate(photos, start=1):
            path = f"{user_id}/pets/{pet_id}-{index}.jpg"
            response = await _service_request(
                "POST",
                f"/storage/v1/object/pet-photos/{quote(path, safe='/')}",
                content=image,
                content_type="image/jpeg",
            )
            if response.status_code not in (200, 201):
                raise HTTPException(502, "Could not securely upload the verified pet photo. Please try again.")
            paths.append(path)
            urls.append(f"{SUPABASE_URL}/storage/v1/object/public/pet-photos/{quote(path, safe='/')}")
    except HTTPException:
        await _remove_pet_photos(paths)
        raise
    except httpx.HTTPError as error:
        await _remove_pet_photos(paths)
        raise HTTPException(502, "Could not securely upload the verified pet photo. Please try again.") from error
    return urls, paths


async def _remove_pet_photos(paths: list[str]) -> None:
    if not paths:
        return
    response = await _service_request("DELETE", "/storage/v1/object/pet-photos", json_body={"prefixes": paths})
    if response.status_code not in (200, 204):
        raise HTTPException(502, "Pet record creation failed and an uploaded photo could not be cleaned up.")


@torch.no_grad()
def _analyze_image(img: Image.Image) -> tuple[dict, torch.Tensor]:
    flipped = ImageOps.mirror(img)
    inputs = processor(images=[img, flipped], return_tensors="pt").to(device)
    feats = _feature_tensor(model.get_image_features(**inputs))
    feats = feats / feats.norm(dim=-1, keepdim=True)
    emb = feats.mean(dim=0)
    emb = emb / emb.norm()

    probs = (SCALE * (feats[0] @ TEXT.T)).softmax(dim=-1).cpu().tolist()
    species_scores: dict[str, float] = {}
    pet_probability = 0.0
    for label, p in zip(LABELS, probs):
        if label in ANIMALS:
            pet_probability += p
            species_scores[ANIMALS[label]] = species_scores.get(ANIMALS[label], 0.0) + p
    detected = max(species_scores, key=species_scores.get) if species_scores else None
    detector_inputs = detector_processor(images=img, return_tensors="pt").to(device)
    detector_outputs = detector(**detector_inputs)
    target_sizes = torch.tensor([img.size[::-1]])
    detections = detector_processor.post_process_object_detection(
        detector_outputs,
        threshold=DETECTOR_THRESHOLD,
        target_sizes=target_sizes,
    )[0]
    detected_animals = {}
    for score, label_id in zip(detections["scores"], detections["labels"]):
        label = detector.config.id2label[int(label_id)].lower()
        species = DETECTOR_ANIMALS.get(label)
        if species:
            detected_animals[species] = max(detected_animals.get(species, 0.0), float(score))
    if detected_animals:
        detected = max(detected_animals, key=detected_animals.get)
        pet_probability = detected_animals[detected]
        species_scores = detected_animals
        is_pet = True
    else:
        is_pet = pet_probability >= PET_THRESHOLD
    return (
        {
            "is_pet": is_pet,
            "pet_probability": round(pet_probability, 4),
            "detected_species": detected if is_pet else None,
            "species_scores": {k: round(v, 4) for k, v in sorted(species_scores.items(), key=lambda kv: -kv[1])[:3]},
        },
        emb,
    )


@app.get("/health")
def health():
    return {
        "ok": True,
        "model": MODEL_ID,
        "detector": DETECTOR_MODEL_ID,
        "device": device,
        "pet_threshold": PET_THRESHOLD,
        "detector_threshold": DETECTOR_THRESHOLD,
    }


@app.post("/analyze")
async def analyze(files: list[UploadFile] = File(...), authorization: str | None = Header(default=None)):
    await require_verified_user(authorization)
    if not 1 <= len(files) <= MAX_FILES:
        raise HTTPException(400, f"Send between 1 and {MAX_FILES} photos")
    photos, pet_embeddings = [], []
    for f in files:
        data = await f.read()
        if len(data) > MAX_BYTES:
            raise HTTPException(413, "Photo is larger than 8 MB")
        verdict, emb = _analyze_image(_open(data))
        photos.append(verdict)
        if verdict["is_pet"]:
            pet_embeddings.append(emb)
    embedding = None
    if pet_embeddings:
        m = torch.stack(pet_embeddings).mean(dim=0)
        embedding = (m / m.norm()).cpu().tolist()
    return {"model": MODEL_ID, "photos": photos, "embedding": embedding}


@app.post("/pets/register")
async def register_pet(
    files: list[UploadFile] = File(...),
    name: str = Form(...),
    breed: str = Form(""),
    color: str = Form(""),
    gender: str = Form(""),
    marks: str = Form(""),
    authorization: str | None = Header(default=None),
):
    user_id = await require_verified_user(authorization)
    if user_id is None:
        raise HTTPException(503, "Supabase email verification is not configured for secure pet registration.")
    _require_pet_write_config()
    if not 1 <= len(files) <= 3:
        raise HTTPException(422, "Upload between 1 and 3 pet photos.")

    name = name.strip()
    if not name or len(name) > 60:
        raise HTTPException(422, "Pet name must be between 1 and 60 characters.")
    if not color.strip() or len(color.strip()) > 80:
        raise HTTPException(422, "Colour is required and must be 80 characters or fewer.")
    if gender.strip() not in {"Female", "Male", "Unknown"}:
        raise HTTPException(422, "Choose Female, Male, or Unknown for gender.")
    if not marks.strip() or len(marks.strip()) > 300:
        raise HTTPException(422, "Describe a distinctive feature in 300 characters or fewer.")
    if len(breed.strip()) > 80:
        raise HTTPException(422, "Breed must be 80 characters or fewer.")

    data_list = []
    for index, file in enumerate(files, start=1):
        data = await file.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise HTTPException(413, f"Photo {index} is larger than 8 MB.")
        data_list.append(data)
    verified_photos, embedding, species = _verified_pet_images(data_list)
    pet_id = str(uuid4())
    urls, paths = await _upload_pet_photos(user_id, pet_id, [verified_photos[0]])
    payload = {
        "id": pet_id,
        "owner_id": user_id,
        "name": name,
        "species": species,
        "breed": (breed.strip() or None) if species == "Dog" else None,
        "color": color.strip() or None,
        "gender": gender.strip() or None,
        "marks": marks.strip() or None,
        "photo_url": urls[0],
        "embedding": f"[{','.join(str(value) for value in embedding)}]",
        "embedding_model": EMBEDDING_MODEL,
        "ai_verified_at": datetime.now(timezone.utc).isoformat(),
    }
    try:
        response = await _service_request(
            "POST",
            "/rest/v1/pets?select=id,name,species,breed,color,age,gender,photo_url,license_no,ai_verified_at",
            json_body=payload,
            prefer="return=representation",
        )
    except httpx.HTTPError as error:
        raise HTTPException(502, "The verified pet could not be saved. Please try again.") from error
    if response.status_code not in (200, 201):
        await _remove_pet_photos(paths)
        raise HTTPException(502, "The verified pet could not be saved. Please try again.")
    rows = response.json()
    if not rows:
        raise HTTPException(502, "The verified pet could not be saved. Please try again.")
    return rows[0]


@app.post("/pets/{pet_id}/verify")
async def verify_existing_pet(
    pet_id: str,
    files: list[UploadFile] = File(default=[]),
    authorization: str | None = Header(default=None),
):
    user_id = await require_verified_user(authorization)
    if user_id is None:
        raise HTTPException(503, "Supabase email verification is not configured for secure pet verification.")
    _require_pet_write_config()
    try:
        pet_uuid = str(UUID(pet_id))
    except ValueError:
        raise HTTPException(404, "Pet not found.")

    try:
        response = await _service_request(
            "GET",
            f"/rest/v1/pets?id=eq.{pet_uuid}&owner_id=eq.{user_id}&select=id,species,photo_url",
        )
    except httpx.HTTPError as error:
        raise HTTPException(502, "Could not load this pet for verification. Please try again.") from error
    if response.status_code != 200:
        raise HTTPException(502, "Could not load this pet for verification. Please try again.")
    rows = response.json()
    if not rows:
        raise HTTPException(404, "Pet not found.")
    pet = rows[0]

    new_photo_url = None
    paths: list[str] = []
    if files:
        if len(files) > 3:
            raise HTTPException(422, "Upload no more than 3 pet photos.")
        data_list = []
        for index, file in enumerate(files, start=1):
            data = await file.read(MAX_BYTES + 1)
            if len(data) > MAX_BYTES:
                raise HTTPException(413, f"Photo {index} is larger than 8 MB.")
            data_list.append(data)
        verified_photos, embedding, _ = _verified_pet_images(data_list, pet["species"])
        urls, paths = await _upload_pet_photos(user_id, pet_uuid, [verified_photos[0]])
        new_photo_url = urls[0]
    else:
        expected_prefix = f"{SUPABASE_URL}/storage/v1/object/public/pet-photos/"
        photo_url = pet.get("photo_url")
        if not isinstance(photo_url, str) or not photo_url.startswith(expected_prefix):
            raise HTTPException(422, "Upload a new clear photo to verify this pet.")
        try:
            image_data = bytearray()
            async with httpx.AsyncClient(timeout=20) as client:
                async with client.stream("GET", photo_url) as photo_response:
                    if photo_response.status_code != 200:
                        raise HTTPException(422, "The saved photo is unavailable. Upload a new clear photo to verify this pet.")
                    async for chunk in photo_response.aiter_bytes():
                        image_data.extend(chunk)
                        if len(image_data) > MAX_BYTES:
                            raise HTTPException(413, "The saved photo is larger than 8 MB. Upload a smaller clear photo.")
        except httpx.HTTPError as error:
            raise HTTPException(502, "Could not load the saved photo for verification. Please try again.") from error
        verified_photos, embedding, _ = _verified_pet_images([bytes(image_data)], pet["species"])

    payload = {
        "embedding": f"[{','.join(str(value) for value in embedding)}]",
        "embedding_model": EMBEDDING_MODEL,
        "ai_verified_at": datetime.now(timezone.utc).isoformat(),
    }
    if new_photo_url:
        payload["photo_url"] = new_photo_url
    try:
        response = await _service_request(
            "PATCH",
            f"/rest/v1/pets?id=eq.{pet_uuid}&owner_id=eq.{user_id}&select=id,name,species,breed,color,age,gender,photo_url,license_no,ai_verified_at",
            json_body=payload,
            prefer="return=representation",
        )
    except httpx.HTTPError as error:
        raise HTTPException(502, "The verified pet could not be updated. Please try again.") from error
    if response.status_code not in (200, 204):
        await _remove_pet_photos(paths)
        raise HTTPException(502, "The verified pet could not be updated. Please try again.")
    rows = response.json() if response.content else []
    if not rows:
        raise HTTPException(502, "The verified pet could not be updated. Please try again.")
    return rows[0]
