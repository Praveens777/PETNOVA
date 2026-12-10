"""PetNova AI service (Python / FastAPI / PyTorch / CLIP).

POST /analyze   multipart "files" (1-5 images)
  -> ONE 512-d image embedding (mean of the uploaded photos) for visual pet matching.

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
EMBEDDING_MODEL = MODEL_ID.rsplit("/", 1)[-1].lower()
MAX_FILES = 5
MAX_BYTES = 8 * 1024 * 1024
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()]

device = "cuda" if torch.cuda.is_available() else "cpu"
model = CLIPModel.from_pretrained(MODEL_ID).to(device).eval()
processor = CLIPProcessor.from_pretrained(MODEL_ID)

app = FastAPI(title="PetNova AI", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["POST", "GET"], allow_headers=["*"])

_token_cache: dict[str, tuple[float, str]] = {}


def _feature_tensor(output) -> torch.Tensor:
    if isinstance(output, torch.Tensor):
        return output
    if hasattr(output, "pooler_output") and isinstance(output.pooler_output, torch.Tensor):
        return output.pooler_output
    if isinstance(output, tuple) and output and isinstance(output[0], torch.Tensor):
        return output[0]
    raise TypeError("CLIP returned an unsupported feature output.")


async def require_verified_user(authorization: str | None) -> str | None:
    """If SUPABASE_URL and SUPABASE_ANON_KEY are set, require a signed-in user."""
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


@torch.no_grad()
def _embed_image(img: Image.Image) -> torch.Tensor:
    flipped = ImageOps.mirror(img)
    inputs = processor(images=[img, flipped], return_tensors="pt").to(device)
    feats = _feature_tensor(model.get_image_features(**inputs))
    feats = feats / feats.norm(dim=-1, keepdim=True)
    emb = feats.mean(dim=0)
    return emb / emb.norm()


@app.get("/health")
def health():
    return {
        "ok": True,
        "model": MODEL_ID,
        "device": device,
    }


@app.post("/analyze")
async def analyze(files: list[UploadFile] = File(...), authorization: str | None = Header(default=None)):
    await require_verified_user(authorization)
    if not 1 <= len(files) <= MAX_FILES:
        raise HTTPException(400, f"Send between 1 and {MAX_FILES} photos")
    embeddings = []
    for f in files:
        data = await f.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise HTTPException(413, "Photo is larger than 8 MB")
        embeddings.append(_embed_image(_open(data)))
    m = torch.stack(embeddings).mean(dim=0)
    embedding = (m / m.norm()).cpu().tolist()
    return {"model": MODEL_ID, "embedding_model": EMBEDDING_MODEL, "embedding": embedding}
