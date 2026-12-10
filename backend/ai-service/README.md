# PetNova self-hosted AI service

This service runs pretrained YOLOS and CLIP models on your own machine or server. YOLOS directly detects common animals (including dogs, cats, birds, cows, horses, and sheep); CLIP provides a broader species fallback and creates matching embeddings. Neither model sends pet photos to an external inference provider. Verified pet photos and records are saved to your configured Supabase project.

## Run locally
```bash
cd backend/ai-service
py -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:SUPABASE_URL="https://YOUR-PROJECT.supabase.co"
$env:SUPABASE_ANON_KEY="YOUR-PUBLISHABLE-KEY"
$env:SUPABASE_SERVICE_ROLE_KEY="YOUR-SERVICE-ROLE-KEY"
$env:ALLOWED_ORIGINS="http://localhost:5173"
uvicorn main:app --host 0.0.0.0 --port 8000
```
Set `VITE_AI_URL=http://localhost:8000` in `frontend/.env`. The model files are downloaded from Hugging Face on first startup; inference then runs locally. For production, host this service yourself over HTTPS, restrict `ALLOWED_ORIGINS` to your website, and set the production `VITE_AI_URL` to that URL. Keep the service-role key only in the AI service's server-side environment.

## Deploy
Build and run the container on infrastructure you control:
`docker build -t petnova-ai . && docker run -p 8000:8000 petnova-ai`

## Environment variables
| Variable | Purpose |
|---|---|
| `ALLOWED_ORIGINS` | Comma-separated site URLs allowed by CORS (default `*`; set to your domain in production) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Required to validate signed-in users and confirmed e-mail addresses |
| `SUPABASE_SERVICE_ROLE_KEY` | Required for verified registration and re-verification. Keep only in the AI host's server-side secret settings; never put it in frontend variables or Git |
| `PET_THRESHOLD` | Pet probability needed to accept a photo (default `0.60`) |
| `DETECTOR_THRESHOLD` | Minimum YOLOS object-detection confidence (default `0.35`) |
| `PET_DETECTOR_MODEL` | Local object detector model ID (default `hustvl/yolos-small`) |
| `CLIP_MODEL` | Default `openai/clip-vit-base-patch32`. Any 512-d CLIP model (e.g. `openai/clip-vit-base-patch16`) works without schema changes |

Users do not choose the animal type during registration. AI identifies **Dog**, **Cat**, **Bird**, **Cow**, **Goat**, **Horse**, **Rabbit**, **Sheep**, **Pig**, or supported smaller domestic pets (shown as **Other**). YOLOS handles common COCO animal classes; CLIP is used when the detector does not recognize an animal. All photos must be recognized as the same type; non-pet photos and inconsistent types are rejected. Registration requires a pet name, colour, gender, distinctive marks, and at least one photo. Breed is optional, and the service saves it only when AI identifies the animal as a dog.

The detector threshold is configurable with `DETECTOR_THRESHOLD` (default `0.35`); `PET_THRESHOLD` controls the CLIP fallback (default `0.60`). These pretrained models are not perfect; validate their predictions with representative local pet photos before relying on them.

## Accuracy
YOLOS and CLIP species checks and image similarities are not a guarantee of species or identity. Collect and evaluate real pet photos, including different angles, before relying on matches; tune detection and matching thresholds using those results.
