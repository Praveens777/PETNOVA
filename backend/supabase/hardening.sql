-- PetNova security hardening.
-- Run in Supabase -> SQL Editor after schema.sql. It is safe to rerun; existing embeddings are tagged as legacy CLIP.
-- Existing deployments: deploy the updated Cloudflare Pages app and configure its AI binding/secrets before running this script.
-- Registration requires both the Pages Functions and this migration; it revokes direct browser pet writes.

-- ============ 1. QR TAGS: stop notification spam, phishing text and scripted abuse ============
-- Finders are not logged in, so these two functions must stay callable by anyone. We limit what they can do instead.

alter table pets add column if not exists ai_verified_at timestamptz;
alter table pets add column if not exists embedding_model text not null default 'clip-vit-base-patch32';
alter table lost_reports add column if not exists embedding_model text not null default 'clip-vit-base-patch32';
alter table found_reports add column if not exists embedding_model text not null default 'clip-vit-base-patch32';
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
drop trigger if exists pets_account_limit on pets;
create trigger pets_account_limit before insert on pets for each row execute function enforce_pet_account_limit();
alter table qr_scans add column if not exists is_report boolean not null default false;
create index if not exists qr_scans_qr_time_idx on qr_scans (qr_id, scanned_at desc);
create index if not exists pets_verified_created_idx on pets (created_at desc) where ai_verified_at is not null;

-- A pet receives its public QR tag inside the same transaction as registration.
create or replace function create_pet_qr() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into qr_codes (pet_id) values (new.id);
  return new;
end $$;
revoke all on function create_pet_qr() from public;
drop trigger if exists pets_create_qr on pets;
create trigger pets_create_qr after insert on pets for each row execute function create_pet_qr();

-- Viewing a tag: record it and notify the owner at most once every 15 minutes per tag.
drop function if exists qr_lookup(text);
create function qr_lookup(c text) returns table (name text, species text, breed text, color text, marks text, photo_url text, license_no text)
language plpgsql security definer set search_path = public as $$
declare q qr_codes; p pets;
begin
  if c is null or length(c) > 64 then return; end if;
  select * into q from qr_codes where code = c and active for update;
  if not found then return; end if;
  select * into p from pets where id = q.pet_id;
  if p.ai_verified_at is null then return; end if;
  if not exists (select 1 from qr_scans where qr_id = q.id and scanned_at > now() - interval '15 minutes') then
    insert into qr_scans (qr_id) values (q.id);
    perform send_notification(p.owner_id, 'qr_scan', p.name || '''s QR tag was scanned', 'Someone viewed the tag. They may submit a location shortly.', '/dashboard?tab=scans');
  end if;
  return query select p.name, p.species, p.breed, p.color, p.marks, p.photo_url, p.license_no;
end $$;
revoke all on function qr_lookup(text) from public;
grant execute on function qr_lookup(text) to anon, authenticated;

-- Sending a finder report: limited to 5 per tag per hour, with length limits, a phone-number check and no links.
create or replace function qr_report_found(c text, flat float8, flng float8, fnote text, fname text, fphone text) returns void
language plpgsql security definer set search_path = public as $$
declare q qr_codes; p pets; v_note text; v_name text; v_phone text;
begin
  select * into q from qr_codes where code = c and active for update;
  if not found then raise exception 'Invalid QR code'; end if;
  select * into p from pets where id = q.pet_id;
  if p.ai_verified_at is null then raise exception 'This pet tag is not publicly available yet.'; end if;

  v_note  := left(btrim(coalesce(fnote, '')), 300);
  v_name  := left(btrim(coalesce(fname, '')), 60);
  v_phone := left(btrim(coalesce(fphone, '')), 20);

  if v_note ~* '(https?:|www\.|bit\.ly|t\.me)' or v_name ~* '(https?:|www\.|bit\.ly|t\.me)' then
    raise exception 'Please do not include links in your message.';
  end if;
  if v_phone <> '' and v_phone !~ '^[+0-9][0-9 ()-]{6,18}$' then
    raise exception 'Please enter a valid phone number.';
  end if;
  if (select count(*) from qr_scans where qr_id = q.id and is_report and scanned_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many reports for this tag right now. Please try again later.';
  end if;
  if flat is null or flng is null or flat not between -90 and 90 or flng not between -180 and 180 then
    flat := null; flng := null;
  end if;

  insert into qr_scans (qr_id, lat, lng, note, finder_name, is_report)
  values (q.id, round(flat::numeric, 3), round(flng::numeric, 3), nullif(v_note, ''), nullif(v_name, ''), true);
  perform send_notification(p.owner_id, 'qr_found', p.name || ' was found!',
    coalesce(nullif(v_name, ''), 'A finder') || ' says: ' || v_note || ' Contact: ' || coalesce(nullif(v_phone, ''), 'not provided'), '/dashboard?tab=scans');
end $$;

-- Public directory returns pet details only. Owner IDs, contact data, microchips and embeddings stay private.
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

create or replace function license_lookup(l text) returns text language sql stable security definer set search_path = public as $$
  select q.code from qr_codes q join pets p on p.id = q.pet_id
  where p.license_no = upper(trim(l)) and q.active and p.ai_verified_at is not null
  limit 1
$$;
revoke all on function license_lookup(text) from public;
grant execute on function license_lookup(text) to anon, authenticated;

drop function if exists match_found(vector, float8, float8, text, int);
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

-- Match reports and notify only the involved owners; do not broadcast no-match reports to the community.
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

drop function if exists broadcast_alert(text, uuid, text, text, text);

-- ============ 2. RATE LIMITS FOR SIGNED-IN USERS ============
-- Generous limits that normal use should not reach. Admins are exempt.
create or replace function limit_rate() returns trigger
language plpgsql security definer set search_path = public as $$
declare col text := tg_argv[0]; max_n int := tg_argv[1]::int; win interval := tg_argv[2]::interval; uid uuid; n int;
begin
  new.created_at := now();
  uid := nullif(to_jsonb(new) ->> col, '')::uuid;
  if uid is null or is_admin() then return new; end if;
  execute format('select count(*) from %I where %I = $1 and created_at > now() - $2', tg_table_name, col) into n using uid, win;
  if n >= max_n then raise exception 'You are doing that too often. Please try again later.'; end if;
  return new;
end $$;
revoke execute on function limit_rate() from public, anon, authenticated;

drop trigger if exists rate_limit_lost on lost_reports;
create trigger rate_limit_lost before insert on lost_reports for each row execute function limit_rate('owner_id', '10', '1 day');
drop trigger if exists rate_limit_found on found_reports;
create trigger rate_limit_found before insert on found_reports for each row execute function limit_rate('owner_id', '10', '1 day');
drop trigger if exists rate_limit_pets on pets;
create trigger rate_limit_pets before insert on pets for each row execute function limit_rate('owner_id', '30', '1 day');
drop trigger if exists rate_limit_messages on messages;
create trigger rate_limit_messages before insert on messages for each row execute function limit_rate('from_user', '30', '1 hour');
drop trigger if exists rate_limit_sightings on sightings;
create trigger rate_limit_sightings before insert on sightings for each row execute function limit_rate('reporter_id', '20', '1 hour');
drop trigger if exists rate_limit_emergency on emergency_reports;
create trigger rate_limit_emergency before insert on emergency_reports for each row execute function limit_rate('reporter_id', '10', '1 hour');
drop trigger if exists rate_limit_orgs on rescue_orgs;
create trigger rate_limit_orgs before insert on rescue_orgs for each row execute function limit_rate('owner_id', '3', '30 days');
drop trigger if exists rate_limit_stories on reunion_stories;
create trigger rate_limit_stories before insert on reunion_stories for each row execute function limit_rate('owner_id', '5', '1 day');

-- ============ 3. LEAST PRIVILEGE FOR VISITORS WHO ARE NOT LOGGED IN ============
-- Public pages continue to use lost_reports, found_reports, sightings, rescue_orgs, reunion_stories and ai_settings.
revoke select on profiles, pets, qr_codes, qr_scans, report_private, ai_matches, notifications, messages,
                 saved_pets, push_subscriptions, emergency_reports from anon;
revoke insert, update on pets from public, anon, authenticated;
revoke select on lost_reports, found_reports, sightings from public, anon;
grant select (id, report_code, pet_id, pet_name, species, breed, age, gender, color, marks, collar, last_seen, city, locality, landmark, lat, lng, photos, status, is_demo, created_at) on lost_reports to anon;
grant select (id, report_code, species, breed, age, gender, color, marks, collar, condition, has_pet, found_at, city, locality, landmark, lat, lng, photos, status, is_demo, created_at) on found_reports to anon;
grant select (id, lost_report_id, photo, lat, lng, seen_at, created_at) on sightings to anon;

-- Revoke direct calls by visitors to functions intended for signed-in users.
-- is_admin()/is_verified() are not touched because row-level-security policies call them.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('process_lost_report', 'process_found_report', 'process_pet', 'send_report_message', 'match_found')
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
