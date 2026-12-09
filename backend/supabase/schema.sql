-- PetNova database schema v2 (Supabase PostgreSQL). Run in the Supabase SQL editor on a FRESH project.
-- Requires: Authentication > Providers > Email > "Confirm email" = ON (verified accounts).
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

-- A user is verified once their e-mail address is confirmed. Every write policy below requires this.
create or replace function is_verified() returns boolean language sql stable security definer set search_path = public, auth as
$$ select exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null) $$;

create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, phone) values (new.id, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'phone');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- ============ AI SETTINGS (admin can calibrate thresholds without redeploying) ============
create table ai_settings (
  id boolean primary key default true check (id),
  high float8 not null default 0.88,
  possible float8 not null default 0.78
);
insert into ai_settings default values;

create or replace function match_category(sim float8) returns text language sql stable security definer set search_path = public as $$
  select case when sim >= s.high then 'High Potential Match' when sim >= s.possible then 'Possible Match' else 'Low Similarity' end
  from ai_settings s limit 1
$$;

-- ============ PETS, LICENSES & QR ============
create table pets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles on delete cascade,
  name text not null, species text not null, breed text, color text, age text, gender text,
  marks text, microchip text, photo_url text,
  embedding vector(512),
  embedding_model text not null default 'clip-vit-base-patch32',
  license_no text unique,
  ai_verified_at timestamptz,
  created_at timestamptz default now()
);
create or replace function enforce_pet_account_limit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text, 0));
  if (select count(*) from public.pets where owner_id = new.owner_id) >= 5 then
    raise exception using errcode = 'P0001', message = 'Each account can register up to 5 pets.';
  end if;
  return new;
end $$;
revoke all on function enforce_pet_account_limit() from public, anon, authenticated;
create trigger pets_account_limit before insert on pets for each row execute function enforce_pet_account_limit();
create index pets_verified_created_idx on pets (created_at desc) where ai_verified_at is not null;

-- License format:  <species letter>-<BREED>-<6-char unique code>   e.g. D-LABRADOR-7K3M9Q
-- Species letters: D dog, C cat, B bird, O cow (C is taken by cat), G goat, H horse, R rabbit, S sheep, P pig, X other.
create or replace function species_code(s text) returns text language sql immutable as $$
  select case lower(coalesce(s,'')) when 'dog' then 'D' when 'cat' then 'C' when 'bird' then 'B' when 'cow' then 'O'
    when 'goat' then 'G' when 'horse' then 'H' when 'rabbit' then 'R' when 'sheep' then 'S' when 'pig' then 'P' else 'X' end
$$;

create or replace function make_license() returns trigger language plpgsql as $$
declare alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';  -- no 0/O/1/I to avoid misreading
        b text; code text; lic text; i int;
begin
  b := left(upper(regexp_replace(coalesce(new.breed, ''), '[^A-Za-z0-9]', '', 'g')), 16);
  if b = '' then b := 'MIXED'; end if;
  loop
    code := '';
    for i in 1..6 loop code := code || substr(alphabet, 1 + floor(random() * 32)::int, 1); end loop;
    lic := species_code(new.species) || '-' || b || '-' || code;
    exit when not exists (select 1 from pets where license_no = lic);
  end loop;
  new.license_no := lic;
  return new;
end $$;
create trigger pets_license before insert on pets for each row execute function make_license();

create or replace function lock_license() returns trigger language plpgsql as $$
begin new.license_no := old.license_no; return new; end $$;   -- a license never changes after issue
create trigger pets_license_lock before update on pets for each row execute function lock_license();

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

create or replace function create_pet_qr() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into qr_codes (pet_id) values (new.id);
  return new;
end $$;
revoke all on function create_pet_qr() from public;
create trigger pets_create_qr after insert on pets for each row execute function create_pet_qr();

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
  embedding_model text not null default 'clip-vit-base-patch32',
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
  embedding_model text not null default 'clip-vit-base-patch32',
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
create index notifications_user_idx on notifications (user_id, read, created_at desc);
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
-- Web-push endpoints (one per browser/phone) used by the send-push Edge Function.
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  endpoint text not null unique, p256dh text not null, auth text not null,
  created_at timestamptz default now()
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

create or replace function send_notification(uid uuid, t text, title text, body text, link text) returns void
language sql security definer set search_path = public as
$$ insert into notifications (user_id, type, title, body, link) values (uid, t, title, body, link) $$;

-- Notification helpers must never be callable straight from the browser (spam protection).
revoke execute on function send_notification(uuid, text, text, text, text) from public, anon, authenticated;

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
    perform send_notification(o, 'sighting', 'New sighting reported', coalesce(new.description, 'Someone spotted a pet matching your report.'), '/pets/lost/' || new.lost_report_id);
  end if;
  return new;
end $$;
create trigger sighting_notify after insert on sightings for each row execute function notify_sighting();

-- ============ AI MATCHING (versioned 512-d embeddings in pgvector) ============
-- Thresholds live in ai_settings and should be calibrated on real photo pairs (Admin > AI matching).
create or replace function match_found(q vector(512), qlat float8 default null, qlng float8 default null,
                                       qspecies text default null, lim int default 12,
                                       q_model text default 'clip-vit-base-patch32')
returns table (id uuid, report_code text, species text, breed text, color text, photos text[], city text, locality text,
               found_at timestamptz, distance_km float8, similarity float8, score float8, category text)
language sql stable security definer set search_path = public as $$
  with c as (
    select f.*, 1 - (f.embedding <=> q) as sim,
           case when qlat is null or f.lat is null then null else haversine_km(qlat, qlng, f.lat, f.lng) end as dist
    from found_reports f
    where f.status = 'approved' and f.embedding is not null and f.embedding_model = q_model
      and (qspecies is null or f.species = qspecies)
  )
  select c.id, c.report_code, c.species, c.breed, c.color, c.photos, c.city, c.locality, c.found_at,
         c.dist, c.sim,
         0.75 * c.sim
           + 0.15 * coalesce(greatest(0, 1 - c.dist / 25), 0.5)
           + 0.10 * greatest(0, 1 - extract(epoch from (now() - c.found_at)) / (86400 * 30)),
         match_category(c.sim)
  from c where auth.uid() is not null order by 12 desc limit lim
$$;

-- A new LOST report: compare with every found report. Only report owners in a match are notified.
create or replace function process_lost_report(lid uuid) returns json
language plpgsql security definer set search_path = public as $$
declare l lost_reports; r record; n int := 0; cat text; sim float8; d float8; sc float8;
begin
  select * into l from lost_reports where id = lid;
  if not found or l.owner_id <> auth.uid() or l.status <> 'approved' then return json_build_object('matches', 0, 'broadcast', 0); end if;
  if l.embedding is not null then
    for r in select * from found_reports f where f.status = 'approved' and f.embedding is not null and f.embedding_model = l.embedding_model and f.species = l.species loop
      sim := 1 - (r.embedding <=> l.embedding);
      cat := match_category(sim);
      continue when cat = 'Low Similarity';
      d := case when l.lat is null or r.lat is null then null else haversine_km(l.lat, l.lng, r.lat, r.lng) end;
      sc := 0.75 * sim + 0.15 * coalesce(greatest(0, 1 - d / 25), 0.5) + 0.10 * greatest(0, 1 - extract(epoch from (now() - r.found_at)) / (86400 * 30));
      insert into ai_matches (lost_id, found_id, similarity, distance_km, score, category) values (lid, r.id, sim, d, sc, cat) on conflict do nothing;
      if found then
        n := n + 1;
        perform send_notification(l.owner_id, 'ai_match', cat || ' for ' || coalesce(l.pet_name, 'your pet'),
          'A found pet looks ' || round((sim * 100)::numeric) || '% similar. This is a suggestion, not a confirmed identity.', '/pets/found/' || r.id);
        perform send_notification(r.owner_id, 'ai_match', 'A missing-pet report may match the pet you found',
          'Similarity ' || round((sim * 100)::numeric) || '%. Please check the report.', '/pets/lost/' || l.id);
      end if;
    end loop;
  end if;
  return json_build_object('matches', n, 'broadcast', 0);
end $$;

-- A new FOUND report: compare with lost reports AND registered pets. Only matching owners are notified.
create or replace function process_found_report(fid uuid) returns json
language plpgsql security definer set search_path = public as $$
declare f found_reports; r record; p record; n int := 0; cat text; sim float8; d float8; sc float8; lnk text;
begin
  select * into f from found_reports where id = fid;
  if not found or f.owner_id <> auth.uid() or f.status <> 'approved' then return json_build_object('matches', 0, 'broadcast', 0); end if;
  lnk := '/pets/found/' || fid;
  if f.embedding is not null then
    for r in select * from lost_reports l where l.status = 'approved' and l.embedding is not null and l.embedding_model = f.embedding_model and l.species = f.species loop
      sim := 1 - (r.embedding <=> f.embedding);
      cat := match_category(sim);
      continue when cat = 'Low Similarity';
      d := case when r.lat is null or f.lat is null then null else haversine_km(r.lat, r.lng, f.lat, f.lng) end;
      sc := 0.75 * sim + 0.15 * coalesce(greatest(0, 1 - d / 25), 0.5) + 0.10;
      insert into ai_matches (lost_id, found_id, similarity, distance_km, score, category) values (r.id, fid, sim, d, sc, cat) on conflict do nothing;
      if found then
        n := n + 1;
        perform send_notification(r.owner_id, 'ai_match', cat || ' for ' || coalesce(r.pet_name, 'your pet'),
          'A newly found pet looks ' || round((sim * 100)::numeric) || '% similar. This is a suggestion, not a confirmed identity.', lnk);
        perform send_notification(f.owner_id, 'ai_match', 'This pet may belong to a missing-pet report',
          'A lost report is ' || round((sim * 100)::numeric) || '% similar. Please check it.', '/pets/lost/' || r.id);
      end if;
    end loop;
    -- Registered pets: warn owners whose pet looks like the animal that was just found, even before they file a lost report.
    for p in select * from pets x where x.ai_verified_at is not null and x.embedding is not null and x.embedding_model = f.embedding_model and x.species = f.species and x.owner_id <> f.owner_id loop
      sim := 1 - (p.embedding <=> f.embedding);
      if match_category(sim) <> 'Low Similarity'
         and not exists (select 1 from notifications z where z.user_id = p.owner_id and z.link = lnk and z.type = 'ai_match') then
        n := n + 1;
        perform send_notification(p.owner_id, 'ai_match', 'Could ' || p.name || ' be the pet that was found?',
          'A found ' || lower(f.species) || ' looks ' || round((sim * 100)::numeric) || '% similar to ' || p.name || '. Please check the report.', lnk);
      end if;
    end loop;
  end if;
  return json_build_object('matches', n, 'broadcast', 0);
end $$;

-- A newly registered pet: check whether it already looks like an animal that was found.
create or replace function process_pet(pid uuid) returns int
language plpgsql security definer set search_path = public as $$
declare p pets; r record; n int := 0; sim float8; lnk text;
begin
  select * into p from pets where id = pid;
  if not found or p.owner_id <> auth.uid() or p.ai_verified_at is null or p.embedding is null then return 0; end if;
  for r in select * from found_reports f where f.status = 'approved' and f.embedding is not null and f.embedding_model = p.embedding_model and f.species = p.species loop
    sim := 1 - (r.embedding <=> p.embedding);
    lnk := '/pets/found/' || r.id;
    if match_category(sim) <> 'Low Similarity'
       and not exists (select 1 from notifications z where z.user_id = p.owner_id and z.link = lnk and z.type = 'ai_match') then
      n := n + 1;
      perform send_notification(p.owner_id, 'ai_match', 'Could ' || p.name || ' be a found pet?',
        'A found ' || lower(r.species) || ' looks ' || round((sim * 100)::numeric) || '% similar to ' || p.name || '.', lnk);
    end if;
  end loop;
  return n;
end $$;

-- ============ SECURE CONTACT ============
create or replace function send_report_message(k text, rid uuid, msg text) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  if auth.uid() is null or not is_verified() then raise exception 'Verified account required'; end if;
  if k = 'lost' then select owner_id into o from lost_reports where id = rid;
  else select owner_id into o from found_reports where id = rid; end if;
  if o is null then raise exception 'Report not found'; end if;
  insert into messages (from_user, to_user, kind, report_id, body) values (auth.uid(), o, k, rid, msg);
  perform send_notification(o, 'message', 'New message about your report', left(msg, 120), '/dashboard?tab=messages');
end $$;

-- ============ QR / LICENSE (public, privacy-safe) ============
create or replace function qr_lookup(c text) returns table (name text, species text, breed text, color text, marks text, photo_url text, license_no text)
language plpgsql security definer set search_path = public as $$
declare q qr_codes; p pets;
begin
  select * into q from qr_codes where code = c and active;
  if not found then return; end if;
  select * into p from pets where id = q.pet_id;
  if p.ai_verified_at is null then return; end if;
  insert into qr_scans (qr_id) values (q.id);
  perform send_notification(p.owner_id, 'qr_scan', p.name || '''s QR tag was scanned', 'Someone viewed the tag. They may submit a location shortly.', '/dashboard?tab=scans');
  return query select p.name, p.species, p.breed, p.color, p.marks, p.photo_url, p.license_no;
end $$;

create or replace function public_pet_directory(p_limit int default 50, p_offset int default 0)
returns table (id uuid, name text, species text, breed text, color text, age text, gender text, photo_url text, license_no text, ai_verified boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.species, p.breed, p.color, p.age, p.gender, p.photo_url, p.license_no, p.ai_verified_at is not null
  from pets p
  order by p.created_at desc, p.id
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0)
$$;
revoke all on function public_pet_directory(int, int) from public;
grant execute on function public_pet_directory(int, int) to anon, authenticated;

create or replace function qr_report_found(c text, flat float8, flng float8, fnote text, fname text, fphone text) returns void
language plpgsql security definer set search_path = public as $$
declare q qr_codes; p pets;
begin
  select * into q from qr_codes where code = c and active;
  if not found then raise exception 'Invalid QR code'; end if;
  select * into p from pets where id = q.pet_id;
  if p.ai_verified_at is null then raise exception 'This pet tag is not publicly available yet.'; end if;
  insert into qr_scans (qr_id, lat, lng, note, finder_name) values (q.id, round(flat::numeric,3), round(flng::numeric,3), fnote, fname);
  perform send_notification(p.owner_id, 'qr_found', p.name || ' was found!',
    coalesce(fname, 'A finder') || ' says: ' || coalesce(fnote, '') || ' Contact: ' || coalesce(fphone, 'not provided'), '/dashboard?tab=scans');
end $$;

-- Find a pet's public tag page from its license number (does not reveal the owner).
create or replace function license_lookup(l text) returns text language sql stable security definer set search_path = public as $$
  select q.code from qr_codes q join pets p on p.id = q.pet_id where p.license_no = upper(trim(l)) and q.active and p.ai_verified_at is not null limit 1
$$;
revoke all on function license_lookup(text) from public;
grant execute on function license_lookup(text) to anon, authenticated;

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
alter table ai_settings enable row level security;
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
alter table push_subscriptions enable row level security;
alter table rescue_orgs enable row level security;
alter table emergency_reports enable row level security;
alter table reunion_stories enable row level security;

create policy "profile self read" on profiles for select using (id = auth.uid() or is_admin());
create policy "profile self update" on profiles for update using (id = auth.uid()) with check (id = auth.uid() and role = (select role from profiles where id = auth.uid()));
create policy "profile admin update" on profiles for update using (is_admin());

create policy "ai settings read" on ai_settings for select using (true);
create policy "ai settings admin" on ai_settings for update using (is_admin());

create policy "pets owner read" on pets for select using (owner_id = auth.uid() or is_admin());
create policy "pets owner insert" on pets for insert with check (owner_id = auth.uid() and is_verified());
create policy "pets owner update" on pets for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "pets owner delete" on pets for delete using (owner_id = auth.uid());

create policy "qr owner all" on qr_codes for all using (exists (select 1 from pets p where p.id = pet_id and p.owner_id = auth.uid()))
  with check (exists (select 1 from pets p where p.id = pet_id and p.owner_id = auth.uid()) and is_verified());
create policy "scans owner read" on qr_scans for select using (exists (select 1 from qr_codes q join pets p on p.id = q.pet_id where q.id = qr_id and p.owner_id = auth.uid()) or is_admin());

create policy "lost public read" on lost_reports for select using (status in ('approved','reunited') or owner_id = auth.uid() or is_admin());
create policy "lost insert" on lost_reports for insert with check (owner_id = auth.uid() and is_verified());
create policy "lost owner update" on lost_reports for update using (owner_id = auth.uid()) with check (owner_id = auth.uid() and status in ('approved','reunited'));
create policy "lost admin all" on lost_reports for all using (is_admin());
create policy "lost owner delete" on lost_reports for delete using (owner_id = auth.uid());

create policy "found public read" on found_reports for select using (status in ('approved','reunited') or owner_id = auth.uid() or is_admin());
create policy "found insert" on found_reports for insert with check (owner_id = auth.uid() and is_verified());
create policy "found owner update" on found_reports for update using (owner_id = auth.uid()) with check (owner_id = auth.uid() and status in ('approved','reunited'));
create policy "found admin all" on found_reports for all using (is_admin());
create policy "found owner delete" on found_reports for delete using (owner_id = auth.uid());

create policy "private own" on report_private for all using (user_id = auth.uid() or is_admin()) with check (user_id = auth.uid());

create policy "sightings read" on sightings for select using (
  reporter_id = auth.uid() or is_admin() or exists (select 1 from lost_reports l where l.id = lost_report_id and (l.owner_id = auth.uid() or l.status in ('approved','reunited'))));
create policy "sightings insert" on sightings for insert with check (reporter_id = auth.uid() and is_verified());
create policy "sightings own delete" on sightings for delete using (reporter_id = auth.uid() or is_admin());

create policy "matches owner read" on ai_matches for select using (exists (select 1 from lost_reports l where l.id = lost_id and l.owner_id = auth.uid()) or is_admin());

create policy "notif own" on notifications for select using (user_id = auth.uid());
create policy "notif own update" on notifications for update using (user_id = auth.uid());
create policy "notif own delete" on notifications for delete using (user_id = auth.uid());

create policy "msg participants read" on messages for select using (from_user = auth.uid() or to_user = auth.uid());
create policy "msg reply insert" on messages for insert with check (from_user = auth.uid() and is_verified());
create policy "msg recipient update" on messages for update using (to_user = auth.uid());

create policy "saved own" on saved_pets for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "push own" on push_subscriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "orgs public read" on rescue_orgs for select using (status = 'verified' or owner_id = auth.uid() or is_admin());
create policy "orgs register" on rescue_orgs for insert with check (owner_id = auth.uid() and status = 'pending' and is_verified());
create policy "orgs owner update" on rescue_orgs for update using (owner_id = auth.uid()) with check (owner_id = auth.uid() and status = 'pending');
create policy "orgs admin all" on rescue_orgs for all using (is_admin());

create policy "emergency insert" on emergency_reports for insert with check (reporter_id = auth.uid() and is_verified());
create policy "emergency read" on emergency_reports for select using (
  reporter_id = auth.uid() or is_admin() or exists (select 1 from rescue_orgs o where o.owner_id = auth.uid() and o.status = 'verified'));
create policy "emergency rescuer update" on emergency_reports for update using (
  is_admin() or exists (select 1 from rescue_orgs o where o.owner_id = auth.uid() and o.status = 'verified'));

create policy "stories public read" on reunion_stories for select using (status = 'approved' or owner_id = auth.uid() or is_admin());
create policy "stories insert" on reunion_stories for insert with check (owner_id = auth.uid() and status = 'pending' and is_verified());
create policy "stories admin all" on reunion_stories for all using (is_admin());

-- ============ REALTIME (live notification badge and toasts) ============
alter publication supabase_realtime add table notifications;

-- ============ STORAGE ============
insert into storage.buckets (id, name, public) values ('pet-photos', 'pet-photos', true) on conflict do nothing;
create policy "photos public read" on storage.objects for select using (bucket_id = 'pet-photos');
create policy "photos auth upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'pet-photos' and (storage.foldername(name))[1] = auth.uid()::text and is_verified());
create policy "photos owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'pet-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- PostgREST table privileges are required in addition to the row-level security policies above.
grant select on all tables in schema public to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update on pets from public, anon, authenticated;
revoke select on lost_reports, found_reports, sightings from public, anon;
grant select (id, report_code, pet_id, pet_name, species, breed, age, gender, color, marks, collar, last_seen, city, locality, landmark, lat, lng, photos, status, is_demo, created_at) on lost_reports to anon;
grant select (id, report_code, species, breed, age, gender, color, marks, collar, condition, has_pet, found_at, city, locality, landmark, lat, lng, photos, status, is_demo, created_at) on found_reports to anon;
grant select (id, lost_report_id, photo, lat, lng, seen_at, created_at) on sightings to anon;

-- Make yourself admin after signing up and confirming your e-mail:
--   update profiles set role = 'admin' where id = '<your auth user id>';
