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
