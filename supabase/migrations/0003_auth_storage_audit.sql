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
