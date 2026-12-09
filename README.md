# PetNova

**Every Paw Deserves to Find Its Way Home.**
Pet finding, identification, recovery and rescue platform. Launch market: Bengaluru, then India.

## What's in the box
Frontend and backend are separate, so you can fix either one on its own.

| Folder | What it is |
|---|---|
| `frontend/` | The website: React 18 + Vite + Tailwind, installable on phones (PWA). Pages are in `frontend/src/pages`, shared pieces in `frontend/src/components`, logic in `frontend/src/lib` |
| `backend/supabase/schema.sql` | Database: tables, Row Level Security, license numbers, matching and alert functions, storage |
| `backend/supabase/hardening.sql` | Security add-on: QR-tag spam limits, rate limits, tighter public permissions. Run after `schema.sql` |
| `backend/supabase/seed.sql` | Optional demo rows (badged "Demo", excluded from statistics) |
| `backend/supabase/functions/send-push` | Edge Function that delivers push alerts to phones |
| `frontend/functions/` | Cloudflare Pages Functions: server-side pet-photo checks, match embeddings, and private Supabase writes |
| `backend/ai-service/` | Optional legacy Python/FastAPI AI service; not required for the Cloudflare deployment |

## Setup
### Run your own copy
Every copy of PetNova needs its own Supabase project, so test data never ends up in someone else's database.
1. Create a Supabase project. Under *Authentication > Providers > Email*, make sure **Confirm email is ON**. In *SQL Editor*, run `backend/supabase/schema.sql`, then `backend/supabase/hardening.sql`.
2. Copy `frontend/.env.example` to `frontend/.env`, then replace `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with that project's URL and public publishable key. Never put a `service_role` or secret key in the frontend or GitHub.
3. From `frontend/`, run `npm install` and `npm run dev`.

**Cloudflare AI setup.** The secure registration endpoints are Pages Functions in `frontend/functions/`; they call Cloudflare Workers AI and Supabase from the server. In the Cloudflare Pages project, add a Workers AI binding named `AI`, server-side variables `SUPABASE_URL` and `SUPABASE_ANON_KEY`, and the secret `SUPABASE_SECRET_KEY` using the Supabase secret API key (`sb_secret_...`). Do not prefix these server values with `VITE_`, and never put the secret key in frontend code or Git. Workers AI currently includes a free daily allocation; on the Free plan, requests fail after it is exhausted rather than being billed. See [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) and [Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/).

**Admin for a project you own.** Sign up and confirm your e-mail, then in that project's SQL Editor run `update profiles set role = 'admin' where id = '<your auth user id>';`.

If the schema was already run before its table grants were added, do not rerun the full schema; run these grants in the Supabase SQL Editor, then run `backend/supabase/hardening.sql`. Row-level security policies still control which rows and actions are allowed:

```sql
grant select on all tables in schema public to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
```

Keep email confirmation enabled and the schema's row-level security policies in place. Add each deployed site's allowed redirect URL under Supabase *Authentication > URL Configuration*.

For an existing project, do not rerun `schema.sql`; deploy the updated Cloudflare Pages Functions and configure their AI binding/secrets, then run the current `backend/supabase/hardening.sql` in the SQL Editor. It labels existing embeddings as legacy CLIP, adds model-version fields, and revokes direct browser pet writes, so registration will remain unavailable until the new function and migration are both active. It does not change existing pet/report details or Supabase Auth. Do not enable Supabase CAPTCHA until the frontend sends CAPTCHA tokens.

### GitHub and configuration safety
* Upload the source folders, SQL schema, public assets, lockfile, README, `.gitignore`, and `frontend/.env.example`.
* Do not upload `frontend/.env`, `node_modules/`, `dist/`, Python virtual environments, or any service-role, webhook, or VAPID private key. `.gitignore` excludes local environment files and generated dependencies/build output.
* The Supabase URL and publishable key are public browser configuration (they ship inside the built website), but they should point at your own project and are kept out of the repository. Never replace the publishable key with a `service_role` key.

### Cloudflare Pages deployment
1. Connect the GitHub repository to Cloudflare Pages and set the root directory to `frontend`, the build command to `npm run build`, and the build output directory to `dist`.
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` using your own project's public values from Supabase *Project Settings > API*. Never use a `service_role` key or any other secret in frontend build variables. Remove any old `VITE_AI_URL` build variable so analysis uses the free Pages Function by default.
3. In the Pages project, select each environment under *Settings > Bindings > Add > Workers AI* and name the binding `AI`. Add server-side `SUPABASE_URL` and `SUPABASE_ANON_KEY` as text variables, and `SUPABASE_SECRET_KEY` as a secret under *Settings > Variables and Secrets*. Use the Supabase secret API key (`sb_secret_...`) for `SUPABASE_SECRET_KEY`. Configure production and preview environments if both are used, then redeploy. The first call to the vision model may require accepting Meta's license; see the [Cloudflare model page](https://developers.cloudflare.com/workers-ai/models/llama-3.2-11b-vision-instruct/).
4. The current public deployment is <https://petnova-civic-ai-p.pages.dev>. In Supabase *Authentication > URL Configuration*, set the Site URL to your deployed address and add `https://petnova-civic-ai-p.pages.dev/**` to the allowed redirect URLs. Keep local redirect URLs for local testing.
5. Cloudflare Pages automatically builds and deploys commits pushed to the connected production branch. Add the deployed HTTPS address as a URL-prefix property in Google Search Console and request indexing if desired; Google decides when and whether to show it. A custom domain must be owned and pointed at Cloudflare before it can be used.

After a new account confirms its email, PetNova offers to register a pet and upload photos, with an option to explore without registering one.

The public Registered Pets directory shows AI photo-checked and unverified pets in separate columns. Unverified listings are owner-submitted and have not passed the server-side pet/species check. Owner email/contact details, microchips, and precise location are not shown.

## Rules the platform enforces
* **Verified accounts.** Sign-up sends a confirmation e-mail. Until it is confirmed the user cannot sign in, and the database itself rejects every write from an unverified account (`is_verified()` in each policy). Use *Forgot password?* on the sign-in page to request a reset link; open it in the same browser to choose a new password.
* **Up to five pets per account.** The app shows how many you have registered and enforces the limit in both the server function and database.
* **Verified pet registration.** Every registration photo is checked by Cloudflare's vision model against the selected species. If any photo fails the check or Cloudflare AI is unavailable or out of free quota, registration is blocked and no license is issued.
* **License number for every pet,** issued automatically and never changed:

  `<species letter>-<BREED>-<6-character unique code>`, e.g. `D-LABRADOR-7K3M9Q`, `C-PERSIAN-4HX2NB`

  | D dog | C cat | B bird | O cow | G goat | H horse | R rabbit | S sheep | P pig | X other |
  |---|---|---|---|---|---|---|---|---|---|

  Cow uses **O** because **C** belongs to cat. Anyone can look a license up from *Find a Pet*, and it is printed on the QR card and tag page. The code alphabet skips 0, O, 1 and I so it is easy to read aloud.

## How matching and alerts work
1. A **lost** report is compared with all found reports. A **found** report is compared with all lost reports **and every registered pet**, so an owner is warned even before they report the pet missing. A newly registered pet is also checked against existing found reports.
2. Matches above the "Possible" threshold create AI-match records and notify both sides.
3. AI matching does not broadcast no-match reports to the community. Existing location-based nearby alerts remain controlled by each member's alert radius.
4. Alerts appear in the app instantly (live badge and toast), as phone notifications while the site is open, and, once push is configured, even when it is closed.

AI results are **suggestions, not confirmed identities**. The Cloudflare vision model checks pet/species photos; EmbeddingGemma creates 512-dimensional image embeddings. Browser CLIP is a fallback for report analysis. Embeddings from different model versions are never compared. Thresholds are stored in the `ai_settings` table and editable by admins (*Admin > AI matching*). The defaults (0.88 high, 0.78 possible) are starting points, not measured values: calibrate them with real lost/found photo pairs before relying on them.

## Mobile
* Fully responsive with a bottom navigation bar, a large "+" report button, and phone-friendly forms (photos are shrunk before upload).
* Registration, pet details, QR tags and alerts all work in the phone browser. On Android Chrome, *Settings > Install PetNova* adds it to the home screen. On iPhone use Share > Add to Home Screen (required by iOS before it allows notifications).
* **Phone notifications.** Open Settings > "Enable alerts on this device". Out of the box this shows alerts while the site is open or in the background. For alerts when the app is fully closed:
  1. Generate VAPID keys: `npx web-push generate-vapid-keys`. Put the public key in `VITE_VAPID_PUBLIC_KEY`.
  2. `cd backend && supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com WEBHOOK_SECRET=<random string>`
  3. `cd backend && supabase functions deploy send-push --no-verify-jwt`
  4. Dashboard > *Database > Webhooks*: new webhook on table `notifications`, event **Insert**, type *Supabase Edge Functions* (or HTTP) pointing to `send-push`, with header `x-webhook-secret: <the same string>`.

## Privacy
* Phone numbers live in `report_private` (owner and admin only). Finders contact owners through in-app messages.
* Report coordinates are rounded to about 110 m by a database trigger. Forms tell users to pick a landmark, not a home.
* Public pet listings and QR pages expose pet details only (name, animal type, breed, color, age, gender, photo, license, and QR marks). Public lost/found reports expose pet/report details, photos, and approximate location, but not owner IDs, contact details, microchips, embeddings, or free-text descriptions. Public sighting cards expose only the photo, time, and approximate map location.
* Notification helper functions cannot be called from the browser (spam protection).

## Known limits (please read)
* The frontend production build and browser import of the photo AI library have been verified. Full account creation, pet registration, and lost/found matching still need end-to-end verification against the live Supabase project.
* **AI accuracy is unmeasured.** Cloudflare's vision model can misclassify photos, and EmbeddingGemma is not a pet re-identification model; telling similar-looking animals apart or recognizing the same pet from another angle is unreliable. Treat matches as leads. Secure registration runs on Cloudflare Pages Functions and fails closed if server-side verification or embedding generation is unavailable. Have admins moderate reports.
* Phone verification by SMS OTP is not included (needs an SMS provider). E-mail verification is enforced.
* WhatsApp uses the standard click-to-share link. Automated WhatsApp Business messages need a Meta business account.
* Cloudflare Workers AI's Free plan has a daily inference allocation. When it is exhausted, secure pet registration and server-side AI checks fail closed until the allocation resets; browser matching fallback remains available for reports. The first use of the Llama vision model may require accepting Meta's model license in Cloudflare.
* Reports are published immediately and moderated afterwards by admins.
* Distance filtering in search runs in the browser over the latest 500 reports of each type.
