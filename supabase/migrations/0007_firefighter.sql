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
