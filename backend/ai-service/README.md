# Optional legacy PetNova AI service (Python)

The active Cloudflare deployment uses Pages Functions and Workers AI in `frontend/functions/`. This optional Python service is retained for local experiments and alternative hosting; it is not required for Cloudflare registration or public listing.

## Run locally
```bash
cd backend/ai-service
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```
Then set `VITE_AI_URL=http://localhost:8000` in `frontend/.env`.

## Deploy
Any container host works (Render, Railway, Fly.io, Google Cloud Run, a small VPS):
`docker build -t petnova-ai . && docker run -p 8000:8000 petnova-ai`

## Environment variables
| Variable | Purpose |
|---|---|
| `ALLOWED_ORIGINS` | Comma-separated site URLs allowed by CORS (default `*`; set to your domain in production) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Required to validate signed-in users and confirmed e-mail addresses |
| `SUPABASE_SERVICE_ROLE_KEY` | Required for verified registration and re-verification. Keep only in the AI host's server-side secret settings; never put it in frontend variables or Git |
| `PET_THRESHOLD` | Pet probability needed to accept a photo (default `0.60`) |
| `CLIP_MODEL` | Default `openai/clip-vit-base-patch32`. Any 512-d CLIP model (e.g. `openai/clip-vit-base-patch16`) works without schema changes |

## Without this service
The Cloudflare Pages Functions handle pet registration and verification. This legacy service is only used for report-analysis requests when `VITE_AI_URL` is explicitly configured.

## Accuracy
CLIP species checks and image similarities are not a guarantee of identity. Collect and evaluate real pet photos, including different angles, before relying on matches; tune `PET_THRESHOLD` and the matching thresholds using those results.
