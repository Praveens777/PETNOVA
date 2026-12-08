-- PetNova database schema (Supabase PostgreSQL). Run in the Supabase SQL editor.
create extension if not exists vector;
create extension if not exists pgcrypto;

-- ============ PROFILES ============
create table profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text, phone text, city text default 'Bengaluru',
  lat float8, lng float8,
  alert_radius_km int not null default 5 check (alert_radius_km in (1,5,10,25)),
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz default now()
);

create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and role = 'admin') $$;

create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, phone) values (new.id, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'phone');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- ============ PETS & QR ============
create table pets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles on delete cascade,
  name text not null, species text not null, breed text, color text, age text, gender text,
  marks text, microchip text, photo_url text,
  created_at timestamptz default now()
);
create table qr_codes (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references pets on delete cascade,
  code text not null unique default encode(gen_random_bytes(8),'hex'),
  active boolean not null default true,
  created_at timestamptz default now()
);
create table qr_scans (
  id uuid primary key default gen_random_uuid(),
  qr_id uuid not null references qr_codes on delete cascade,
  lat float8, lng float8, note text, finder_name text,
  scanned_at timestamptz default now()
);

-- ============ REPORTS ============
create table lost_reports (
  id uuid primary key default gen_random_uuid(),
  report_code text not null unique default 'PN-L-' || upper(encode(gen_random_bytes(3),'hex')),
  owner_id uuid not null references profiles on delete cascade,
  pet_id uuid references pets on delete set null,
  pet_name text, species text not null, breed text, age text, gender text, color text,
  marks text, collar text, microchip text,
  last_seen timestamptz not null, city text not null default 'Bengaluru', locality text, landmark text,
  lat float8, lng float8, photos text[] not null default '{}', description text,
  status text not null default 'approved' check (status in ('pending','approved','rejected','reunited')),
  is_demo boolean not null default false,
  embedding vector(512),
  created_at timestamptz default now()
);
create table found_reports (
  id uuid primary key default gen_random_uuid(),
  report_code text not null unique default 'PN-F-' || upper(encode(gen_random_bytes(3),'hex')),
  owner_id uuid not null references profiles on delete cascade,
  species text not null, breed text, age text, gender text, color text,
  marks text, collar text, condition text, has_pet boolean not null default true,
  found_at timestamptz not null, city text not null default 'Bengaluru', locality text, landmark text,
  lat float8, lng float8, photos text[] not null default '{}', description text,
  status text not null default 'approved' check (status in ('pending','approved','rejected','reunited')),
  is_demo boolean not null default false,
  embedding vector(512),
  created_at timestamptz default now()
);
-- Private contact details live apart from public report rows.
create table report_private (
  kind text not null check (kind in ('lost','found')),
  report_id uuid not null,
  user_id uuid not null references profiles on delete cascade,
  contact_name text, contact_phone text,
  primary key (kind, report_id)
);

-- Round coordinates to ~110 m so exact home addresses are never stored publicly.
create or replace function round_coords() returns trigger language plpgsql as $$
begin
  if new.lat is not null then new.lat := round(new.lat::numeric, 3); end if;
  if new.lng is not null then new.lng := round(new.lng::numeric, 3); end if;
  return new;
end $$;
create trigger lost_round before insert or update on lost_reports for each row execute function round_coords();
create trigger found_round before insert or update on found_reports for each row execute function round_coords();

create table sightings (
  id uuid primary key default gen_random_uuid(),
  lost_report_id uuid references lost_reports on delete cascade,
  reporter_id uuid not null references profiles on delete cascade,
  photo text, lat float8, lng float8, seen_at timestamptz not null default now(),
  description text, extra text, created_at timestamptz default now()
);
create table ai_matches (
  id uuid primary key default gen_random_uuid(),
  lost_id uuid not null references lost_reports on delete cascade,
  found_id uuid not null references found_reports on delete cascade,
  similarity float8 not null, distance_km float8, score float8 not null,
  category text not null check (category in ('High Potential Match','Possible Match','Low Similarity')),
  created_at timestamptz default now(),
  unique (lost_id, found_id)
);

-- ============ COMMS ============
create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  type text not null, title text not null, body text, link text,
  read boolean not null default false, created_at timestamptz default now()
);
create table messages (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null references profiles on delete cascade,
  to_user uuid not null references profiles on delete cascade,
  kind text, report_id uuid, body text not null,
  read boolean not null default false, created_at timestamptz default now()
);
create table saved_pets (
  user_id uuid not null references profiles on delete cascade,
  kind text not null check (kind in ('lost','found')),
  report_id uuid not null, created_at timestamptz default now(),
  primary key (user_id, kind, report_id)
);

-- ============ RESCUE ============
create table rescue_orgs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references profiles on delete set null,
  name text not null, org_type text not null check (org_type in ('NGO','Shelter','Veterinary Clinic','Volunteer','Welfare Organisation')),
  city text not null default 'Bengaluru', address text, services text, phone text, email text, website text,
  lat float8, lng float8,
  status text not null default 'pending' check (status in ('pending','verified','rejected')),
  is_demo boolean not null default false, created_at timestamptz default now()
);
create table emergency_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references profiles on delete cascade,
  kind text not null check (kind in ('Injured','Abandoned','Trapped','Urgent rescue')),
  species text, description text not null, photo text, lat float8, lng float8,
  city text, contact_name text, contact_phone text,
  status text not null default 'open' check (status in ('open','assigned','resolved')),
  created_at timestamptz default now()
);
create table reunion_stories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles on delete cascade,
  lost_report_id uuid references lost_reports on delete set null,
  pet_name text, species text, story text not null, photo text,
  city text, reunited_on date not null default current_date,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  is_demo boolean not null default false, created_at timestamptz default now()
);

-- ============ HELPERS ============
create or replace function haversine_km(lat1 float8, lng1 float8, lat2 float8, lng2 float8) returns float8
language sql immutable as $$
  select 6371 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

create or replace function notify(uid uuid, t text, title text, body text, link text) returns void
language sql security definer set search_path = public as
$$ insert into notifications (user_id, type, title, body, link) values (uid, t, title, body, link) $$;

-- Nearby alerts: notify users whose alert radius covers a new report.
create or replace function notify_nearby() returns trigger language plpgsql security definer set search_path = public as $$
declare k text := case when tg_table_name = 'lost_reports' then 'lost' else 'found' end;
begin
  if new.status = 'approved' and new.lat is not null and (tg_op = 'INSERT' or old.status <> 'approved') then
    insert into notifications (user_id, type, title, body, link)
    select p.id, 'nearby_' || k,
           case when k = 'lost' then 'Missing pet nearby' else 'Found pet nearby' end,
           coalesce(new.breed, new.species) || ' reported ' || round(haversine_km(p.lat, p.lng, new.lat, new.lng)::numeric, 1) || ' km from you',
           '/pets/' || k || '/' || new.id
    from profiles p
    where p.id <> new.owner_id and p.lat is not null
      and haversine_km(p.lat, p.lng, new.lat, new.lng) <= p.alert_radius_km;
  end if;
  return new;
end $$;
create trigger lost_nearby after insert or update of status on lost_reports for each row execute function notify_nearby();
create trigger found_nearby after insert or update of status on found_reports for each row execute function notify_nearby();

-- Sighting -> notify the owner of the linked missing-pet report.
create or replace function notify_sighting() returns trigger language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select owner_id into o from lost_reports where id = new.lost_report_id;
  if o is not null then
    perform notify(o, 'sighting', 'New sighting reported', coalesce(new.description, 'Someone spotted a pet matching your report.'), '/pets/lost/' || new.lost_report_id);
  end if;
  return new;
end $$;
create trigger sighting_notify after insert on sightings for each row execute function notify_sighting();

-- ============ AI MATCHING (CLIP embeddings stored in pgvector) ============
-- Similarity thresholds are starting points for CLIP ViT-B/32 and should be calibrated on real data.
create or replace function match_category(sim float8) returns text language sql immutable as $$
  select case when sim >= 0.88 then 'High Potential Match' when sim >= 0.78 then 'Possible Match' else 'Low Similarity' end
$$;

create or replace function match_found(q vector(512), qlat float8 default null, qlng float8 default null,
                                       qspecies text default null, lim int default 12)
returns table (id uuid, report_code text, species text, breed text, color text, photos text[], city text, locality text,
               found_at timestamptz, distance_km float8, similarity float8, score float8, category text)
language sql stable security definer set search_path = public as $$
  with c as (
    select f.*, 1 - (f.embedding <=> q) as sim,
           case when qlat is null or f.lat is null then null else haversine_km(qlat, qlng, f.lat, f.lng) end as dist
    from found_reports f
    where f.status = 'approved' and f.embedding is not null and (qspecies is null or f.species = qspecies)
  )
  select c.id, c.report_code, c.species, c.breed, c.color, c.photos, c.city, c.locality, c.found_at,
         c.dist, c.sim,
         0.75 * c.sim
           + 0.15 * coalesce(greatest(0, 1 - c.dist / 25), 0.5)
           + 0.10 * greatest(0, 1 - extract(epoch from (now() - c.found_at)) / (86400 * 30)),
         match_category(c.sim)
  from c order by 12 desc limit lim
$$;

create or replace function run_matches_for_lost(lid uuid) returns int language plpgsql security definer set search_path = public as $$
declare l lost_reports; n int := 0; r record;
begin
  select * into l from lost_reports where id = lid;
  if l.embedding is null or l.owner_id <> auth.uid() then return 0; end if;
  for r in select * from match_found(l.embedding, l.lat, l.lng, l.species, 10) where category <> 'Low Similarity' loop
    insert into ai_matches (lost_id, found_id, similarity, distance_km, score, category)
    values (lid, r.id, r.similarity, r.distance_km, r.score, r.category) on conflict do nothing;
    if found then
      n := n + 1;
      perform notify(l.owner_id, 'ai_match', r.category || ' for ' || coalesce(l.pet_name, 'your pet'),
        'Similarity ' || round((r.similarity * 100)::numeric) || '%. This is a suggestion, not a confirmed identity.', '/pets/found/' || r.id);
    end if;
  end loop;
  return n;
end $$;

create or replace function run_matches_for_found(fid uuid) returns int language plpgsql security definer set search_path = public as $$
declare f found_reports; n int := 0; r record; sim float8; d float8; sc float8;
begin
  select * into f from found_reports where id = fid;
  if f.embedding is null or f.owner_id <> auth.uid() then return 0; end if;
  for r in select * from lost_reports l where l.status = 'approved' and l.embedding is not null and l.species = f.species loop
    sim := 1 - (r.embedding <=> f.embedding);
    d := case when r.lat is null or f.lat is null then null else haversine_km(r.lat, r.lng, f.lat, f.lng) end;
    sc := 0.75 * sim + 0.15 * coalesce(greatest(0, 1 - d / 25), 0.5) + 0.10;
    if match_category(sim) <> 'Low Similarity' then
      insert into ai_matches (lost_id, found_id, similarity, distance_km, score, category)
      values (r.id, fid, sim, d, sc, match_category(sim)) on conflict do nothing;
      if found then
        n := n + 1;
        perform notify(r.owner_id, 'ai_match', match_category(sim) || ' for ' || coalesce(r.pet_name, 'your pet'),
          'A newly found pet looks similar (' || round((sim * 100)::numeric) || '%). This is a suggestion, not a confirmed identity.', '/pets/found/' || fid);
      end if;
    end if;
  end loop;
  return n;
end $$;

-- ============ SECURE CONTACT ============
create or replace function send_report_message(k text, rid uuid, msg text) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  if auth.uid() is null then raise exception 'Login required'; end if;
  if k = 'lost' then select owner_id into o from lost_reports where id = rid;
  else select owner_id into o from found_reports where id = rid; end if;
  if o is null then raise exception 'Report not found'; end if;
  insert into messages (from_user, to_user, kind, report_id, body) values (auth.uid(), o, k, rid, msg);
  perform notify(o, 'message', 'New message about your report', left(msg, 120), '/dashboard?tab=messages');
end $$;

-- ============ QR IDENTIFICATION (public, privacy-safe) ============
create or replace function qr_lookup(c text) returns table (name text, species text, breed text, color text, marks text, photo_url text, owner_first_name text)
language plpgsql security definer set search_path = public as $$
declare q qr_codes; p pets;
begin
  select * into q from qr_codes where code = c and active;
  if not found then return; end if;
  select * into p from pets where id = q.pet_id;
  insert into qr_scans (qr_id) values (q.id);
  perform notify(p.owner_id, 'qr_scan', p.name || '''s QR tag was scanned', 'Someone viewed the tag. They may submit a location shortly.', '/dashboard?tab=scans');
  return query select p.name, p.species, p.breed, p.color, p.marks, p.photo_url,
    (select split_part(coalesce(full_name, 'the owner'), ' ', 1) from profiles where id = p.owner_id);
end $$;

create or replace function qr_report_found(c text, flat float8, flng float8, fnote text, fname text, fphone text) returns void
language plpgsql security definer set search_path = public as $$
declare q qr_codes; p pets;
begin
  select * into q from qr_codes where code = c and active;
  if not found then raise exception 'Invalid QR code'; end if;
  select * into p from pets where id = q.pet_id;
  insert into qr_scans (qr_id, lat, lng, note, finder_name) values (q.id, round(flat::numeric,3), round(flng::numeric,3), fnote, fname);
  perform notify(p.owner_id, 'qr_found', p.name || ' was found!',
    coalesce(fname, 'A finder') || ' says: ' || coalesce(fnote, '') || ' Contact: ' || coalesce(fphone, 'not provided'), '/dashboard?tab=scans');
end $$;

-- ============ STATISTICS (real counts; demo rows excluded) ============
create or replace function platform_stats() returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'lost', (select count(*) from lost_reports where status in ('approved','reunited') and not is_demo),
    'found', (select count(*) from found_reports where status in ('approved','reunited') and not is_demo),
    'reunited', (select count(*) from lost_reports where status = 'reunited' and not is_demo),
    'rescue_orgs', (select count(*) from rescue_orgs where status = 'verified' and not is_demo),
    'pets_registered', (select count(*) from pets),
    'users', (select count(*) from profiles))
$$;

-- ============ ROW LEVEL SECURITY ============
alter table profiles enable row level security;
alter table pets enable row level security;
alter table qr_codes enable row level security;
alter table qr_scans enable row level security;
alter table lost_reports enable row level security;
alter table found_reports enable row level security;
alter table report_private enable row level security;
alter table sightings enable row level security;
alter table ai_matches enable row level security;
alter table notifications enable row level security;
alter table messages enable row level security;
alter table saved_pets enable row level security;
alter table rescue_orgs enable row level security;
alter table emergency_reports enable row level security;
alter table reunion_stories enable row level security;

create policy "profile self read" on profiles for select using (id = auth.uid() or is_admin());
create policy "profile self update" on profiles for update using (id = auth.uid()) with check (id = auth.uid() and role = (select role from profiles where id = auth.uid()));
create policy "profile admin update" on profiles for update using (is_admin());

create policy "pets owner all" on pets for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "pets admin read" on pets for select using (is_admin());
create policy "qr owner all" on qr_codes for all using (exists (select 1 from pets p where p.id = pet_id and p.owner_id = auth.uid()))
  with check (exists (select 1 from pets p where p.id = pet_id and p.owner_id = auth.uid()));
create policy "scans owner read" on qr_scans for select using (exists (select 1 from qr_codes q join pets p on p.id = q.pet_id where q.id = qr_id and p.owner_id = auth.uid()) or is_admin());

create policy "lost public read" on lost_reports for select using (status in ('approved','reunited') or owner_id = auth.uid() or is_admin());
create policy "lost insert" on lost_reports for insert with check (owner_id = auth.uid());
create policy "lost owner update" on lost_reports for update using (owner_id = auth.uid()) with check (owner_id = auth.uid() and status in ('approved','reunited'));
create policy "lost admin all" on lost_reports for all using (is_admin());
create policy "lost owner delete" on lost_reports for delete using (owner_id = auth.uid());

create policy "found public read" on found_reports for select using (status in ('approved','reunited') or owner_id = auth.uid() or is_admin());
create policy "found insert" on found_reports for insert with check (owner_id = auth.uid());
create policy "found owner update" on found_reports for update using (owner_id = auth.uid()) with check (owner_id = auth.uid() and status in ('approved','reunited'));
create policy "found admin all" on found_reports for all using (is_admin());
create policy "found owner delete" on found_reports for delete using (owner_id = auth.uid());

create policy "private own" on report_private for all using (user_id = auth.uid() or is_admin()) with check (user_id = auth.uid());

create policy "sightings read" on sightings for select using (
  reporter_id = auth.uid() or is_admin() or exists (select 1 from lost_reports l where l.id = lost_report_id and (l.owner_id = auth.uid() or l.status in ('approved','reunited'))));
create policy "sightings insert" on sightings for insert with check (reporter_id = auth.uid());
create policy "sightings own delete" on sightings for delete using (reporter_id = auth.uid() or is_admin());

create policy "matches owner read" on ai_matches for select using (exists (select 1 from lost_reports l where l.id = lost_id and l.owner_id = auth.uid()) or is_admin());

create policy "notif own" on notifications for select using (user_id = auth.uid());
create policy "notif own update" on notifications for update using (user_id = auth.uid());
create policy "notif own delete" on notifications for delete using (user_id = auth.uid());

create policy "msg participants read" on messages for select using (from_user = auth.uid() or to_user = auth.uid());
create policy "msg reply insert" on messages for insert with check (from_user = auth.uid());
create policy "msg recipient update" on messages for update using (to_user = auth.uid());

create policy "saved own" on saved_pets for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "orgs public read" on rescue_orgs for select using (status = 'verified' or owner_id = auth.uid() or is_admin());
create policy "orgs register" on rescue_orgs for insert with check (owner_id = auth.uid() and status = 'pending');
create policy "orgs owner update" on rescue_orgs for update using (owner_id = auth.uid()) with check (owner_id = auth.uid() and status = 'pending');
create policy "orgs admin all" on rescue_orgs for all using (is_admin());

create policy "emergency insert" on emergency_reports for insert with check (reporter_id = auth.uid());
create policy "emergency read" on emergency_reports for select using (
  reporter_id = auth.uid() or is_admin() or exists (select 1 from rescue_orgs o where o.owner_id = auth.uid() and o.status = 'verified'));
create policy "emergency rescuer update" on emergency_reports for update using (
  is_admin() or exists (select 1 from rescue_orgs o where o.owner_id = auth.uid() and o.status = 'verified'));

create policy "stories public read" on reunion_stories for select using (status = 'approved' or owner_id = auth.uid() or is_admin());
create policy "stories insert" on reunion_stories for insert with check (owner_id = auth.uid() and status = 'pending');
create policy "stories admin all" on reunion_stories for all using (is_admin());

-- ============ STORAGE ============
insert into storage.buckets (id, name, public) values ('pet-photos', 'pet-photos', true) on conflict do nothing;
create policy "photos public read" on storage.objects for select using (bucket_id = 'pet-photos');
create policy "photos auth upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'pet-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'pet-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Make yourself admin after signing up:
--   update profiles set role = 'admin' where id = '<your auth user id>';
