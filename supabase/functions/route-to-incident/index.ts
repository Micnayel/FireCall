// Turn-by-turn routing for a responder: station/responder position → incident location.
// Google Routes API key stays server-side (secret GOOGLE_ROUTES_API_KEY). Falls back to
// straight-line distance when the key is missing or the API fails, so the app never breaks.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const inRegion = (lat: number, lng: number) => lat >= 4 && lat <= 10.5 && lng >= 121 && lng <= 127;
const straightKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = (d: number) => (d * Math.PI) / 180, R = 6371;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return +(2 * R * Math.asin(Math.sqrt(h))).toFixed(1);
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Not signed in' }, 401);

  const body = await req.json().catch(() => ({}));
  const assignmentId = String(body.assignment_id ?? '');
  if (!assignmentId) return json({ error: 'assignment_id is required' }, 400);

  // User-scoped client: RLS decides which assignments this responder may route to.
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: rows, error } = await sb.rpc('my_assignments');
  if (error) return json({ error: 'Could not load the assignment.' }, 500);
  const a = (rows ?? []).find((r: { assignment_id: string }) => r.assignment_id === assignmentId);
  if (!a) return json({ error: 'Assignment not found for this responder.' }, 404);
  if (a.lat == null || a.lng == null) return json({ error: 'This incident has no location.' }, 400);

  const destination = { lat: Number(a.lat), lng: Number(a.lng) };
  let origin: { lat: number; lng: number } | null =
    typeof body.lat === 'number' && typeof body.lng === 'number' && inRegion(body.lat, body.lng)
      ? { lat: body.lat, lng: body.lng }
      : null;

  if (!origin) {
    const { data: st } = await sb.rpc('my_station');
    const s = (st ?? [])[0];
    if (s?.lat != null && s?.lng != null) origin = { lat: Number(s.lat), lng: Number(s.lng) };
  }

  const fallback = {
    road_based: false,
    routes: [] as unknown[],
    destination,
    origin,
    straight_km: origin ? straightKm(origin, destination) : null,
    note: origin ? 'Road routing is unavailable — showing straight-line distance.' : 'Share your location or set the station GPS for distance.',
  };

  const key = Deno.env.get('GOOGLE_ROUTES_API_KEY');
  if (!key || !origin) return json(fallback);

  try {
    const r = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.routeLabels',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
        destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
        computeAlternativeRoutes: true,
        polylineQuality: 'HIGH_QUALITY',
      }),
    });
    if (!r.ok) {
      console.error('routes api', r.status, await r.text().catch(() => ''));
      return json({ ...fallback, note: 'Google Routes API rejected the request — showing straight-line distance.' });
    }
    const data = await r.json();
    const routes = (data.routes ?? []).map((rt: any, i: number) => ({
      index: i,
      eta_min: Math.max(1, Math.round(parseInt(rt.duration ?? '0') / 60)),
      km: +((rt.distanceMeters ?? 0) / 1000).toFixed(1),
      polyline: rt.polyline?.encodedPolyline ?? null,
      label: (rt.routeLabels ?? [])[0] ?? (i === 0 ? 'Primary route' : `Alternative ${i}`),
    }));
    if (!routes.length) return json({ ...fallback, note: 'No drivable route found — showing straight-line distance.' });
    return json({ road_based: true, routes, destination, origin, straight_km: straightKm(origin, destination), note: null });
  } catch (e) {
    console.error('routes error', e);
    return json(fallback);
  }
});
