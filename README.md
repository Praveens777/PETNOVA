# PetNova

**Every Paw Deserves to Find Its Way Home.**
An all-in-one pet finding, identification, recovery and rescue platform. Launch market: Bengaluru, then India.

## Stack
React 18 + Vite + Tailwind CSS · Supabase (PostgreSQL, Auth, Storage, Realtime, Row Level Security) ·
Leaflet + OpenStreetMap · `qrcode` · Recharts · CLIP image embeddings (transformers.js) + pgvector for photo matching.

## Setup
1. Create a Supabase project. In **SQL Editor**, run `supabase/schema.sql` (tables, RLS, functions, storage bucket).
2. `cp .env.example .env` and add your project URL and anon key.
3. `npm install && npm run dev`
4. Sign up in the app, then make yourself admin in the SQL editor:
   `update profiles set role = 'admin' where id = '<your auth user id>';`
5. Optional demo content: edit and run `supabase/seed.sql`. Demo rows are badged and excluded from statistics.
6. In Supabase Auth settings, disable email confirmation for quick demos, or keep it on for production.

## Feature map
| Area | Where |
|---|---|
| Home with live statistics | `src/pages/Home.jsx`, `platform_stats()` |
| Lost / found reporting, unique report IDs, multi-photo upload | `src/pages/ReportPet.jsx` |
| Search: kind, animal, breed, colour, city, locality, date, distance; grid / list / map | `src/pages/Pets.jsx` |
| Pet details, secure messaging, save, share to WhatsApp, mark reunited | `src/pages/PetDetails.jsx` |
| AI photo matching | `src/lib/embed.js`, `src/pages/Match.jsx`, `match_found()` |
| QR tags, printable ID card, scan history | `src/pages/Dashboard.jsx` (QR tabs), `src/pages/QrPublic.jsx` |
| Sightings linked to reports | `src/pages/Sighting.jsx` |
| Nearby alerts (1/5/10/25 km), notifications, realtime badge | `notify_nearby()` trigger, Dashboard settings |
| Rescue directory + registration, emergency reports | `Rescue.jsx`, `Emergency.jsx` |
| Reunion stories (moderated) | `Stories.jsx` |
| User dashboard / admin panel with charts | `Dashboard.jsx`, `Admin.jsx` |

## How the AI matching works
Each report's first photo is converted in the browser to a 512-dimension CLIP vector and stored in `embedding`
(pgvector). A search ranks found reports by cosine similarity, blended with distance (15%) and recency (10%).
Categories: High Potential ≥ 0.88, Possible ≥ 0.78, otherwise Low Similarity. **These thresholds are starting
points. Calibrate them with real photo pairs before relying on them.** Results are suggestions, never confirmed
identities. If the model cannot load, reports are still saved, just without match data.

## Privacy
* Contact numbers live in `report_private` (owner and admin only). Finders contact owners via in-app messages.
* Report coordinates are rounded to ~110 m by a database trigger. Forms tell users to pick a landmark, not a home.
* QR pages expose only name, breed, colour, marks, photo and the owner's first name.
* All tables use Row Level Security. Users change only their own rows and cannot grant themselves admin.

## Reference sites
Features were planned from the brief's lists for BPAL Online and FindMyPet India. Those two sites could not be
fetched during development, so nothing here claims to replicate their specific behaviour. Missing capabilities
are implemented as new PetNova features. No code, logos or content were copied.

## Known limits
* Reports are auto-approved and moderated afterwards by admins (reject / delete). Change the default in the schema to `'pending'` to pre-moderate.
* Browse filtering by distance runs client-side over the latest 500 reports per type. Move it to an RPC at larger scale.
* WhatsApp sharing uses the official `wa.me` click-to-share link. Automated WhatsApp Business messaging needs a Meta business account and is not included.
* Email/SMS notifications are not included. Alerts are in-app with realtime updates.
