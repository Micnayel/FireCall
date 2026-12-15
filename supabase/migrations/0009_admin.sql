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
