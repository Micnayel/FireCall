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
