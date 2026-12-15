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
