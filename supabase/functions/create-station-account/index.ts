// Creates an individual login for one fire station's crew (admin only).
// Uses the service-role key server-side to create the auth user, then links
// it as a verified firefighter belonging to exactly that station
// (station_personnel, on duty). The password is generated when not supplied
// and returned once so the admin can hand it to the station.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function genPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => chars[b % chars.length]).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Not signed in' }, 401);

  const body = await req.json().catch(() => ({}));
  const stationId = String(body.station_id ?? '');
  if (!stationId) return json({ error: 'station_id is required.' }, 400);

  // Caller-scoped client: only a verified admin may create station accounts.
  const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return json({ error: 'Not signed in' }, 401);
  const { data: prof } = await caller.from('users').select('role_id,is_verified,is_active').eq('id', user.id).maybeSingle();
  if (!prof || prof.role_id !== 4 || !prof.is_verified || !prof.is_active) {
    return json({ error: 'Only verified administrators can create station accounts.' }, 403);
  }

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: station } = await sb.from('fire_stations').select('id,official_name,is_active').eq('id', stationId).maybeSingle();
  if (!station) return json({ error: 'Station not found.' }, 404);
  if (!station.is_active) return json({ error: 'That station is marked inactive.' });

  const slug = station.official_name.toLowerCase().replace(/city|fire|station/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'station';
  const email = String(body.email ?? '').trim().toLowerCase() || `${slug}@station.firecall.local`;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'A valid email is required.' });
  const password = String(body.password ?? '').trim() || genPassword();
  if (password.length < 8) return json({ error: 'Password must be at least 8 characters.' });

  const { data: created, error } = await sb.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `${station.official_name} Crew` },
  });
  if (error || !created?.user) return json({ error: `Could not create the account: ${error?.message ?? 'unknown error'}` });

  const uid = created.user.id;
  // handle_new_user() already inserted a citizen row; promote + verify it.
  const { error: upErr } = await sb.from('users').upsert({
    id: uid, role_id: 2, full_name: `${station.official_name} Crew`, is_verified: true, is_active: true,
  }, { onConflict: 'id' });
  if (upErr) return json({ error: `Account created but profile setup failed: ${upErr.message}` });

  const { error: linkErr } = await sb.from('station_personnel').upsert(
    { station_id: station.id, user_id: uid, is_on_duty: true, rank: null },
    { onConflict: 'station_id,user_id' },
  );
  if (linkErr) return json({ error: `Account created but station link failed: ${linkErr.message}` });

  return json({ user_id: uid, email, password, station_id: station.id, station_name: station.official_name });
});
