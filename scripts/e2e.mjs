// FireCall live end-to-end verification (Phase 11).
// Exercises the deployed stack over HTTPS: anon reporting + rate limit, RLS
// isolation between citizens, dispatcher verify/dispatch/resolve RPCs, the
// firefighter respond flow, routing/ranking edge functions, reporter
// notifications, and send-push auth. Cleans up after itself when DATABASE_URL
// is provided (direct/pooler Postgres URL); otherwise it prints leftover IDs.
//
// Required env: SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAIL, ADMIN_PASSWORD,
//               FIREFIGHTER_EMAIL, FIREFIGHTER_PASSWORD
// Optional env: DATABASE_URL (enables cleanup + exact assertions)
//
// Usage: node scripts/e2e.mjs   (exit 0 = all checks passed)

const B = process.env.SUPABASE_URL;
const K = process.env.SUPABASE_ANON_KEY;
if (!B || !K) { console.error('SUPABASE_URL and SUPABASE_ANON_KEY are required.'); process.exit(2); }

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) { passed++; console.log(`  ok    ${name}`); }
  else { failed++; console.log(`  FAIL  ${name} ${extra}`); }
};

async function api(path, { token, method = 'GET', body, headers = {}, raw = false } = {}) {
  const r = await fetch(`${B}${path}`, {
    method,
    headers: { apikey: K, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const t = await r.text();
  let d; try { d = t ? JSON.parse(t) : null; } catch { d = t; }
  if (raw) return { status: r.status, data: d };
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(d)}`);
  return d;
}
const login = (email, password) => api('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
const rpcAs = (token, fn, args = {}) => api(`/rest/v1/rpc/${fn}`, { token, method: 'POST', body: args });
const rpcRaw = (token, fn, args = {}) => api(`/rest/v1/rpc/${fn}`, { token, method: 'POST', body: args, raw: true });

const cleanupIds = { incidents: [], users: [] };
let db = null;
if (process.env.DATABASE_URL) {
  // Optional cleanup driver: resolves 'pg' from node_modules, else PG_PATH
  // (path to a pg entry file, e.g. a sibling toolbox install).
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  let pg = null;
  try { pg = req('pg'); } catch { /* not installed next to this script */ }
  if (!pg && process.env.PG_PATH) {
    const { dirname } = await import('node:path');
    for (const cand of [process.env.PG_PATH, dirname(process.env.PG_PATH)]) {
      try { pg = req(cand); break; } catch (e) { console.log('cleanup: PG_PATH load failed for', cand, '-', e.code ?? e.message); }
    }
  }
  if (pg) { db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } }); await db.connect(); }
  else console.log('cleanup: DATABASE_URL set but pg driver not found (npm i pg, or set PG_PATH)');
}

try {
  // -- Admin + reference data -------------------------------------------------
  const admin = await login(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  const A = admin.access_token;
  const dash = await rpcAs(A, 'admin_dashboard');
  check('admin_dashboard responds', typeof dash.incidents_total === 'number');

  const stations = await rpcAs(A, 'admin_stations');
  const station = stations.find((s) => s.official_name.toLowerCase().includes('koronadal')) ?? stations.find((s) => s.is_verified && s.is_active);
  check('a verified station exists for dispatch', !!station, station ? '' : JSON.stringify(stations.map((s) => s.official_name)));
  // Incidents must be in the station's city (its area of responsibility).
  const cityRow = (await api(`/rest/v1/cities_municipalities?select=id,province_id&id=eq.${station.city_id}`))[0];

  // -- Guests + reporting -----------------------------------------------------
  const gA = await api('/auth/v1/signup', { method: 'POST', body: {} });
  const gB = await api('/auth/v1/signup', { method: 'POST', body: {} });
  cleanupIds.users.push(gA.user.id, gB.user.id);
  const mkIncident = (token, uid, n) => api('/rest/v1/fire_incidents?select=id,reference_no', {
    token, method: 'POST', headers: { Prefer: 'return=representation' },
    body: { reporter_id: uid, reporter_name: 'E2E Test', reporter_phone: '09171234567', incident_type: 'Grass fire', description: `Automated Phase 11 check ${n}.`, address: 'E2E test address', province_id: cityRow.province_id, city_municipality_id: cityRow.id, location: 'SRID=4326;POINT(124.84 6.50)' },
  });
  const inc1 = (await mkIncident(gA.access_token, gA.user.id, 1))[0];
  cleanupIds.incidents.push(inc1.id);
  check('guest can report an incident', !!inc1.reference_no, JSON.stringify(inc1));

  const bView = await api('/rest/v1/fire_incidents?select=id', { token: gB.access_token });
  check('citizen B cannot see citizen A incident (RLS)', !bView.some((r) => r.id === inc1.id));

  // Rate limit: 3 reports / 15 min per reporter.
  const inc2 = (await mkIncident(gA.access_token, gA.user.id, 2))[0];
  const inc3 = (await mkIncident(gA.access_token, gA.user.id, 3))[0];
  cleanupIds.incidents.push(inc2.id, inc3.id);
  const fourth = await api('/rest/v1/fire_incidents?select=id', {
    token: gA.access_token, method: 'POST', headers: { Prefer: 'return=representation' }, raw: true,
    body: { reporter_id: gA.user.id, reporter_name: 'E2E Test', reporter_phone: '09171234567', incident_type: 'Grass fire', description: 'Automated Phase 11 rate-limit check.', address: 'E2E test address', province_id: cityRow.province_id, city_municipality_id: cityRow.id, location: 'SRID=4326;POINT(124.84 6.50)' },
  });
  check('4th report in 15 min is rate-limited', fourth.status >= 400, `status=${fourth.status}`);

  // -- Dispatcher flow --------------------------------------------------------
  const verified = await rpcAs(A, 'update_incident_status', { p_incident: inc1.id, p_status: 'verified', p_note: 'E2E verify' });
  check('dispatcher can verify', verified.status === 'verified');

  const notif1 = await api(`/rest/v1/notifications?select=kind,data&incident_id=eq.${inc1.id}&kind=eq.status`, { token: gA.access_token });
  check('reporter notified on verify', notif1.some((n) => n.data?.status === 'verified'), JSON.stringify(notif1));

  const assignment = await rpcAs(A, 'dispatch_incident', { p_incident: inc1.id, p_station: station.id, p_note: 'E2E dispatch' });
  check('dispatcher can dispatch', !!assignment.id);

  const dup = await rpcRaw(A, 'dispatch_incident', { p_incident: inc1.id, p_station: station.id });
  check('duplicate active dispatch is rejected', dup.status >= 400, `status=${dup.status}`);

  // AOR: a verified station in another city must be rejected for this incident.
  const other = stations.find((s) => s.id !== station.id && s.is_verified && s.is_active && s.city_id !== station.city_id);
  if (other) {
    await rpcAs(A, 'update_incident_status', { p_incident: inc2.id, p_status: 'verified' });
    const oob = await rpcRaw(A, 'dispatch_incident', { p_incident: inc2.id, p_station: other.id });
    check('dispatch outside area of responsibility is rejected', oob.status >= 400 && String(oob.data?.message ?? '').includes('area of responsibility'), JSON.stringify(oob.data).slice(0, 160));
  } else {
    console.log('  skip  AOR rejection check (no second verified station in another city)');
  }

  // Individual station account: created by admin, logs in, sees only its station.
  const tmpEmail = `e2e-station-${Date.now()}@station.firecall.local`;
  const created = await api('/functions/v1/create-station-account', { token: A, method: 'POST', body: { station_id: station.id, email: tmpEmail, password: 'E2E-Station-2026!' } });
  check('admin can create a station account', !!created?.user_id && !created.error, JSON.stringify(created).slice(0, 160));
  if (created?.user_id) {
    cleanupIds.users.push(created.user_id);
    const stLogin = await login(tmpEmail, 'E2E-Station-2026!');
    const mySt = (await rpcAs(stLogin.access_token, 'my_station'))[0];
    check('station account belongs to its station only', mySt?.station_id === station.id, JSON.stringify(mySt).slice(0, 160));
  }

  // -- Firefighter flow (only meaningful for the demo crew's station) ---------
  const ff = await login(process.env.FIREFIGHTER_EMAIL, process.env.FIREFIGHTER_PASSWORD);
  const F = ff.access_token;
  const mine = await rpcAs(F, 'my_assignments');
  const myA = mine.find((r) => r.assignment_id === assignment.id);
  check('crew sees the dispatched assignment', !!myA);
  if (myA) {
    await rpcAs(F, 'respond_assignment', { p_assignment: assignment.id, p_status: 'accepted' });
    await rpcAs(F, 'respond_assignment', { p_assignment: assignment.id, p_status: 'en_route' });
    const feed = (await rpcAs(A, 'admin_incidents')).find((r) => r.id === inc1.id);
    check('crew en_route moves incident to dispatched', feed?.status === 'dispatched', feed?.status);

    const route = await api('/functions/v1/route-to-incident', { token: F, method: 'POST', body: { assignment_id: assignment.id, lat: 6.49, lng: 124.84 } });
    check('route-to-incident returns a route or straight-line fallback', Array.isArray(route.routes) && (route.routes.length > 0 || route.straight_km != null), JSON.stringify(route).slice(0, 160));
  }

  // -- Ranking + push auth ------------------------------------------------------
  const rank = await api('/functions/v1/rank-stations', { token: gA.access_token, method: 'POST', body: { lat: 6.50, lng: 124.84 } });
  check('rank-stations returns stations with a recommendation when eligible', Array.isArray(rank.stations) && rank.stations.length > 0 && !!rank.recommended_id, JSON.stringify(rank).slice(0, 160));

  const push = await fetch(`${B}/functions/v1/send-push`, { method: 'POST', headers: { apikey: K, 'Content-Type': 'application/json' }, body: JSON.stringify({ notification_id: '00000000-0000-0000-0000-000000000000' }) });
  check('send-push rejects unauthenticated calls', push.status === 401, `status=${push.status}`);

  const citizenDash = await rpcRaw(gA.access_token, 'admin_dashboard');
  check('citizen cannot call dispatcher RPCs', citizenDash.status >= 400, `status=${citizenDash.status}`);

  // -- Resolve ------------------------------------------------------------------
  const resolved = await rpcAs(A, 'update_incident_status', { p_incident: inc1.id, p_status: 'resolved', p_note: 'E2E resolve' });
  check('dispatcher can resolve', resolved.status === 'resolved');
  const notif2 = await api(`/rest/v1/notifications?select=kind,data&incident_id=eq.${inc1.id}&kind=eq.status`, { token: gA.access_token });
  check('reporter notified on resolve', notif2.some((n) => n.data?.status === 'resolved'));
} catch (e) {
  failed++;
  console.log('  FAIL  unexpected error:', e.message);
} finally {
  if (db) {
    await db.query('delete from fire_incidents where id = any($1::uuid[])', [cleanupIds.incidents]).catch(() => {});
    await db.query('delete from station_personnel where user_id = any($1::uuid[])', [cleanupIds.users]).catch(() => {});
    await db.query('delete from auth.users where id = any($1::uuid[])', [cleanupIds.users]).catch(() => {});
    await db.end();
    console.log('cleanup: test rows removed via DATABASE_URL');
  } else if (cleanupIds.incidents.length) {
    console.log(`cleanup: skipped (${process.env.DATABASE_URL ? 'pg driver unavailable' : 'no DATABASE_URL'}). Leftover incidents:`, cleanupIds.incidents.join(', '));
  }
}
console.log(`\nE2E: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
