-- FireCall Phase 1: schema, RLS, helper functions. No real BFP data here (see seed.sql, Phase 4).
create extension if not exists postgis;
create extension if not exists pgcrypto;

-- ENUMS
create type incident_status as enum ('received','verified','station_assigned','dispatched','on_scene','resolved','false_alarm','cancelled');
create type station_type as enum ('main','substation');
create type availability_status as enum ('available','limited','unavailable','off_duty');
create type assignment_status as enum ('pending','accepted','declined','en_route','on_scene','completed');

-- ROLES / USERS
create table roles (id smallint primary key, name text unique not null);
insert into roles values (1,'citizen'),(2,'firefighter'),(3,'dispatcher'),(4,'admin');

create table users (
  id uuid primary key references auth.users(id) on delete cascade,
  role_id smallint not null default 1 references roles(id),
  full_name text, phone text,
  is_verified boolean not null default false,  -- firefighter/dispatcher need admin verification
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- GEOGRAPHY (verify against PSGC + BFP-12 jurisdiction before seeding)
create table provinces (id serial primary key, psgc_code text unique, name text not null, is_huc boolean default false);
create table cities_municipalities (id serial primary key, psgc_code text unique, province_id int not null references provinces(id), name text not null, is_city boolean default false);
create table barangays (id serial primary key, psgc_code text unique, city_municipality_id int not null references cities_municipalities(id), name text not null);

-- STATIONS
create table fire_stations (
  id uuid primary key default gen_random_uuid(),
  official_name text not null,
  type station_type not null default 'main',
  parent_station_id uuid references fire_stations(id),
  barangay_id int references barangays(id),
  city_municipality_id int not null references cities_municipalities(id),
  province_id int not null references provinces(id),
  address text not null,
  location geography(Point,4326) not null,
  is_active boolean not null default true,
  is_verified boolean not null default false,   -- false = sample/unverified data
  data_source text,                             -- e.g. 'BFP-12 official list 2026'
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create index on fire_stations using gist(location);
create index on fire_stations(province_id, city_municipality_id);

create table station_contacts (id uuid primary key default gen_random_uuid(), station_id uuid not null references fire_stations(id) on delete cascade, label text default 'Hotline', phone text not null, is_primary boolean default false);
create table station_personnel (id uuid primary key default gen_random_uuid(), station_id uuid not null references fire_stations(id), user_id uuid not null references users(id), rank text, is_on_duty boolean default false, unique(station_id,user_id));
create table station_availability (
  station_id uuid primary key references fire_stations(id) on delete cascade,
  status availability_status not null default 'available',
  trucks_available int not null default 0 check (trucks_available >= 0),
  personnel_available int not null default 0 check (personnel_available >= 0),
  updated_by uuid references users(id), updated_at timestamptz default now()
);

-- INCIDENTS
create sequence incident_seq;
create table fire_incidents (
  id uuid primary key default gen_random_uuid(),
  reference_no text unique not null default ('FC-' || to_char(now(),'YYYYMMDD') || '-' || lpad(nextval('incident_seq')::text,6,'0')),
  reporter_id uuid references users(id),
  reporter_name text not null, reporter_phone text not null,
  incident_type text not null, description text not null, address text not null,
  province_id int references provinces(id), city_municipality_id int references cities_municipalities(id), barangay_id int references barangays(id),
  location geography(Point,4326) not null,
  status incident_status not null default 'received',
  verified_by uuid references users(id), assigned_station_id uuid references fire_stations(id),
  created_at timestamptz default now(), resolved_at timestamptz
);
create index on fire_incidents(status, created_at desc);
create index on fire_incidents using gist(location);
create index on fire_incidents(reporter_id);

create table incident_assignments (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references fire_incidents(id) on delete cascade,
  station_id uuid not null references fire_stations(id),
  assigned_by uuid not null references users(id),   -- dispatcher authorization
  status assignment_status not null default 'pending',
  assigned_at timestamptz default now(), accepted_at timestamptz, dispatched_at timestamptz, on_scene_at timestamptz, completed_at timestamptz
);
create table incident_status_history (id bigserial primary key, incident_id uuid not null references fire_incidents(id) on delete cascade, status incident_status not null, changed_by uuid references users(id), note text, created_at timestamptz default now());
create table incident_attachments (id uuid primary key default gen_random_uuid(), incident_id uuid not null references fire_incidents(id) on delete cascade, storage_path text not null, mime_type text check (mime_type in ('image/jpeg','image/png','image/webp')), uploaded_by uuid references users(id), created_at timestamptz default now());
create table notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null references users(id) on delete cascade, incident_id uuid references fire_incidents(id), title text, body text, is_read boolean default false, created_at timestamptz default now());
create table push_tokens (user_id uuid references users(id) on delete cascade, token text primary key, created_at timestamptz default now());

-- Feature 2: live responder location, off unless BFP enables it
create table app_settings (key text primary key, value jsonb not null);
insert into app_settings values ('share_responder_location', 'false');
create table responder_locations (assignment_id uuid primary key references incident_assignments(id) on delete cascade, location geography(Point,4326) not null, updated_at timestamptz default now());

create table audit_logs (id bigserial primary key, actor_id uuid, action text not null, table_name text, record_id text, old_data jsonb, new_data jsonb, created_at timestamptz default now());

-- HELPERS
create function app_role() returns text language sql stable security definer set search_path=public as
$$ select r.name from users u join roles r on r.id=u.role_id where u.id=auth.uid() and u.is_active $$;
create function is_staff() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from users u join roles r on r.id=u.role_id where u.id=auth.uid() and u.is_active and u.is_verified and r.name in ('firefighter','dispatcher','admin')) $$;
create function is_dispatcher() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from users u join roles r on r.id=u.role_id where u.id=auth.uid() and u.is_active and u.is_verified and r.name in ('dispatcher','admin')) $$;
create function is_admin() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from users u join roles r on r.id=u.role_id where u.id=auth.uid() and u.is_active and u.is_verified and r.name='admin') $$;

-- Rate limit: max 3 reports / 15 min per reporter
create function limit_incident_rate() returns trigger language plpgsql as $$
begin
  if (select count(*) from fire_incidents where reporter_id = new.reporter_id and created_at > now() - interval '15 minutes') >= 3 then
    raise exception 'Too many reports. Please call the station directly.';
  end if;
  return new;
end $$;
create trigger trg_rate before insert on fire_incidents for each row execute function limit_incident_rate();

-- Status history on change
create function log_status() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op='INSERT' or new.status is distinct from old.status then
    insert into incident_status_history(incident_id,status,changed_by) values (new.id,new.status,auth.uid());
  end if;
  return new;
end $$;
create trigger trg_status after insert or update on fire_incidents for each row execute function log_status();

-- Feature 1: ranked candidate stations (citizen-safe: no personnel data).
-- Final ranking by road ETA is done in the Edge Function via Google Routes API.
create function candidate_stations(lat double precision, lng double precision, max_results int default 8)
returns table(station_id uuid, official_name text, straight_km numeric, status availability_status, trucks_available int, personnel_available int)
language sql stable security definer set search_path=public as $$
  select s.id, s.official_name,
         round((st_distance(s.location, st_point(lng,lat)::geography)/1000)::numeric,2),
         a.status, a.trucks_available, a.personnel_available
  from fire_stations s left join station_availability a on a.station_id=s.id
  where s.is_active
  order by (coalesce(a.status,'unavailable') in ('available','limited')) desc,
           st_distance(s.location, st_point(lng,lat)::geography)
  limit max_results $$;

-- RLS
alter table users enable row level security; alter table fire_stations enable row level security;
alter table station_contacts enable row level security; alter table station_personnel enable row level security;
alter table station_availability enable row level security; alter table fire_incidents enable row level security;
alter table incident_assignments enable row level security; alter table incident_status_history enable row level security;
alter table incident_attachments enable row level security; alter table notifications enable row level security;
alter table responder_locations enable row level security; alter table audit_logs enable row level security;
alter table provinces enable row level security; alter table cities_municipalities enable row level security; alter table barangays enable row level security;
alter table app_settings enable row level security; alter table push_tokens enable row level security;

create policy geo_read_p on provinces for select using (true);
create policy geo_read_c on cities_municipalities for select using (true);
create policy geo_read_b on barangays for select using (true);
create policy geo_admin_p on provinces for all using (is_admin()) with check (is_admin());
create policy geo_admin_c on cities_municipalities for all using (is_admin()) with check (is_admin());
create policy geo_admin_b on barangays for all using (is_admin()) with check (is_admin());

create policy st_read on fire_stations for select using (is_active or is_admin());
create policy st_admin on fire_stations for all using (is_admin()) with check (is_admin());
create policy sc_read on station_contacts for select using (true);
create policy sc_admin on station_contacts for all using (is_admin()) with check (is_admin());
create policy sp_staff on station_personnel for select using (is_staff());
create policy sp_admin on station_personnel for all using (is_admin()) with check (is_admin());
create policy sa_staff on station_availability for select using (is_staff());
create policy sa_write on station_availability for all using (is_dispatcher()) with check (is_dispatcher());

create policy u_self on users for select using (id = auth.uid() or is_admin());
create policy u_self_upd on users for update using (id = auth.uid()) with check (id = auth.uid() and role_id = (select role_id from users where id = auth.uid()) and is_verified = (select is_verified from users where id = auth.uid()));
create policy u_admin on users for all using (is_admin()) with check (is_admin());

create policy inc_insert on fire_incidents for insert to authenticated with check (reporter_id = auth.uid() and status = 'received');
create policy inc_own on fire_incidents for select using (reporter_id = auth.uid());
create policy inc_staff on fire_incidents for select using (is_staff());
create policy inc_dispatch on fire_incidents for update using (is_dispatcher()) with check (is_dispatcher());

create policy ia_staff on incident_assignments for select using (is_staff());
create policy ia_dispatch on incident_assignments for insert with check (is_dispatcher());
create policy ia_update on incident_assignments for update using (is_staff()) with check (is_staff());

create policy ish_own on incident_status_history for select using (exists(select 1 from fire_incidents i where i.id=incident_id and i.reporter_id=auth.uid()) or is_staff());
create policy att_ins on incident_attachments for insert with check (uploaded_by = auth.uid());
create policy att_read on incident_attachments for select using (is_staff() or exists(select 1 from fire_incidents i where i.id=incident_id and i.reporter_id=auth.uid()));
create policy n_own on notifications for select using (user_id = auth.uid());
create policy n_own_upd on notifications for update using (user_id = auth.uid());
create policy pt_own on push_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy rl_staff on responder_locations for all using (is_staff()) with check (is_staff());
create policy rl_citizen on responder_locations for select using (
  (select (value)::text = 'true' from app_settings where key='share_responder_location')
  and exists(select 1 from incident_assignments a join fire_incidents i on i.id=a.incident_id where a.id=assignment_id and i.reporter_id=auth.uid()));
create policy set_read on app_settings for select using (true);
create policy set_admin on app_settings for all using (is_admin()) with check (is_admin());
create policy audit_admin on audit_logs for select using (is_admin());
-- Allow stations to exist before official coordinates are supplied; they stay hidden from "nearest" until located.
alter table fire_stations alter column location drop not null;
alter table fire_stations add constraint verified_needs_location check (is_verified = false or location is not null);
create or replace function candidate_stations(lat double precision, lng double precision, max_results int default 8)
returns table(station_id uuid, official_name text, straight_km numeric, status availability_status, trucks_available int, personnel_available int)
language sql stable security definer set search_path=public as $$
  select s.id, s.official_name,
         round((st_distance(s.location, st_point(lng,lat)::geography)/1000)::numeric,2),
         a.status, a.trucks_available, a.personnel_available
  from fire_stations s left join station_availability a on a.station_id=s.id
  where s.is_active and s.location is not null
  order by (coalesce(a.status,'unavailable') in ('available','limited')) desc,
           st_distance(s.location, st_point(lng,lat)::geography)
  limit max_results $$;
-- Phase 3: auth profile trigger, role approval, audit logging, secure photo storage.
alter table users add column requested_role text check (requested_role in ('firefighter','dispatcher'));

-- Every new auth user (including anonymous guests) becomes a CITIZEN. Metadata can only REQUEST a staff role.
create function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
declare req text := new.raw_user_meta_data->>'requested_role';
begin
  insert into users(id, role_id, full_name, phone, requested_role)
  values (new.id, 1, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'phone',
          case when req in ('firefighter','dispatcher') then req end)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Users may edit only their own name/phone: never role, verification, active flag.
drop policy u_self_upd on users;
create policy u_self_upd on users for update using (id = auth.uid())
  with check (id = auth.uid()
    and role_id = (select role_id from users where id = auth.uid())
    and is_verified = (select is_verified from users where id = auth.uid())
    and is_active = (select is_active from users where id = auth.uid()));

-- Admin-only approval. Bootstrap the FIRST admin manually in the SQL editor (see README).
create function approve_user(target uuid, new_role text) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_admin() then raise exception 'admin only'; end if;
  update users set role_id = (select id from roles where name = new_role), is_verified = true, requested_role = null where id = target;
end $$;
revoke all on function approve_user(uuid, text) from public, anon;
grant execute on function approve_user(uuid, text) to authenticated;

-- Audit trail
create function audit_row() returns trigger language plpgsql security definer set search_path=public as $$
declare rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into audit_logs(actor_id, action, table_name, record_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name, coalesce(rec->>'id', rec->>'station_id'),
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
create trigger aud_users after update or delete on users for each row execute function audit_row();
create trigger aud_stations after insert or update or delete on fire_stations for each row execute function audit_row();
create trigger aud_avail after update on station_availability for each row execute function audit_row();
create trigger aud_assign after insert or update on incident_assignments for each row execute function audit_row();
create trigger aud_incidents after update or delete on fire_incidents for each row execute function audit_row();

-- Private photo bucket: 5 MB, images only; files live under <user_id>/...
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('incident-photos','incident-photos',false,5242880,array['image/jpeg','image/png','image/webp']);
create policy photo_insert on storage.objects for insert to authenticated
  with check (bucket_id='incident-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy photo_read on storage.objects for select to authenticated
  using (bucket_id='incident-photos' and ((storage.foldername(name))[1] = auth.uid()::text or is_staff()));
-- Phase 4: directory view + admin-only helpers for editing hotline and coordinates.
create view fire_stations_public with (security_invoker = true) as
select s.id, s.official_name, s.type, s.address, s.is_active, s.is_verified,
       st_y(s.location::geometry) as lat, st_x(s.location::geometry) as lng,
       p.id as province_id, p.name as province, c.id as city_id, c.name as city, b.name as barangay,
       (select sc.phone from station_contacts sc where sc.station_id = s.id order by sc.is_primary desc, sc.label limit 1) as phone
from fire_stations s
join provinces p on p.id = s.province_id
join cities_municipalities c on c.id = s.city_municipality_id
left join barangays b on b.id = s.barangay_id;
grant select on fire_stations_public to anon, authenticated;

create function set_station_location(sid uuid, lat double precision, lng double precision) returns void
language plpgsql security definer set search_path=public as $$
begin
  if not is_admin() then raise exception 'admin only'; end if;
  if lat not between 4 and 10.5 or lng not between 121 and 127 then raise exception 'coordinates outside Region XII area'; end if;
  update fire_stations set location = st_point(lng, lat)::geography, updated_at = now() where id = sid;
end $$;

create function set_station_hotline(sid uuid, phone text) returns void
language plpgsql security definer set search_path=public as $$
begin
  if not is_admin() then raise exception 'admin only'; end if;
  if phone !~ '^[0-9+() -]{7,20}$' then raise exception 'invalid phone number'; end if;
  delete from station_contacts where station_id = sid and is_primary;
  insert into station_contacts(station_id, label, phone, is_primary) values (sid, 'Hotline', phone, true);
end $$;
revoke all on function set_station_location(uuid,double precision,double precision), set_station_hotline(uuid,text) from public, anon;
grant execute on function set_station_location(uuid,double precision,double precision), set_station_hotline(uuid,text) to authenticated;

-- every station gets an availability row (needed by dispatch in Phase 9)
insert into station_availability(station_id, status, trucks_available, personnel_available)
select id, 'unavailable', 0, 0 from fire_stations on conflict do nothing;
-- SEED --
-- Starting list supplied by project owner. UNVERIFIED: no coordinates, addresses or numbers yet.
-- General Santos City and Cotabato City are modeled as province-level (HUC) entries; confirm BFP-12 grouping.
insert into provinces(name,is_huc) values
 ('South Cotabato',false),('Cotabato Province',false),('Sultan Kudarat',false),('Sarangani',false),
 ('General Santos City',true),('Cotabato City',true);

insert into cities_municipalities(name,province_id,is_city)
select v.name, p.id, v.is_city from (values
 ('Koronadal City','South Cotabato',true),('Polomolok','South Cotabato',false),('Tupi','South Cotabato',false),
 ('Kidapawan City','Cotabato Province',true),('Midsayap','Cotabato Province',false),
 ('Tacurong City','Sultan Kudarat',true),('Isulan','Sultan Kudarat',false),
 ('Alabel','Sarangani',false),('Glan','Sarangani',false),
 ('General Santos City','General Santos City',true),('Cotabato City','Cotabato City',true)
) v(name,prov,is_city) join provinces p on p.name=v.prov;

insert into fire_stations(official_name,province_id,city_municipality_id,address,is_verified,data_source)
select c.name||' Fire Station', c.province_id, c.id, 'ADDRESS PENDING', false, 'Owner-provided list; awaiting BFP-12 verification'
from cities_municipalities c;
-- Phase 5: richer candidate list for the nearest-AVAILABLE-station ranking.
drop function if exists candidate_stations(double precision, double precision, int);
create function candidate_stations(lat double precision, lng double precision, max_results int default 10)
returns table(station_id uuid, official_name text, city text, phone text, lat double precision, lng double precision,
              straight_km numeric, status availability_status, trucks_available int, personnel_available int)
language sql stable security definer set search_path=public as $$
  select s.id, s.official_name, c.name,
         (select sc.phone from station_contacts sc where sc.station_id=s.id order by sc.is_primary desc limit 1),
         st_y(s.location::geometry), st_x(s.location::geometry),
         round((st_distance(s.location, st_point(candidate_stations.lng, candidate_stations.lat)::geography)/1000)::numeric,2),
         coalesce(a.status,'unavailable'), coalesce(a.trucks_available,0), coalesce(a.personnel_available,0)
  from fire_stations s
  join cities_municipalities c on c.id = s.city_municipality_id
  left join station_availability a on a.station_id = s.id
  where s.is_active and s.location is not null
  order by st_distance(s.location, st_point(candidate_stations.lng, candidate_stations.lat)::geography)
  limit max_results $$;
revoke all on function candidate_stations(double precision,double precision,int) from public, anon;
grant execute on function candidate_stations(double precision,double precision,int) to authenticated;
-- Phase 6: incident validation, dispatcher notification, realtime tracking.
alter table fire_incidents add column barangay_text text;

create function validate_incident() returns trigger language plpgsql as $$
begin
  if new.location is null
     or st_y(new.location::geometry) not between 4 and 10.5 or st_x(new.location::geometry) not between 121 and 127 then
    raise exception 'Incident location must be within the Region XII area.';
  end if;
  if length(trim(new.reporter_name)) < 2 or length(new.reporter_name) > 100 then raise exception 'Invalid reporter name.'; end if;
  if new.reporter_phone !~ '^(\+63|0)[0-9]{9,10}$' then raise exception 'Invalid contact number.'; end if;
  if length(trim(new.description)) < 5 or length(new.description) > 1000 then raise exception 'Description must be 5 to 1000 characters.'; end if;
  if length(trim(new.address)) < 3 or length(new.address) > 300 then raise exception 'Invalid address.'; end if;
  new.status := 'received'; new.verified_by := null; new.assigned_station_id := null; new.resolved_at := null;
  return new;
end $$;
create trigger trg_validate before insert on fire_incidents for each row execute function validate_incident();

-- Notify verified dispatchers/admins (push delivery added in Phase 10).
create function notify_dispatchers() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into notifications(user_id, incident_id, title, body)
  select u.id, new.id, 'New fire report ' || new.reference_no, new.incident_type || ' · ' || new.address
  from users u where u.role_id in (3,4) and u.is_verified and u.is_active;
  return new;
end $$;
create trigger trg_notify after insert on fire_incidents for each row execute function notify_dispatchers();

-- Live status for reporters (RLS still applies to what each person receives).
alter publication supabase_realtime add table fire_incidents, incident_status_history, notifications;


-- ===== Phase 7 (0007_firefighter.sql) =====
-- Phase 7: firefighter app. Assignment workflow, station notifications, responder location.
-- Firefighters act on assignments for their own station through respond_assignment(); dispatchers can act on any.

create index if not exists idx_assignments_station_status on incident_assignments(station_id, status);
create index if not exists idx_incidents_station on fire_incidents(assigned_station_id);

-- Station the signed-in responder belongs to (prefers the on-duty posting).
create function my_station_id() returns uuid language sql stable security definer set search_path=public as $$
  select station_id from station_personnel where user_id = auth.uid()
  order by is_on_duty desc, station_id limit 1
$$;
revoke all on function my_station_id() from public, anon;
grant execute on function my_station_id() to authenticated;

-- Tell the crew when a dispatcher assigns them an incident.
create function notify_station_assignment() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into notifications(user_id, incident_id, title, body)
  select p.user_id, new.incident_id, 'New assignment',
         i.reference_no || ' · ' || i.incident_type || ' · ' || i.address
  from station_personnel p join fire_incidents i on i.id = new.incident_id
  where p.station_id = new.station_id;
  return new;
end $$;
create trigger trg_notify_station after insert on incident_assignments for each row execute function notify_station_assignment();

-- Response action. Mirrors the assignment timestamp and the incident status, and logs the note.
create function respond_assignment(p_assignment uuid, p_status assignment_status, p_note text default null)
returns incident_assignments language plpgsql security definer set search_path=public as $$
declare a incident_assignments; inc_status incident_status; rank_new int; rank_old int;
begin
  if not is_staff() then raise exception 'Only verified responders can update assignments.'; end if;

  select * into a from incident_assignments where id = p_assignment for update;
  if not found then raise exception 'Assignment not found.'; end if;
  if not (is_dispatcher() or a.station_id = my_station_id()) then
    raise exception 'This assignment belongs to another station.';
  end if;
  if a.status in ('completed','declined') then raise exception 'This assignment is already closed.'; end if;

  rank_old := case a.status when 'pending' then 0 when 'accepted' then 1 when 'en_route' then 2 when 'on_scene' then 3 else 4 end;
  rank_new := case p_status when 'pending' then 0 when 'accepted' then 1 when 'en_route' then 2 when 'on_scene' then 3 else 4 end;
  if p_status <> 'declined' and rank_new < rank_old then raise exception 'Status cannot go backwards.'; end if;

  update incident_assignments set
    status        = p_status,
    accepted_at   = case when p_status = 'accepted'  then now() else accepted_at end,
    dispatched_at = case when p_status = 'en_route'  then now() else dispatched_at end,
    on_scene_at   = case when p_status = 'on_scene'  then now() else on_scene_at end,
    completed_at  = case when p_status = 'completed' then now() else completed_at end
  where id = a.id returning * into a;

  inc_status := (case p_status
                   when 'accepted'  then 'station_assigned'
                   when 'en_route'  then 'dispatched'
                   when 'on_scene'  then 'on_scene'
                   when 'completed' then 'resolved'
                   else null end)::incident_status;

  if inc_status is not null then
    update fire_incidents
       set status = inc_status,
           resolved_at = case when inc_status = 'resolved' then now() else resolved_at end
     where id = a.incident_id and status not in ('cancelled','false_alarm');
    if p_note is not null then
      insert into incident_status_history(incident_id, status, changed_by, note)
      values (a.incident_id, inc_status, auth.uid(), p_note);
    end if;
  end if;

  return a;
end $$;
revoke all on function respond_assignment(uuid, assignment_status, text) from public, anon;
grant execute on function respond_assignment(uuid, assignment_status, text) to authenticated;

-- Optional live responder position (only while BFP enables app_settings.share_responder_location).
create function set_responder_location(p_assignment uuid, p_lat double precision, p_lng double precision)
returns void language plpgsql security definer set search_path=public as $$
declare a incident_assignments; enabled text;
begin
  if not is_staff() then raise exception 'Only verified responders can share a location.'; end if;
  select (value)::text into enabled from app_settings where key = 'share_responder_location';
  if coalesce(enabled,'false') <> 'true' then raise exception 'Responder location sharing is disabled.'; end if;

  select * into a from incident_assignments where id = p_assignment;
  if not found then raise exception 'Assignment not found.'; end if;
  if not (is_dispatcher() or a.station_id = my_station_id()) then raise exception 'Not your assignment.'; end if;
  if p_lat not between 4 and 10.5 or p_lng not between 121 and 127 then raise exception 'Location must be within Region XII.'; end if;

  insert into responder_locations(assignment_id, location, updated_at)
  values (a.id, st_point(p_lng, p_lat)::geography, now())
  on conflict (assignment_id) do update set location = excluded.location, updated_at = now();
end $$;
revoke all on function set_responder_location(uuid, double precision, double precision) from public, anon;
grant execute on function set_responder_location(uuid, double precision, double precision) to authenticated;

-- Responders must go through respond_assignment() so assignment and incident stay in sync.
drop policy ia_update on incident_assignments;
create policy ia_update on incident_assignments for update using (is_dispatcher()) with check (is_dispatcher());

-- Least privilege: dispatchers/admins see every assignment, crews only their own station's.
drop policy ia_staff on incident_assignments;
create policy ia_staff on incident_assignments for select using (is_dispatcher() or station_id = my_station_id());

-- Same for incidents: a crew sees the reports dispatched to it, not every report in the region.
drop policy inc_staff on fire_incidents;
create policy inc_staff on fire_incidents for select using (
  is_dispatcher()
  or (is_staff() and exists (
    select 1 from incident_assignments a
    where a.incident_id = fire_incidents.id and a.station_id = my_station_id()
  ))
);

-- Read models for the responder app (security invoker: RLS still applies).
create function my_station() returns table (
  station_id uuid, official_name text, address text, status availability_status,
  trucks_available int, personnel_available int, lat double precision, lng double precision
) language sql stable set search_path=public as $$
  select s.id, s.official_name, s.address, sa.status, sa.trucks_available, sa.personnel_available,
         st_y(s.location::geometry), st_x(s.location::geometry)
  from fire_stations s left join station_availability sa on sa.station_id = s.id
  where s.id = my_station_id()
$$;

create function my_assignments() returns table (
  assignment_id uuid, assignment_status assignment_status, assigned_at timestamptz,
  incident_id uuid, reference_no text, incident_type text, description text, address text,
  incident_status incident_status, reported_at timestamptz,
  reporter_name text, reporter_phone text, lat double precision, lng double precision,
  station_id uuid, station_name text
) language sql stable set search_path=public as $$
  select a.id, a.status, a.assigned_at,
         i.id, i.reference_no, i.incident_type, i.description, i.address,
         i.status, i.created_at, i.reporter_name, i.reporter_phone,
         st_y(i.location::geometry), st_x(i.location::geometry), s.id, s.official_name
  from incident_assignments a
  join fire_incidents i on i.id = a.incident_id
  join fire_stations s on s.id = a.station_id
  where a.station_id = my_station_id() or is_dispatcher()
  order by (a.status in ('pending','accepted','en_route','on_scene')) desc, i.created_at desc
$$;

grant execute on function my_station() to authenticated;
grant execute on function my_assignments() to authenticated;


-- ===== 0008_incident_delete_cascade.sql =====
-- Deleting an incident was blocked by the notifications FK (no ON DELETE action).
-- Notifications about a deleted incident are meaningless, so cascade them.
alter table notifications drop constraint notifications_incident_id_fkey;
alter table notifications add constraint notifications_incident_id_fkey
  foreign key (incident_id) references fire_incidents(id) on delete cascade;

-- Same gap for the tables keyed to an incident that are not cascade-protected yet.
alter table incident_assignments drop constraint incident_assignments_incident_id_fkey;
alter table incident_assignments add constraint incident_assignments_incident_id_fkey
  foreign key (incident_id) references fire_incidents(id) on delete cascade;

alter table incident_status_history drop constraint incident_status_history_incident_id_fkey;
alter table incident_status_history add constraint incident_status_history_incident_id_fkey
  foreign key (incident_id) references fire_incidents(id) on delete cascade;


-- ===== 0009_admin.sql =====
-- Phase 9: admin panel operations.
-- Dispatcher RPCs (dispatch, status, availability, cancel), read models for the
-- admin pages (incidents, stations, users, dashboard, reports), and admin-only
-- geographic directory helpers. Every security-definer function re-checks the
-- caller's role, so grants alone never expose data.

-- ---------------------------------------------------------------------------
-- DISPATCH
-- ---------------------------------------------------------------------------

-- Assign a station to an incident. Allows several stations on one incident
-- (e.g. a main station plus a substation), but never a duplicate active
-- assignment for the same station.
create or replace function dispatch_incident(p_incident uuid, p_station uuid, p_note text default null)
returns incident_assignments language plpgsql security definer set search_path=public as $$
declare i fire_incidents; st fire_stations; a incident_assignments; hist_from bigint;
begin
  if not is_dispatcher() then raise exception 'Only verified dispatchers can dispatch incidents.'; end if;

  select * into i from fire_incidents where id = p_incident for update;
  if not found then raise exception 'Incident not found.'; end if;
  if i.status in ('resolved', 'false_alarm', 'cancelled') then
    raise exception 'This incident is already closed.';
  end if;

  select * into st from fire_stations where id = p_station;
  if not found then raise exception 'Station not found.'; end if;
  if not st.is_active then raise exception 'That station is marked inactive.'; end if;
  if not st.is_verified then raise exception 'Verify the station details before dispatching to it.'; end if;

  if exists (
    select 1 from incident_assignments
    where incident_id = i.id and station_id = p_station
      and status in ('pending', 'accepted', 'en_route', 'on_scene')
  ) then
    raise exception 'That station already has an active assignment for this incident.';
  end if;

  insert into incident_assignments(incident_id, station_id, assigned_by, status)
  values (i.id, p_station, auth.uid(), 'pending')
  returning * into a;

  select coalesce(max(id), 0) into hist_from from incident_status_history where incident_id = i.id;
  update fire_incidents
     set status = 'station_assigned', assigned_station_id = p_station
   where id = i.id;

  -- The status trigger wrote the history row; attach the dispatcher note to it.
  update incident_status_history
     set note = coalesce(p_note, 'Dispatched ' || st.official_name)
   where incident_id = i.id and id > hist_from;

  return a;
end $$;
revoke all on function dispatch_incident(uuid, uuid, text) from public, anon;
grant execute on function dispatch_incident(uuid, uuid, text) to authenticated;

-- Dispatcher-only status changes. Crew progress (en_route/on_scene/completed)
-- stays in respond_assignment(); this covers verify and the closing statuses.
create or replace function update_incident_status(p_incident uuid, p_status incident_status, p_note text default null)
returns fire_incidents language plpgsql security definer set search_path=public as $$
declare i fire_incidents; hist_from bigint;
begin
  if not is_dispatcher() then raise exception 'Only verified dispatchers can change incident status.'; end if;
  if p_status not in ('verified', 'false_alarm', 'cancelled', 'resolved') then
    raise exception 'Dispatchers may only verify, resolve, cancel or mark an incident a false alarm.';
  end if;

  select * into i from fire_incidents where id = p_incident for update;
  if not found then raise exception 'Incident not found.'; end if;
  if i.status in ('resolved', 'false_alarm', 'cancelled') then
    raise exception 'This incident is already closed.';
  end if;
  if p_status = 'verified' and i.status <> 'received' then
    raise exception 'Only a received report can be verified.';
  end if;

  select coalesce(max(id), 0) into hist_from from incident_status_history where incident_id = i.id;

  update fire_incidents set
    status = p_status,
    verified_by = case when p_status = 'verified' then auth.uid() else verified_by end,
    resolved_at = case when p_status = 'resolved' then now() else resolved_at end
  where id = i.id
  returning * into i;

  update incident_status_history
     set note = coalesce(p_note, case p_status
                                  when 'verified' then 'Report verified by dispatch'
                                  when 'resolved' then 'Resolved by dispatch'
                                  when 'false_alarm' then 'Marked as a false alarm'
                                  else 'Cancelled by dispatch' end)
   where incident_id = i.id and id > hist_from;

  -- Close whatever the crews have not closed themselves.
  if p_status = 'resolved' then
    update incident_assignments
       set status = 'completed', completed_at = now()
     where incident_id = i.id and status in ('pending', 'accepted', 'en_route', 'on_scene');
  elsif p_status in ('false_alarm', 'cancelled') then
    update incident_assignments
       set status = 'declined'
     where incident_id = i.id and status in ('pending', 'accepted', 'en_route', 'on_scene');
  end if;

  return i;
end $$;
revoke all on function update_incident_status(uuid, incident_status, text) from public, anon;
grant execute on function update_incident_status(uuid, incident_status, text) to authenticated;

-- Withdraw one station from an incident. If it was the last active response,
-- the incident goes back to "verified" and loses its assigned station.
create or replace function cancel_assignment(p_assignment uuid, p_note text default null)
returns incident_assignments language plpgsql security definer set search_path=public as $$
declare a incident_assignments; i fire_incidents; left_station uuid;
begin
  if not is_dispatcher() then raise exception 'Only verified dispatchers can cancel an assignment.'; end if;

  select * into a from incident_assignments where id = p_assignment for update;
  if not found then raise exception 'Assignment not found.'; end if;
  if a.status in ('completed', 'declined') then raise exception 'This assignment is already closed.'; end if;

  update incident_assignments set status = 'declined' where id = a.id returning * into a;

  select station_id into left_station
    from incident_assignments
   where incident_id = a.incident_id and status in ('pending', 'accepted', 'en_route', 'on_scene')
   order by assigned_at limit 1;

  select * into i from fire_incidents where id = a.incident_id for update;
  if i.status in ('station_assigned', 'dispatched') then
    if left_station is null then
      update fire_incidents set status = 'verified', assigned_station_id = null where id = i.id;
      insert into incident_status_history(incident_id, status, changed_by, note)
      values (i.id, 'verified', auth.uid(), coalesce(p_note, 'All responding stations were withdrawn'));
    else
      update fire_incidents set assigned_station_id = left_station where id = i.id;
      insert into incident_status_history(incident_id, status, changed_by, note)
      values (i.id, i.status, auth.uid(), coalesce(p_note, 'Responding station was withdrawn; another station remains assigned'));
    end if;
  end if;

  return a;
end $$;
revoke all on function cancel_assignment(uuid, text) from public, anon;
grant execute on function cancel_assignment(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- STATION AVAILABILITY
-- ---------------------------------------------------------------------------
create or replace function set_station_availability(
  p_station uuid, p_status availability_status, p_trucks int, p_personnel int
) returns station_availability language plpgsql security definer set search_path=public as $$
declare a station_availability;
begin
  if not is_dispatcher() then raise exception 'Only verified dispatchers can set availability.'; end if;
  if p_trucks < 0 or p_personnel < 0 then raise exception 'Availability counts cannot be negative.'; end if;
  if p_status = 'available' and (p_trucks < 1 or p_personnel < 1) then
    raise exception 'An available station needs at least one truck and one crew member.';
  end if;

  insert into station_availability(station_id, status, trucks_available, personnel_available, updated_by, updated_at)
  values (p_station, p_status, p_trucks, p_personnel, auth.uid(), now())
  on conflict (station_id) do update
    set status = excluded.status,
        trucks_available = excluded.trucks_available,
        personnel_available = excluded.personnel_available,
        updated_by = auth.uid(),
        updated_at = now()
  returning * into a;

  return a;
end $$;
revoke all on function set_station_availability(uuid, availability_status, int, int) from public, anon;
grant execute on function set_station_availability(uuid, availability_status, int, int) to authenticated;

-- Admin setting used by the responder app: may crews broadcast their position?
create or replace function set_responder_location_sharing(p_enabled boolean)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if not is_admin() then raise exception 'admin only'; end if;
  insert into app_settings(key, value) values ('share_responder_location', to_jsonb(p_enabled))
  on conflict (key) do update set value = excluded.value;
  return p_enabled;
end $$;
revoke all on function set_responder_location_sharing(boolean) from public, anon;
grant execute on function set_responder_location_sharing(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- USER MANAGEMENT (admin only)
-- ---------------------------------------------------------------------------
create or replace function admin_users() returns table (
  id uuid, email text, full_name text, phone text, role_id smallint, role text,
  is_verified boolean, is_active boolean, requested_role text, created_at timestamptz
) language plpgsql stable security definer set search_path=public, auth as $$
begin
  if not is_admin() then raise exception 'admin only'; end if;
  return query
    select u.id, au.email::text, u.full_name, u.phone, u.role_id, r.name,
           u.is_verified, u.is_active, u.requested_role, u.created_at
    from public.users u
    join public.roles r on r.id = u.role_id
    left join auth.users au on au.id = u.id
    order by (u.requested_role is not null) desc, u.created_at desc;
end $$;
revoke all on function admin_users() from public, anon;
grant execute on function admin_users() to authenticated;

create or replace function set_user_active(p_target uuid, p_active boolean)
returns users language plpgsql security definer set search_path=public as $$
declare u users;
begin
  if not is_admin() then raise exception 'admin only'; end if;
  if p_target = auth.uid() and not p_active then raise exception 'You cannot deactivate your own account.'; end if;
  update users set is_active = p_active where id = p_target returning * into u;
  if u.id is null then raise exception 'User not found.'; end if;
  return u;
end $$;
revoke all on function set_user_active(uuid, boolean) from public, anon;
grant execute on function set_user_active(uuid, boolean) to authenticated;

create or replace function reject_role_request(p_target uuid)
returns users language plpgsql security definer set search_path=public as $$
declare u users;
begin
  if not is_admin() then raise exception 'admin only'; end if;
  update users set requested_role = null, is_verified = false where id = p_target returning * into u;
  if u.id is null then raise exception 'User not found.'; end if;
  return u;
end $$;
revoke all on function reject_role_request(uuid) from public, anon;
grant execute on function reject_role_request(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- READ MODELS
-- ---------------------------------------------------------------------------

-- Incident feed. Optional [p_from, p_to) window for the reports page.
create or replace function admin_incidents(p_from timestamptz default null, p_to timestamptz default null)
returns table (
  id uuid, reference_no text, reporter_name text, reporter_phone text,
  incident_type text, description text, address text, barangay_text text,
  province text, city text, status incident_status, created_at timestamptz, resolved_at timestamptz,
  lat double precision, lng double precision,
  assigned_station_id uuid, assigned_station text, verified_by uuid,
  active_assignment_id uuid, active_station_id uuid, active_station text,
  active_assignment_status assignment_status, assignment_count bigint
) language plpgsql stable security definer set search_path=public as $$
begin
  if not is_dispatcher() then raise exception 'Dispatchers only.'; end if;
  return query
    select i.id, i.reference_no, i.reporter_name, i.reporter_phone,
           i.incident_type, i.description, i.address, i.barangay_text,
           p.name, c.name, i.status, i.created_at, i.resolved_at,
           st_y(i.location::geometry), st_x(i.location::geometry),
           i.assigned_station_id, ast.official_name, i.verified_by,
           aa.id, aa.station_id, asta.official_name, aa.status,
           (select count(*) from incident_assignments x where x.incident_id = i.id)
    from fire_incidents i
    left join provinces p on p.id = i.province_id
    left join cities_municipalities c on c.id = i.city_municipality_id
    left join fire_stations ast on ast.id = i.assigned_station_id
    left join lateral (
      select a.* from incident_assignments a
      where a.incident_id = i.id
      order by (a.status in ('pending', 'accepted', 'en_route', 'on_scene')) desc, a.assigned_at desc
      limit 1
    ) aa on true
    left join fire_stations asta on asta.id = aa.station_id
    where (p_from is null or i.created_at >= p_from)
      and (p_to is null or i.created_at < p_to)
    order by i.created_at desc;
end $$;
revoke all on function admin_incidents(timestamptz, timestamptz) from public, anon;
grant execute on function admin_incidents(timestamptz, timestamptz) to authenticated;

-- Station board with availability, crew count and current load.
create or replace function admin_stations() returns table (
  id uuid, official_name text, city text, province text, address text, phone text,
  lat double precision, lng double precision, is_active boolean, is_verified boolean,
  status availability_status, trucks_available int, personnel_available int,
  availability_updated_at timestamptz, crew_on_duty bigint, active_assignments bigint
) language plpgsql stable security definer set search_path=public as $$
begin
  if not is_dispatcher() then raise exception 'Dispatchers only.'; end if;
  return query
    select s.id, s.official_name, c.name, p.name, s.address,
           (select sc.phone from station_contacts sc where sc.station_id = s.id
             order by sc.is_primary desc, sc.label limit 1),
           st_y(s.location::geometry), st_x(s.location::geometry),
           s.is_active, s.is_verified,
           coalesce(sa.status, 'unavailable'), coalesce(sa.trucks_available, 0),
           coalesce(sa.personnel_available, 0), sa.updated_at,
           (select count(*) from station_personnel sp where sp.station_id = s.id and sp.is_on_duty),
           (select count(*) from incident_assignments ia where ia.station_id = s.id
              and ia.status in ('pending', 'accepted', 'en_route', 'on_scene'))
    from fire_stations s
    join provinces p on p.id = s.province_id
    join cities_municipalities c on c.id = s.city_municipality_id
    left join station_availability sa on sa.station_id = s.id
    order by s.official_name;
end $$;
revoke all on function admin_stations() from public, anon;
grant execute on function admin_stations() to authenticated;

-- Everything the dashboard needs in one round-trip.
create or replace function admin_dashboard() returns jsonb language plpgsql stable security definer set search_path=public as $$
declare out jsonb;
begin
  if not is_dispatcher() then raise exception 'Dispatchers only.'; end if;

  select jsonb_build_object(
    'incidents_total', (select count(*) from fire_incidents),
    'incidents_active', (select count(*) from fire_incidents where status in ('received','verified','station_assigned','dispatched','on_scene')),
    'pending_verification', (select count(*) from fire_incidents where status = 'received'),
    'reported_today', (select count(*) from fire_incidents where created_at >= current_date),
    'resolved_today', (select count(*) from fire_incidents where resolved_at >= current_date),
    'stations_total', (select count(*) from fire_stations where is_active),
    'stations_available', (select count(*) from station_availability where status in ('available','limited')),
    'trucks_available', (select coalesce(sum(trucks_available),0) from station_availability),
    'crew_available', (select coalesce(sum(personnel_available),0) from station_availability),
    'active_assignments', (select count(*) from incident_assignments where status in ('pending','accepted','en_route','on_scene')),
    'pending_users', (select count(*) from users where requested_role is not null and not is_verified),
    'by_status', coalesce(
      (select jsonb_object_agg(status, n) from (select status::text, count(*) n from fire_incidents group by 1) s), '{}'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'reference_no', i.reference_no, 'incident_type', i.incident_type,
        'address', i.address, 'city', c.name, 'status', i.status, 'created_at', i.created_at,
        'active_station', asta.official_name)
        order by i.created_at desc)
      from (select * from fire_incidents order by created_at desc limit 6) i
      left join cities_municipalities c on c.id = i.city_municipality_id
      left join lateral (
        select a.station_id from incident_assignments a
        where a.incident_id = i.id and a.status in ('pending','accepted','en_route','on_scene')
        order by a.assigned_at desc limit 1
      ) aa on true
      left join fire_stations asta on asta.id = aa.station_id
    ), '[]'::jsonb),
    'avg_response_minutes', (
      select round(avg(extract(epoch from (a.dispatched_at - a.assigned_at)) / 60)::numeric, 1)
      from incident_assignments a
      where a.dispatched_at is not null and a.assigned_at >= now() - interval '30 days')
  ) into out;

  return out;
end $$;
revoke all on function admin_dashboard() from public, anon;
grant execute on function admin_dashboard() to authenticated;

-- Aggregates for the reports page.
create or replace function admin_report(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path=public as $$
begin
  if not is_dispatcher() then raise exception 'Dispatchers only.'; end if;

  return (
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'total', count(*),
      'resolved', count(*) filter (where status = 'resolved'),
      'false_alarm', count(*) filter (where status = 'false_alarm'),
      'cancelled', count(*) filter (where status = 'cancelled'),
      'active', count(*) filter (where status in ('received','verified','station_assigned','dispatched','on_scene')),
      'by_status', coalesce((select jsonb_object_agg(status, n)
        from (select status::text, count(*) n from fire_incidents
               where created_at >= p_from and created_at < p_to group by 1) s), '{}'::jsonb),
      'by_type', coalesce((select jsonb_agg(jsonb_build_object('label', incident_type, 'count', n) order by n desc)
        from (select incident_type, count(*) n from fire_incidents
               where created_at >= p_from and created_at < p_to
               group by 1 order by n desc limit 8) s), '[]'::jsonb),
      'by_city', coalesce((select jsonb_agg(jsonb_build_object('label', city, 'count', n) order by n desc)
        from (select coalesce(c.name, 'Unknown') city, count(*) n
                from fire_incidents i left join cities_municipalities c on c.id = i.city_municipality_id
               where i.created_at >= p_from and i.created_at < p_to
               group by 1 order by n desc limit 10) s), '[]'::jsonb),
      'by_station', coalesce((select jsonb_agg(jsonb_build_object('label', station, 'count', n) order by n desc)
        from (select coalesce(st.official_name, 'Unassigned') station, count(*) n
                from fire_incidents i left join fire_stations st on st.id = i.assigned_station_id
               where i.created_at >= p_from and i.created_at < p_to
               group by 1 order by n desc limit 10) s), '[]'::jsonb),
      'daily', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'count', n) order by d)
        from (select date_trunc('day', created_at)::date d, count(*) n from fire_incidents
               where created_at >= p_from and created_at < p_to group by 1) s), '[]'::jsonb),
      'avg_response_minutes', (
        select round(avg(extract(epoch from (a.dispatched_at - a.assigned_at)) / 60)::numeric, 1)
        from incident_assignments a join fire_incidents i on i.id = a.incident_id
        where a.dispatched_at is not null and i.created_at >= p_from and i.created_at < p_to)
    )
    from fire_incidents
    where created_at >= p_from and created_at < p_to
  );
end $$;
revoke all on function admin_report(timestamptz, timestamptz) from public, anon;
grant execute on function admin_report(timestamptz, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- LOCATIONS (admin only writes; everyone staff can read the geographic tables)
-- ---------------------------------------------------------------------------
create or replace function admin_add_city(
  p_province int, p_name text, p_psgc text default null, p_is_city boolean default false
) returns cities_municipalities language plpgsql security definer set search_path=public as $$
declare c cities_municipalities;
begin
  if not is_admin() then raise exception 'admin only'; end if;
  if length(trim(p_name)) < 2 then raise exception 'Enter a city or municipality name.'; end if;
  insert into cities_municipalities(province_id, name, psgc_code, is_city)
  values (p_province, trim(p_name), nullif(trim(p_psgc), ''), p_is_city)
  returning * into c;
  return c;
end $$;
revoke all on function admin_add_city(int, text, text, boolean) from public, anon;
grant execute on function admin_add_city(int, text, text, boolean) to authenticated;

create or replace function admin_add_barangay(
  p_city int, p_name text, p_psgc text default null
) returns barangays language plpgsql security definer set search_path=public as $$
declare b barangays;
begin
  if not is_admin() then raise exception 'admin only'; end if;
  if length(trim(p_name)) < 2 then raise exception 'Enter a barangay name.'; end if;
  insert into barangays(city_municipality_id, name, psgc_code)
  values (p_city, trim(p_name), nullif(trim(p_psgc), ''))
  returning * into b;
  return b;
end $$;
revoke all on function admin_add_barangay(int, text, text) from public, anon;
grant execute on function admin_add_barangay(int, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Indexes used by the dispatch board and feed.
-- ---------------------------------------------------------------------------
create index if not exists idx_assignments_incident on incident_assignments(incident_id, status);
create index if not exists idx_incidents_created on fire_incidents(created_at desc);


-- ===== 0010_notifications.sql =====
-- Phase 10: notifications.
-- Reporter status alerts, declined-assignment alerts to the dispatcher, push
-- payloads on every notification, token registration helpers, and pg_net
-- delivery to the send-push Edge Function (Expo Push). The webhook secret
-- lives in push_secrets (no RLS policies: only postgres/service-role via the
-- definer trigger can read it; it is never exposed through the API).

alter table notifications add column if not exists kind text not null default 'generic';
alter table notifications add column if not exists data jsonb not null default '{}'::jsonb;
create index if not exists idx_notifications_user_created on notifications(user_id, created_at desc);
create index if not exists idx_push_tokens_user on push_tokens(user_id);

-- ---------------------------------------------------------------------------
-- Notification producers (replace the Phase 6/7 versions to carry kind + data)
-- ---------------------------------------------------------------------------
create or replace function notify_dispatchers() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into notifications(user_id, incident_id, kind, title, body, data)
  select u.id, new.id, 'new_report', 'New fire report ' || new.reference_no,
         new.incident_type || ' · ' || new.address,
         jsonb_build_object('incident_id', new.id, 'reference_no', new.reference_no)
  from users u where u.role_id in (3, 4) and u.is_verified and u.is_active;
  return new;
end $$;

create or replace function notify_station_assignment() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into notifications(user_id, incident_id, kind, title, body, data)
  select p.user_id, new.incident_id, 'assignment', 'New assignment',
         i.reference_no || ' · ' || i.incident_type || ' · ' || i.address,
         jsonb_build_object('incident_id', new.incident_id, 'assignment_id', new.id,
                            'reference_no', i.reference_no, 'station_id', new.station_id)
  from station_personnel p join fire_incidents i on i.id = new.incident_id
  where p.station_id = new.station_id;
  return new;
end $$;

-- Reporter hears about every status change (verified / assigned / dispatched /
-- on scene / resolved / false alarm / cancelled) the moment it happens.
create or replace function notify_reporter_status() returns trigger language plpgsql security definer set search_path=public as $$
declare label text;
begin
  if new.reporter_id is null or new.status = old.status then return new; end if;
  label := case new.status
    when 'verified' then 'Report verified'
    when 'station_assigned' then 'Fire station assigned'
    when 'dispatched' then 'Firefighters dispatched'
    when 'on_scene' then 'Responders on scene'
    when 'resolved' then 'Incident resolved'
    when 'false_alarm' then 'Report closed — false alarm'
    when 'cancelled' then 'Report cancelled'
    else 'Report update' end;
  insert into notifications(user_id, incident_id, kind, title, body, data)
  values (new.reporter_id, new.id, 'status', label || ' · ' || new.reference_no,
          new.incident_type || ' · ' || new.address,
          jsonb_build_object('incident_id', new.id, 'reference_no', new.reference_no,
                             'status', new.status::text));
  return new;
end $$;
drop trigger if exists trg_notify_reporter on fire_incidents;
create trigger trg_notify_reporter after update of status on fire_incidents
  for each row execute function notify_reporter_status();

-- Dispatcher who made the assignment learns the crew declined it.
create or replace function notify_assignment_declined() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.status <> 'declined' or old.status = 'declined' then return new; end if;
  insert into notifications(user_id, incident_id, kind, title, body, data)
  select new.assigned_by, new.incident_id, 'declined', 'Assignment declined',
         i.reference_no || ' · ' || s.official_name || ' declined the response',
         jsonb_build_object('incident_id', new.incident_id, 'assignment_id', new.id,
                            'reference_no', i.reference_no, 'station_id', new.station_id)
  from fire_incidents i join fire_stations s on s.id = new.station_id
  where i.id = new.incident_id and new.assigned_by <> coalesce(auth.uid(), new.assigned_by);
  return new;
end $$;
drop trigger if exists trg_notify_declined on incident_assignments;
create trigger trg_notify_declined after update of status on incident_assignments
  for each row execute function notify_assignment_declined();

-- ---------------------------------------------------------------------------
-- Push token registration (called by the mobile app after login)
-- ---------------------------------------------------------------------------
create or replace function register_push_token(p_token text) returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if p_token !~ '^ExponentPushToken\[.+\]$' then raise exception 'Invalid push token.'; end if;
  insert into push_tokens(user_id, token, created_at) values (auth.uid(), p_token, now())
  on conflict (token) do update set user_id = excluded.user_id, created_at = now();
end $$;
revoke all on function register_push_token(text) from public, anon;
grant execute on function register_push_token(text) to authenticated;

create or replace function unregister_push_token(p_token text) returns void language plpgsql security definer set search_path=public as $$
begin
  delete from push_tokens where token = p_token and user_id = auth.uid();
end $$;
revoke all on function unregister_push_token(text) from public, anon;
grant execute on function unregister_push_token(text) to authenticated;

-- ---------------------------------------------------------------------------
-- pg_net delivery to the send-push Edge Function
-- ---------------------------------------------------------------------------
create extension if not exists pg_net;

create table if not exists push_secrets (
  id smallint primary key check (id = 1),
  secret text not null,
  updated_at timestamptz not null default now()
);
alter table push_secrets enable row level security;
-- No policies on purpose: anon/authenticated get nothing; the definer trigger
-- below (running as postgres) is the only reader.

create or replace function queue_push_notification() returns trigger language plpgsql security definer set search_path=public as $$
declare sec text; base text := 'https://fchfxqvsxhneqolbdqzz.supabase.co/functions/v1/send-push';
begin
  select secret into sec from push_secrets where id = 1;
  if coalesce(sec, '') = '' then return new; end if;
  perform net.http_post(
    url := base,
    body := jsonb_build_object('notification_id', new.id, 'user_id', new.user_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', sec),
    timeout_milliseconds := 15000
  );
  return new;
end $$;
drop trigger if exists trg_queue_push on notifications;
create trigger trg_queue_push after insert on notifications
  for each row execute function queue_push_notification();


-- ===== 0011_station_accounts_aor.sql =====

-- Phase 12: individual station accounts + Area of Responsibility (AOR).
-- station_coverage defines which cities/municipalities a station may be
-- dispatched to (seeded from each station's own city; add rows for mutual
-- aid). One firefighter account belongs to exactly one station.

create table if not exists station_coverage (
  station_id uuid not null references fire_stations(id) on delete cascade,
  city_municipality_id int not null references cities_municipalities(id) on delete cascade,
  primary key (station_id, city_municipality_id)
);
alter table station_coverage enable row level security;
drop policy if exists scov_staff on station_coverage;
create policy scov_staff on station_coverage for select using (is_staff());
drop policy if exists scov_admin on station_coverage;
create policy scov_admin on station_coverage for all using (is_admin()) with check (is_admin());

insert into station_coverage(station_id, city_municipality_id)
select id, city_municipality_id from fire_stations
on conflict do nothing;

-- One account = one station (crew sees only its own station via my_station_id()).
create unique index if not exists idx_one_station_per_user on station_personnel(user_id);

-- Dispatch guard: the station must cover the incident's city/municipality.
create or replace function dispatch_incident(p_incident uuid, p_station uuid, p_note text default null)
returns incident_assignments language plpgsql security definer set search_path=public as $$
declare i fire_incidents; st fire_stations; a incident_assignments; hist_from bigint;
begin
  if not is_dispatcher() then raise exception 'Only verified dispatchers can dispatch incidents.'; end if;

  select * into i from fire_incidents where id = p_incident for update;
  if not found then raise exception 'Incident not found.'; end if;
  if i.status in ('resolved', 'false_alarm', 'cancelled') then
    raise exception 'This incident is already closed.';
  end if;

  select * into st from fire_stations where id = p_station;
  if not found then raise exception 'Station not found.'; end if;
  if not st.is_active then raise exception 'That station is marked inactive.'; end if;
  if not st.is_verified then raise exception 'Verify the station details before dispatching to it.'; end if;

  if i.city_municipality_id is not null and not exists (
    select 1 from station_coverage
    where station_id = p_station and city_municipality_id = i.city_municipality_id
  ) then
    raise exception 'Outside this station''s area of responsibility (station: %; incident city: %).',
      st.official_name, coalesce((select name from cities_municipalities where id = i.city_municipality_id), i.city_municipality_id::text);
  end if;

  if exists (
    select 1 from incident_assignments
    where incident_id = i.id and station_id = p_station
      and status in ('pending', 'accepted', 'en_route', 'on_scene')
  ) then
    raise exception 'That station already has an active assignment for this incident.';
  end if;

  insert into incident_assignments(incident_id, station_id, assigned_by, status)
  values (i.id, p_station, auth.uid(), 'pending')
  returning * into a;

  select coalesce(max(id), 0) into hist_from from incident_status_history where incident_id = i.id;
  update fire_incidents
     set status = 'station_assigned', assigned_station_id = p_station
   where id = i.id;

  update incident_status_history
     set note = coalesce(p_note, 'Dispatched ' || st.official_name)
   where incident_id = i.id and id > hist_from;

  return a;
end $$;
revoke all on function dispatch_incident(uuid, uuid, text) from public, anon;
grant execute on function dispatch_incident(uuid, uuid, text) to authenticated;

-- Read models: expose the station each firefighter belongs to, the station's
-- city id (for AOR-aware dispatch UIs/tests) and its crew account count.
drop function if exists admin_users();
create function admin_users() returns table (
  id uuid, email text, full_name text, phone text, role_id smallint, role text,
  is_verified boolean, is_active boolean, requested_role text, created_at timestamptz,
  station_name text
) language plpgsql stable security definer set search_path=public, auth as $$
begin
  if not is_admin() then raise exception 'admin only'; end if;
  return query
    select u.id, au.email::text, u.full_name, u.phone, u.role_id, r.name,
           u.is_verified, u.is_active, u.requested_role, u.created_at,
           fs.official_name
    from public.users u
    join public.roles r on r.id = u.role_id
    left join auth.users au on au.id = u.id
    left join public.station_personnel sp on sp.user_id = u.id
    left join public.fire_stations fs on fs.id = sp.station_id
    order by (u.requested_role is not null) desc, u.created_at desc;
end $$;
revoke all on function admin_users() from public, anon;
grant execute on function admin_users() to authenticated;

drop function if exists admin_stations();
create function admin_stations() returns table (
  id uuid, official_name text, city text, province text, address text, phone text,
  lat double precision, lng double precision, is_active boolean, is_verified boolean,
  status availability_status, trucks_available int, personnel_available int,
  availability_updated_at timestamptz, crew_on_duty bigint, active_assignments bigint,
  city_id int, crew_accounts bigint
) language plpgsql stable security definer set search_path=public as $$
begin
  if not is_dispatcher() then raise exception 'Dispatchers only.'; end if;
  return query
    select s.id, s.official_name, c.name, p.name, s.address,
           (select sc.phone from station_contacts sc where sc.station_id = s.id
             order by sc.is_primary desc, sc.label limit 1),
           st_y(s.location::geometry), st_x(s.location::geometry),
           s.is_active, s.is_verified,
           coalesce(sa.status, 'unavailable'), coalesce(sa.trucks_available, 0),
           coalesce(sa.personnel_available, 0), sa.updated_at,
           (select count(*) from station_personnel sp where sp.station_id = s.id and sp.is_on_duty),
           (select count(*) from incident_assignments ia where ia.station_id = s.id
              and ia.status in ('pending', 'accepted', 'en_route', 'on_scene')),
           s.city_municipality_id,
           (select count(*) from station_personnel sp where sp.station_id = s.id)
    from fire_stations s
    join provinces p on p.id = s.province_id
    join cities_municipalities c on c.id = s.city_municipality_id
    left join station_availability sa on sa.station_id = s.id
    order by s.official_name;
end $$;
revoke all on function admin_stations() from public, anon;
grant execute on function admin_stations() to authenticated;
