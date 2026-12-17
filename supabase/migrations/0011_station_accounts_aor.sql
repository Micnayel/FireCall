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
