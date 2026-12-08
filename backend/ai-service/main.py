"""PetNova AI service (Python / FastAPI / PyTorch / CLIP).

POST /analyze   multipart "files" (1-5 images)
  -> per-photo pet verification + detected species, and ONE embedding (mean of the pet photos) for matching.

Why CLIP: one model gives both (a) zero-shot "is this a pet, and which animal" and (b) an image embedding that
can be compared with cosine similarity. Embeddings use horizontal-flip test-time augmentation, and several
photos of the same animal are averaged, which makes matching more stable.

IMPORTANT: matching thresholds must be calibrated on real photo pairs before you rely on them (Admin > AI matching).
"""
import io
import os
import time

import httpx
import torch
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageOps
from transformers import CLIPModel, CLIPProcessor

# The database column is vector(512). Keep a 512-d model (ViT-B/32 or ViT-B/16) unless you change the schema.
MODEL_ID = os.getenv("CLIP_MODEL", "openai/clip-vit-base-patch32")
PET_THRESHOLD = float(os.getenv("PET_THRESHOLD", "0.60"))
MAX_FILES = 5
MAX_BYTES = 8 * 1024 * 1024
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()]

# label -> species name used by PetNova
ANIMALS = {
    "a dog": "Dog", "a puppy": "Dog", "a cat": "Cat", "a kitten": "Cat",
    "a bird": "Bird", "a parrot": "Bird", "a pigeon": "Bird", "a cow": "Cow", "a calf": "Cow", "a buffalo": "Cow",
    "a goat": "Goat", "a horse": "Horse", "a rabbit": "Rabbit", "a sheep": "Sheep", "a pig": "Pig",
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
LABELS = list(ANIMALS) + NOT_PETS


@torch.no_grad()
def _text_features() -> torch.Tensor:
    rows = []
    for label in LABELS:
        tok = processor(text=[t.format(label) for t in TEMPLATES], return_tensors="pt", padding=True).to(device)
        f = model.get_text_features(**tok)
        f = f / f.norm(dim=-1, keepdim=True)
        f = f.mean(dim=0)
        rows.append(f / f.norm())
    return torch.stack(rows)


TEXT = _text_features()
SCALE = model.logit_scale.exp().item()

app = FastAPI(title="PetNova AI", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["POST", "GET"], allow_headers=["*"])

_token_cache: dict[str, float] = {}


async def require_verified_user(authorization: str | None) -> None:
    """If SUPABASE_URL and SUPABASE_ANON_KEY are set, only signed-in users with a confirmed e-mail may call the API."""
    if not (SUPABASE_URL and SUPABASE_ANON_KEY):
        return
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Sign in required")
    token = authorization.split(" ", 1)[1]
    if _token_cache.get(token, 0) > time.time():
        return
    async with httpx.AsyncClient(timeout=8) as client:
        r = await client.get(f"{SUPABASE_URL}/auth/v1/user", headers={"Authorization": f"Bearer {token}", "apikey": SUPABASE_ANON_KEY})
    if r.status_code != 200:
        raise HTTPException(401, "Invalid session")
    if not r.json().get("email_confirmed_at"):
        raise HTTPException(403, "Verify your e-mail address first")
    if len(_token_cache) > 2000:
        _token_cache.clear()
    _token_cache[token] = time.time() + 60


def _open(data: bytes) -> Image.Image:
    try:
        img = Image.open(io.BytesIO(data))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except Exception:
        raise HTTPException(400, "One of the files is not a readable image")
    img.thumbnail((1600, 1600))
    return img


@torch.no_grad()
def _analyze_image(img: Image.Image) -> tuple[dict, torch.Tensor]:
    flipped = ImageOps.mirror(img)
    inputs = processor(images=[img, flipped], return_tensors="pt").to(device)
    feats = model.get_image_features(**inputs)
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
    return (
        {
            "is_pet": pet_probability >= PET_THRESHOLD,
            "pet_probability": round(pet_probability, 4),
            "detected_species": detected if pet_probability >= PET_THRESHOLD else None,
            "species_scores": {k: round(v, 4) for k, v in sorted(species_scores.items(), key=lambda kv: -kv[1])[:3]},
        },
        emb,
    )


@app.get("/health")
def health():
    return {"ok": True, "model": MODEL_ID, "device": device, "pet_threshold": PET_THRESHOLD}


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
