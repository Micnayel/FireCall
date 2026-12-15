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
