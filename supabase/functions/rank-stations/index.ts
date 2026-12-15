// Ranks stations by AVAILABILITY first, then road travel time (Google Routes API, traffic-aware).
// The Google key lives only here (secret GOOGLE_ROUTES_API_KEY). Requires a signed-in (incl. guest) user.
import { createClient } from 'jsr:@supabase/supabase-js@2';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Not signed in' }, 401);
  const { lat, lng } = await req.json().catch(() => ({}));
  if (typeof lat !== 'number' || typeof lng !== 'number' || lat < 4 || lat > 10.5 || lng < 121 || lng > 127)
    return json({ error: 'Location is outside the supported Region XII area.' }, 400);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: cands, error } = await sb.rpc('candidate_stations', { lat, lng, max_results: 10 });
  if (error) return json({ error: 'Could not load stations.' }, 500);
  if (!cands?.length) return json({ stations: [], road_based: false, recommended_id: null, note: 'No stations with a known location yet.' });

  // Road distance + traffic-aware time. Falls back to straight-line if the key/API is unavailable.
  const road = new Map<number, { secs: number; meters: number }>();
  const key = Deno.env.get('GOOGLE_ROUTES_API_KEY');
  if (key) {
    try {
      const r = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,distanceMeters,condition' },
        body: JSON.stringify({
          origins: [{ waypoint: { location: { latLng: { latitude: lat, longitude: lng } } } }],
          destinations: cands.map((c: any) => ({ waypoint: { location: { latLng: { latitude: c.lat, longitude: c.lng } } } })),
          travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE',
        }),
      });
      if (r.ok) for (const e of await r.json())
        if (e.condition === 'ROUTE_EXISTS') road.set(e.destinationIndex, { secs: parseInt(e.duration), meters: e.distanceMeters });
    } catch (_) { /* fall back below */ }
  }
  const roadBased = road.size > 0;

  const rows = cands.map((c: any, i: number) => {
    const rd = road.get(i);
    const eligible = ['available', 'limited'].includes(c.status) && c.trucks_available > 0 && c.personnel_available > 0;
    return {
      id: c.station_id, name: c.official_name, city: c.city, phone: c.phone, lat: c.lat, lng: c.lng, status: c.status, trucks: c.trucks_available, eligible,
      road_km: rd ? +(rd.meters / 1000).toFixed(1) : null, eta_min: rd ? Math.max(1, Math.round(rd.secs / 60)) : null, straight_km: Number(c.straight_km),
    };
  });
  rows.sort((a: any, b: any) => Number(b.eligible) - Number(a.eligible) || (a.eta_min ?? 1e9) - (b.eta_min ?? 1e9) || a.straight_km - b.straight_km);
  const rec = rows.find((r: any) => r.eligible);
  return json({
    stations: rows, road_based: roadBased, recommended_id: rec?.id ?? null,
    note: rec ? null : 'No station is currently marked available. Call the emergency line or the closest station directly.',
  });
});
