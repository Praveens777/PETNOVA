# PetNova self-hosted AI service

This service runs a pretrained CLIP model on your own machine or server to create 512-dimensional image embeddings for lost/found pet matching. Pet photos are processed locally and are not sent to an external inference provider.

## Run locally
```bash
cd backend/ai-service
py -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:SUPABASE_URL="https://YOUR-PROJECT.supabase.co"
$env:SUPABASE_ANON_KEY="YOUR-PUBLISHABLE-KEY"
$env:ALLOWED_ORIGINS="http://localhost:5173"
uvicorn main:app --host 0.0.0.0 --port 8000
```
Set `VITE_AI_URL=http://localhost:8000` in `frontend/.env`. Model files are downloaded from Hugging Face on first startup; inference then runs locally.

## Deploy
Build and run the container on infrastructure you control:
`docker build -t petnova-ai . && docker run -p 8000:8000 petnova-ai`

## Environment variables
| Variable | Purpose |
|---|---|
| `ALLOWED_ORIGINS` | Comma-separated site URLs allowed by CORS (default `*`; set to your domain in production) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Optional; validates signed-in user tokens on `/analyze` |
| `CLIP_MODEL` | Default `openai/clip-vit-base-patch32`. Any 512-d CLIP model (e.g. `openai/clip-vit-base-patch16`) works without schema changes |
