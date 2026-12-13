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
