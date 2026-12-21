# PetNova

**Every Paw Deserves to Find Its Way Home.**  
Pet registration, QR identification, lost/found reporting, community recovery feed, AI visual matching, and rescue coordination. Launch market: Bengaluru, then India.

Live branch preview: <https://petnova-the-saver.tourmaline-whistle.workers.dev/>  
Repository: <https://github.com/Praveens777/PETNOVA> (branch `ai_updates`)

---

## Project structure

| Path | Purpose |
|---|---|
| `frontend/` | React 18 + Vite + Tailwind CSS PWA (`src/pages`, `src/components`, `src/lib`, `src/styles`) |
| `backend/supabase/schema.sql` | Core PostgreSQL + `pgvector` schema, license generator, matching RPCs, RLS policies, and `pet-photos` storage bucket |
| `backend/supabase/hardening.sql` | Rate limits, QR scan spam protection, model-versioned embeddings, and least-privilege `anon` column grants |
| `backend/supabase/migrations/002_migrate_petnova_features.sql` | Multi-angle pet photos, per-pet privacy controls, atomic `register_pet_full` RPC, QR rotation, confirmation-gated community posts, `found_pet_reports`, and recovery audit logs |
| `backend/supabase/seed.sql` | Optional demo records (`is_demo = true`, excluded from live platform stats) |
| `backend/supabase/functions/send-push` | Supabase Edge Function for Web Push phone/browser notifications |
| `backend/ai-service/` | Optional self-hosted FastAPI + PyTorch CLIP embedding server (`VITE_AI_URL`) |

---

## Features in `ai_updates`

- **Verified Accounts & Auth UX:** Email + password sign-up/sign-in with email verification enforced by `is_verified()` in RLS, password reset flow (`/reset-password`), and password visibility toggle (`PasswordInput`).
- **Pet Registration & QR Tags:** Up to 5 pets per account (`enforce_pet_account_limit()`), multi-angle photos (`front_view`, `left_side`, `right_side`, `back_view`, `full_body`, `face_closeup`, `distinctive_markings`), per-pet privacy settings, automatic license numbers (`<SPECIES>-<BREED>-<6CHAR>`), and rotatable QR collar tags (`/pet/identify/:token`, `/q/:code`).
- **Confirmation-Gated Missing Pet Posts & Community Feed:** Owners preview and confirm missing-pet drafts before publishing to `/feed`, with likes, comments, saves, shares, abuse reporting, and reunion status tracking.
- **Found Pet Reporting & AI Matching:** Scan a QR tag (`/scan`), search by License / Pet ID, or capture/upload photos (`/found-pet`, `/match`) using 512-d CLIP embeddings (`@xenova/transformers` in-browser by default, or optional self-hosted `backend/ai-service/`). Matches require manual owner review (`verify_ai_match`).
- **Rescue, Sightings, Emergencies & Admin:** Sightings map, verified rescue org directory (`/rescue`), emergency reporting (`/emergency`), success stories (`/stories`), and admin moderation/calibration dashboard (`/admin`).

---

## Setup (Supabase + Local Frontend)

### 1. Database setup (Supabase)
1. Create a Supabase project (with `pgvector` support) and enable **Authentication > Providers > Email > Confirm email**.
2. Open the Supabase **SQL Editor** and run these three scripts **in order**:
   1. `backend/supabase/schema.sql`
   2. `backend/supabase/hardening.sql`
   3. `backend/supabase/migrations/002_migrate_petnova_features.sql`
3. Under **Authentication > URL Configuration**, set **Site URL** to `https://petnova-the-saver.tourmaline-whistle.workers.dev/` and add `https://petnova-the-saver.tourmaline-whistle.workers.dev/**` (plus `http://localhost:5173/**` for local dev) to **Redirect URLs**.
4. To grant admin access after confirming your account email:
   ```sql
   update public.profiles set role = 'admin' where id = '<YOUR_AUTH_USER_ID>';
   ```

### 2. Local frontend setup
1. Copy `frontend/.env.example` to `frontend/.env` (never commit `frontend/.env`):
   - `VITE_SUPABASE_URL` — your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` — your Supabase publishable/anon key (never `service_role`)
   - `VITE_VAPID_PUBLIC_KEY` — optional Web Push public key
   - `VITE_AI_URL` — optional self-hosted AI service URL (leave blank to use browser CLIP AI)
2. Install dependencies and start the dev server:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

### 3. Cloudflare Pages deployment (`ai_updates`)
1. Connect `Praveens777/PETNOVA` to Cloudflare Pages:
   - **Root directory:** `frontend`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
2. In Cloudflare Pages **Settings > Environment variables** (for the `ai_updates` Preview branch), set:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - Optional: `VITE_VAPID_PUBLIC_KEY`, `VITE_AI_URL`
3. Never place `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE_KEY`, or `WEBHOOK_SECRET` in frontend env vars or Git.

---

## Optional: Phone Push & Self-Hosted AI

- **Web Push (`backend/supabase/functions/send-push`):**
  1. Generate keys: `npx web-push generate-vapid-keys` and set `VITE_VAPID_PUBLIC_KEY` in the frontend env.
  2. Set Edge Function secrets:
     ```bash
     cd backend
     supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com WEBHOOK_SECRET=<random-secret>
     supabase functions deploy send-push --no-verify-jwt
     ```
  3. Add a Database Webhook on `public.notifications` (**Insert**) targeting `send-push` with header `x-webhook-secret`.
- **Self-Hosted CLIP Service (`backend/ai-service/`):** See [`backend/ai-service/README.md`](backend/ai-service/README.md).

---

## Git & Security Rules

- **Tracked in Git:** `frontend/src/`, `frontend/public/`, `frontend/index.html`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/.env.example`, `backend/`, `.gitignore`, `LICENSE`, and `README.md`.
- **Ignored / Never Commit:** `frontend/.env`, `.env.*`, `frontend/dist/`, `frontend/node_modules/`, `.venv/`, `*.pem`, `*.key`, `*.sqlite`, `*.db`, `.supabase/`, and any secret keys (`service_role`, `VAPID_PRIVATE_KEY`, `WEBHOOK_SECRET`).

---

## Known Limits

- AI visual matching uses 512-d CLIP embeddings (`ai_settings` default thresholds: `0.88` high, `0.78` possible) and provides suggestions only — always verify identity before handing over a pet.
- SMS OTP phone verification is not built in; email verification is enforced.
- Client-side distance filtering evaluates the latest 500 approved/reunited reports of each type.

---

## License

Licensed under the [MIT License](LICENSE) — Copyright (c) 2026 Praveen s (`Praveens777`).
