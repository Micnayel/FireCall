# FireCall: Phase 1 (Architecture & Database Design)

Mobile fire station locator and emergency response routing for BFP Region XII.

## 1. Architecture

```mermaid
flowchart LR
  C[Citizen app<br/>Expo RN] --> SB
  F[Firefighter app<br/>Expo RN] --> SB
  A[Admin web<br/>Next.js] --> SB
  subgraph SB[Supabase]
    AU[Auth] --- DB[(PostgreSQL + PostGIS + RLS)]
    ST[Storage] --- RT[Realtime]
    EF[Edge Functions]
  end
  EF --> GR[Google Routes API<br/>server-side key]
  EF --> PN[Expo Push]
  C & F --> GM[Maps SDK<br/>restricted key]
```

**Key principle:** the Google Routes API key stays in Edge Functions, never in the app. The map display key is a separate key restricted by app bundle ID / HTTP referrer.

**Edge Functions**
- `rank-stations`: calls `candidate_stations()`, then Routes API (matrix) for road ETA, returning the nearest *available* stations.
- `route-to-incident`: primary and alternative routes with traffic-aware duration.
- `notify-dispatchers`: DB webhook on incident insert, sends Expo push and notification rows.
- `submit-incident`: validation, signed photo upload URL, rate limiting.

## 2. Roles & access

| Role | Access |
|---|---|
| citizen | Directory, own incidents, status tracking |
| firefighter (verified) | Assigned incidents, routing, update response status |
| dispatcher (verified) | All incidents, verify, assign, edit availability |
| admin (verified) | Everything, plus stations, geography, users, audit logs |

Unverified firefighter/dispatcher accounts are treated as citizens by every RLS helper (`is_staff()` checks `is_verified`). Citizens can use Supabase anonymous sign-in so emergencies are not blocked by registration, with the rate limit applied per user ID.

## 3. Folder structure
Created as in your spec (`mobile/`, `admin/`, `supabase/`, `shared/`). Route files are empty placeholders for Phases 2 to 8.

## 4. Database
Full schema: `supabase/migrations/0001_schema.sql` (15 required tables plus `audit_logs`, `push_tokens`, `app_settings`, `responder_locations`).

```mermaid
erDiagram
  roles ||--o{ users : has
  provinces ||--o{ cities_municipalities : contains
  cities_municipalities ||--o{ barangays : contains
  provinces ||--o{ fire_stations : in
  cities_municipalities ||--o{ fire_stations : in
  fire_stations ||--o{ station_contacts : has
  fire_stations ||--|| station_availability : has
  fire_stations ||--o{ station_personnel : staffs
  users ||--o{ station_personnel : is
  users ||--o{ fire_incidents : reports
  fire_incidents ||--o{ incident_assignments : has
  fire_stations ||--o{ incident_assignments : responds
  fire_incidents ||--o{ incident_status_history : logs
  fire_incidents ||--o{ incident_attachments : has
  users ||--o{ notifications : receives
  incident_assignments ||--o| responder_locations : tracks
```

**Added features in the schema**
1. **Nearest available station:** `station_availability` (trucks, personnel, status) plus `candidate_stations()` for availability-first ordering, then road ETA from the Routes API. A dispatcher must still authorize the assignment (`incident_assignments.assigned_by`).
2. **Real-time tracking:** `incident_status_history` is streamed via Realtime to the reporter, using the six statuses: received, verified, station_assigned, dispatched, on_scene, resolved. `responder_locations` is visible to citizens only if `app_settings.share_responder_location` is `true`, an admin toggle that is **off by default**.
3. **Alternative routes:** `route-to-incident` requests `computeAlternativeRoutes` with traffic-aware routing, lets the dispatcher/firefighter flag a route as blocked (closure, construction), and re-requests with avoidance/waypoints. The UI states that times are estimates, not guaranteed fastest.

## 5. Navigation structure
- **Auth:** sign in, register, verification pending
- **Citizen:** Home, Stations (directory, details), Nearest, Report Fire (confirm, track), History
- **Firefighter:** Dashboard, Incidents, Incident details, Routing (map, alternatives, Start Navigation)
- **Admin:** Dashboard, Fire stations, Incidents, Dispatch, Users, Locations, Reports

## 6. API integration plan
| Need | Service | Where |
|---|---|---|
| Directions / ETA / alternatives | Routes API | Edge Function only |
| Map tiles & pins | Maps SDK | Client, restricted key |
| Call | `Linking.openURL('tel:')` | Client |
| Navigate | Google Maps / Waze deep link | Client |
| GPS | Expo Location | Client |
| Push | Expo Notifications | Edge Function |

## 7. UI/UX plan
Red `#D32F2F`, white `#FFFFFF`, dark gray `#2B2B2B`. Large, always-visible Emergency Call button (tel:911 or the BFP hotline once verified). Bottom tabs on mobile, sidebar on admin. Clear banners for location-permission denied and "estimated travel time, actual conditions may vary".

## 8. Data integrity: must be resolved before Phase 4
- **No real stations are included.** `seed.sql` is empty. Station names, addresses, numbers and coordinates must come from official BFP Region XII records. Any placeholder rows need `is_verified = false` and a "SAMPLE" label.
- **Jurisdiction:** confirm with BFP-12 / PSGC whether Cotabato City and any former Region XII LGUs now under BARMM belong in the directory. Also confirm whether BFP-12 station jurisdiction follows LGU boundaries.
- Confirm the official emergency number before it is hard-coded.

## 9. Phases
1 Architecture ✅ → 2 UI/UX → 3 Supabase/auth → 4 Directory → 5 Nearest locator → 6 Reporting → 7 Firefighter app → 8 Routing → 9 Admin ✅ → 10 Notifications ✅ → 11 Testing/deploy ✅ → 12 Station accounts & AOR ✅

## Phase 2 notes
- UI built: citizen tabs, home, directory (search + province filter), nearest-station (real GPS permission flow), report form (validation only), tracking preview.
- Starting list is in `supabase/seed.sql` and `mobile/constants/stationsSample.ts`, all `is_verified = false`, no coordinates/addresses/numbers yet.
- Package versions in `mobile/package.json` are approximate; run `npx expo install --fix` after `npm install`.

## Phase 3: Supabase & Auth
**Setup**
1. Create a Supabase project, enable the **Anonymous sign-ins** provider, and run migrations `0001` → `0003`, then `seed.sql`.
2. Copy `mobile/.env.example` → `mobile/.env` and `admin/.env.example` → `admin/.env.local`.
3. **Bootstrap the first admin** (SQL editor), after registering that account in the admin login/app:
   `update users set role_id = 4, is_verified = true where id = (select id from auth.users where email = 'you@example.com');`
4. Further staff: they register with the "BFP personnel" switch; an admin runs `approve_user(<id>, 'firefighter' | 'dispatcher')` (admin UI comes in Phase 9).

**Security behavior**
- Every signup is a citizen. A staff role can only be *requested*; metadata cannot grant it. Users cannot edit their own role, verification or active flag (RLS).
- Guests use anonymous sign-in, so reports have an owner and the 3-per-15-minute rate limit applies.
- Admin site: middleware allows only verified dispatchers/admins; `/users` is admin-only.
- Audit triggers log changes to users, stations, availability, assignments and incidents.
- `incident-photos` bucket is private, images only, 5 MB, stored under `<user_id>/`.
- Only publishable keys are in the apps. Service-role and Routes API keys belong in Edge Function secrets.
- Station hotlines are per station (`station_contacts`); the home Emergency Call button remains a generic fallback.

## Phase 4: Station directory
- `0004_directory.sql`: `fire_stations_public` view (lat/lng/hotline), admin-only `set_station_location` and `set_station_hotline`.
- Mobile: directory loads from Supabase with province and city filters and search; details screen has the map, CALL STATION, VIEW LOCATION, GET DIRECTIONS.
- Admin: `/fire-stations` edits name, address, hotline, GPS, operational and verified flags.
- Put restricted Google Maps keys in `mobile/app.json` (Android/iOS map keys, restricted by app ID).
- `supabase/migrations/_all_in_one_setup.sql` = migrations 0001-0004 + seed in order, for pasting into the SQL editor once.
- Distances in the directory are straight-line; road distance and ETA come in Phase 5.

### Connected project
Apps use the project's **publishable key** (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` / `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`). Admin helpers live in `admin/utils/supabase/`. Run `supabase/migrations/_all_in_one_setup.sql` once in the SQL editor of the project.

## Phase 5: Nearest available station
- `0005_candidates.sql` + Edge Function `rank-stations`: candidates → Routes API (traffic-aware) → ranked by **availability, then road ETA**. Eligible = active, status available/limited, ≥1 truck and ≥1 personnel. A dispatcher still authorizes assignments.
- Mobile Nearest screen: permission flow, recommended station, ETA, road km, availability, call/details; falls back to straight-line when Routes is unavailable.
- Stations show as unavailable until a dispatcher sets availability (admin UI in Phase 9). Until then you can set it in SQL: `update station_availability set status='available', trucks_available=1, personnel_available=4 where station_id = '...';`
- Deployment steps: see `DEPLOY.md`.

## Phase 6: Fire incident reporting
- `0006_reporting.sql`: server-side validation (Region XII bounds, phone, lengths; status forced to `received`), dispatcher notification trigger, Realtime on incidents/history/notifications.
- Mobile: report form with province/city pickers, auto GPS + draggable map pin, optional photo (5 MB, JPEG/PNG/WebP, private bucket), reference number (`FC-YYYYMMDD-NNNNNN`), confirmation screen, "My Reports" with live status stepper.
- Rate limit: 3 reports / 15 min per user (database trigger). Dispatchers/admins get a row in `notifications`; push delivery is Phase 10.
- Barangay is free text for now (`barangay_text`) until the official barangay list is loaded in Phase 9.
- Run `0006_reporting.sql` in the SQL Editor (already appended to `_all_in_one_setup.sql` for fresh installs).

## Phase 7: Firefighter app
- `0007_firefighter.sql`: `respond_assignment()` (assignment + incident status kept in sync, forward-only, logged note), `set_responder_location()`, `my_station()` / `my_assignments()` read models, crew notifications on assignment, and tighter RLS — firefighters only see assignments and incidents for their own station, and can no longer write `incident_assignments` directly.
- Mobile `(firefighter)` tab: **Dashboard** (station, availability, counts, unread alerts), **My Incidents** (active/closed, realtime), **Incident details** (map, reporter call, timeline, status actions), **Routing assistance** (straight-line distance, Google Maps navigation, optional 30 s location sharing when `app_settings.share_responder_location` is true).
- Assignment flow: dispatcher assigns → crew `pending` → **Accept** → **En route** → **On scene** → **Mark resolved** (incident becomes `resolved` and `resolved_at` is set). `Decline` closes the assignment without touching the incident.
- A firefighter needs a row in `station_personnel`. Demo link:
  `insert into station_personnel(station_id,user_id,rank,is_on_duty) values ('<station>','<user>','SFO4',true);`
- Road distance and traffic ETA stay in Phase 8 (`route-to-incident`); Phase 7 shows straight-line only.

## Phase 8: Routing
- Edge Function `route-to-incident` (`supabase/functions/route-to-incident/index.ts`): resolves the assignment with the caller's JWT (RLS decides access), then calls Google Routes API `computeRoutes` with `TRAFFIC_AWARE_OPTIMAL` and alternatives. Returns primary + alternative routes (ETA, km, encoded polyline) plus the origin/destination it used.
- Origin is the responder's live GPS when sent, otherwise the station's GPS. Everything degrades to straight-line distance with `road_based: false` when the key is missing, the API rejects the request, or no route exists — the screen never dead-ends.
- Mobile **Routing assistance**: map with the route polyline, selectable route options (ETA/km per option), "Start navigation" handoff to Google Maps, reporter call, and the opt-in 30 s responder location sharing from Phase 7.
- Deploy steps: see `DEPLOY.md` section B (same `GOOGLE_ROUTES_API_KEY` secret as `rank-stations`, Verify JWT ON).
- Still straight-line only: the citizen **Nearest Station** screen ranks with `rank-stations` (already road-aware), while Phase 8 adds the responder's turn-by-turn view.

## Phase 8 deployment status
- `rank-stations` and `route-to-incident` are **deployed** to `fchfxqvsxhneqolbdqzz` (Verify JWT on) via the Supabase CLI, and the `GOOGLE_ROUTES_API_KEY` secret is set — both return real road ETAs (`rank-stations` falls back to per-station `computeRoutes` because the key lacks Route Matrix permission).
- `0008_incident_delete_cascade.sql`: notifications, assignments and status history now cascade when an incident is deleted (previously the FK blocked the delete).

## Phase 9: Admin panel
- `0009_admin.sql` (applied live, recorded in `supabase_migrations.schema_migrations`): dispatcher RPCs `dispatch_incident` (blocks duplicate active assignments and unverified/inactive stations), `update_incident_status` (verify / resolved / false_alarm / cancelled; closes open assignments), `cancel_assignment` (withdraws a station; incident reverts to `verified` when none remain), `set_station_availability` (available requires ≥1 truck and ≥1 crew), admin-only `set_responder_location_sharing`, plus read models `admin_incidents`, `admin_stations`, `admin_users`, `admin_dashboard`, `admin_report` and `admin_add_city` / `admin_add_barangay`. Every security-definer function re-checks the caller's role; grants are `authenticated` only.
- Admin pages (all client components over `admin/services/admin.ts` + `admin/hooks/useRole.ts`): **Dashboard** stat cards + recent reports + status mix (30 s refresh); **Incidents** queue with filters/search, detail pane (reporter, signed photo URLs, map link), verify/dispatch/resolve/false-alarm/cancel, per-assignment withdraw, timeline; **Dispatch** board with active-incident queue, station availability editor and the responder-location-sharing toggle (admin only); **Users** approval queue (`approve_user` / `reject_role_request`), role changes, activate/deactivate (self-lockout prevented); **Locations** province→city→barangay directory with admin-only adds (single + bulk paste); **Reports** date-range presets, daily chart, by-type/city/station breakdowns, avg response time, CSV export. Fire Stations page unchanged from Phase 4.
- Verified live end-to-end (guest report → verify → dispatch → cancel → re-dispatch → availability → resolve; staff signup → approve → deactivate → reject; city+barangay add), `tsc --noEmit` clean, `next build` passes, all panel routes HTTP 200 on :3000.
- Still open from earlier phases: barangay data is only what admins enter in Locations (mobile still falls back to free-text `barangay_text`); official PSGC barangay import not loaded yet.

## Phase 10: Notifications
- `0010_notifications.sql` (applied live): `notifications.kind` + `data` payload columns; reporter gets a notification on **every** incident status change (`notify_reporter_status`), dispatchers get one when a crew declines (`notify_assignment_declined`); Phase 6/7 producers updated to carry kind/data. `register_push_token` / `unregister_push_token` RPCs. `pg_net` trigger `queue_push_notification` POSTs each new notification to the `send-push` Edge Function with a shared secret kept in the RLS-locked `push_secrets` table (no API policies).
- Edge Function `send-push` (deployed `--no-verify-jwt`, header-secret auth): loads the notification + the user's `push_tokens` with the service-role key, sends via Expo Push (`channelId: firecall-alerts`, payload includes `notification_id`, `incident_id`, `assignment_id`, `kind`), and **prunes tokens Expo rejects** (`DeviceNotRegistered` / malformed).
- Mobile: `expo-notifications` (+ `expo-device`, `expo-constants`, `expo-linking` restored as a direct dep). `services/notifications.ts` registers the device token after sign-in (`register_push_token`), sets the foreground handler + Android channel, and handles taps → firefighter incident details / citizen around My Reports. **Alerts** tab with unread badge in both citizen and firefighter tab bars; shared inbox (`components/NotificationsList.tsx`) with realtime-less 30 s refresh, mark-read / mark-all-read.
- Admin: **Alerts** page (`/notifications`, middleware-gated) + unread badge in the sidebar (30 s poll).
- Verified live: reporter notification on verify, pg_net → `send-push` returned 200 with `no_tokens` skip, wrong secret → 401, and a fake device token was sent, failed at Expo, and got pruned (`removed_tokens: 1`). Mobile `tsc` clean and Metro bundles; admin `/notifications` serves 200.
- **To receive real pushes:** run `eas init` (creates the EAS project) so `getExpoPushTokenAsync` gets a projectId, and add `google-services.json` (FCM) for Android EAS builds — Expo Go on Android no longer supports remote push, so test with a dev build. iOS needs a push-capable build too. Registration degrades silently until then; the in-app inbox always works.

## Phase 11: Testing & deploy readiness
- **Unit tests**: mobile (`jest-expo`, `mobile/services/__tests__/geo-routing.test.ts` — haversine, polyline decode, `fetchRoute` contract) via `npm test` in `mobile/`; admin (`node:test` + `tsx`, pure helpers in `services/admin.ts`) via `npm test` in `admin/`. Run: mobile 8/8, admin 5/5.
- **Live E2E harness**: `scripts/e2e.mjs` — 17 assertions over HTTPS (anon reporting, 3-per-15-min rate limit, citizen RLS isolation, dispatcher verify/dispatch/duplicate-reject, crew accept→en-route, `route-to-incident`, `rank-stations`, reporter notifications on verify/resolve, `send-push` 401 without secret, citizen blocked from dispatcher RPCs). Env-driven (see header); self-cleans when `DATABASE_URL` + a `pg` driver (`npm i pg` or `PG_PATH`) are provided.
- **CI**: `.github/workflows/ci.yml` — on push/PR: mobile `tsc` + jest, admin `tsc` + unit tests + `next build` (Node 20, `--legacy-peer-deps`).
- **Deploy config**: `mobile/eas.json` (development/preview/production profiles; production Android = app-bundle), `app.json` now sets `android.package` + `ios.bundleIdentifier` (`com.firecall.app`) and version 1.0.0 — required before `eas build`. `supabase/config.jsonc` added via CLI init with `project_id` pinned to the live ref.
- **Verified live**: `supabase migration list --remote` shows local = remote `0001`–`0010` exactly; all three Edge Functions ACTIVE (`rank-stations`/`route-to-incident` verify_jwt=true, `send-push` =false by design); admin `next build` passes; Metro bundles; `expo config` resolves package/bundle IDs and plugins.
- **Still manual before public launch** (owner actions, see DEPLOY.md §E): `eas init` + Firebase `google-services.json` for device push; replace placeholder Maps keys in `app.json` with bundle-restricted keys; restrict the server Routes key; rotate the pasted Supabase access token; load official BFP station data (all seeded stations are still `is_verified=false` samples) and barangays.

## Phase 12: Station accounts & area of responsibility
- `0011_station_accounts_aor.sql` (applied live): `station_coverage` (station → cities it may respond in; seeded from each station's own city, RLS admin-write/staff-read). `dispatch_incident` now rejects stations outside the incident city's coverage with a clear AOR error. Unique index: one firefighter account belongs to exactly one station.
- Edge Function `create-station-account` (deployed, Verify JWT on): admin-only; creates the auth user with the service-role key server-side, promotes it to a verified firefighter, links it on-duty to exactly that station, and returns the credentials once for the admin to hand over.
- Admin UI: Fire Stations shows crew-login count per station + "Create login" form (email prefilled `<slug>@station.firecall.local`, optional password); Users list shows each account's station; dispatch dropdowns label stations with their city.
- `admin_users` gains `station_name`; `admin_stations` gains `city_id` + `crew_accounts`.
- Created individual logins for all 11 stations (pattern passwords `FireCall-<City>-2026!`, emails `<slug>@station.firecall.local`); Koronadal additionally keeps the earlier demo account. Note the 10 non-Koronadal stations are still unverified samples (no GPS/address) — dispatch to them stays blocked until verified, per Phase 4.
- E2E now covers station-account creation/login/station scoping (19 checks); AOR rejection additionally proven live (cross-city dispatch → 400 "Outside this station's area of responsibility", same-city → 200) with test data reverted.
