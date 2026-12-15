// Ranks stations by AVAILABILITY first, then road travel time (Google Routes API, traffic-aware).
// The Google key lives only here (secret GOOGLE_ROUTES_API_KEY). Requires a signed-in (incl. guest) user.
// Uses the distance matrix when the key allows it, and falls back to per-station computeRoutes calls
// because some keys are restricted to Compute Routes only (matrix then answers 403 ACCESS_DENIED).
import { createClient } from 'jsr:@supabase/supabase-js@2';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type LatLng = { lat: number; lng: number };
type Road = { secs: number; meters: number };

async function matrix(origin: LatLng, dests: LatLng[], key: string): Promise<Map<number, Road>> {
  const out = new Map<number, Road>();
  const r = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,distanceMeters,condition' },
    body: JSON.stringify({
      origins: [{ waypoint: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } } }],
      destinations: dests.map((d) => ({ waypoint: { location: { latLng: { latitude: d.lat, longitude: d.lng } } } })),
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
    }),
  });
  if (!r.ok) {
    console.warn('matrix unavailable', r.status, (await r.text().catch(() => '')).slice(0, 200));
    return out;
  }
  for (const e of await r.json())
    if (e.condition === 'ROUTE_EXISTS') out.set(e.destinationIndex, { secs: parseInt(e.duration), meters: e.distanceMeters });
  return out;
}

async function oneRoute(origin: LatLng, dest: LatLng, key: string): Promise<Road | null> {
  try {
    const r = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters' },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
        destination: { location: { latLng: { latitude: dest.lat, longitude: dest.lng } } },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
      }),
    });
    if (!r.ok) return null;
    const rt = (await r.json()).routes?.[0];
    return rt ? { secs: parseInt(rt.duration ?? '0'), meters: rt.distanceMeters ?? 0 } : null;
  } catch {
    return null;
  }
}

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
  const road = new Map<number, Road>();
  const key = Deno.env.get('GOOGLE_ROUTES_API_KEY');
  const origin = { lat, lng };
  if (key) {
    const located = cands.map((c: any, i: number) => ({ i, lat: c.lat, lng: c.lng })).filter((c: any) => c.lat != null && c.lng != null);
    try {
      const m = await matrix(origin, located.map((c: any) => ({ lat: c.lat, lng: c.lng })), key);
      for (const [idx, r] of m) road.set(located[idx].i, r);
    } catch (_) { /* try per-route below */ }

    if (road.size === 0) {
      // Per-station fallback, capped so a wide search cannot fan out into dozens of billed calls.
      const targets = located.filter((c: any) => !road.has(c.i)).slice(0, 6);
      const results = await Promise.all(targets.map((c: any) => oneRoute(origin, { lat: c.lat, lng: c.lng }, key)));
      results.forEach((r, n) => { if (r) road.set(targets[n].i, r); });
    }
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
