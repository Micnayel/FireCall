# FireCall: Deployment (tablet-friendly, browser only)

## A. Database (Supabase dashboard)
1. SQL Editor → run `supabase/migrations/_all_in_one_setup.sql` (fresh project). If 0001-0004 already ran, run `0005_candidates.sql` → `0006_reporting.sql` → `0007_firefighter.sql` → `0008_incident_delete_cascade.sql` → `0009_admin.sql` → `0010_notifications.sql` in order.
2. After `0010`: generate a webhook secret (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`), store it in the database with `insert into push_secrets(id, secret) values (1, '<secret>') on conflict (id) do update set secret = excluded.secret;` and set the **same** value as the `PUSH_WEBHOOK_SECRET` Edge Function secret (section B). Without it, push delivery is silently skipped (in-app notifications still work).
2. Authentication → Sign In / Providers → enable **Anonymous sign-ins**.
3. Make your first admin (see README, Phase 3).

## B. Edge Functions

Both functions read the Google key from the same secret (`GOOGLE_ROUTES_API_KEY`, Routes API enabled and restricted to it). Deploy each with **Verify JWT ON**.

1. Google Cloud → enable **Routes API**; create an API key restricted to Routes API.
2. Supabase → Edge Functions → **Secrets** → add `GOOGLE_ROUTES_API_KEY`.
3. Edge Functions → **Deploy a new function** → name `rank-stations` → paste `supabase/functions/rank-stations/index.ts` → Deploy (keep "Verify JWT" ON).
4. Same again for `route-to-incident` → paste `supabase/functions/route-to-incident/index.ts` → Deploy.
Without the key both functions still respond, but with straight-line distance only (`road_based: false`).

5. Phase 10 push: add secret `PUSH_WEBHOOK_SECRET` (same value stored in `push_secrets`, see A2), then deploy `send-push` from `supabase/functions/send-push/index.ts` with **Verify JWT OFF** (it authenticates via the `x-push-secret` header instead). CLI: `supabase secrets set PUSH_WEBHOOK_SECRET=<secret> --project-ref <ref>` and `supabase functions deploy send-push --no-verify-jwt --project-ref <ref>`.
6. Real device pushes also need: `eas init` in `mobile/` (writes the EAS `projectId` used by `getExpoPushTokenAsync`), a Firebase `google-services.json` for Android EAS builds (FCM), and a dev/production build — Expo Go on Android cannot receive remote push.

CLI alternative: `supabase functions deploy rank-stations --project-ref fchfxqvsxhneqolbdqzz` (then the same for `route-to-incident`).

## C. Admin website — LIVE ✅
**Production URL: https://firecall-admin.vercel.app** (Vercel project `micnayel/firecall-admin`, deployed via CLI `vercel deploy --prod` from `admin/`; env vars `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` set for production/preview/development; Supabase Auth Site URL already set to this domain.)

Redeploy after changes (project root directory is `admin`, so run from the **repo root**): `npx vercel deploy --prod`.
GitHub auto-deploy is **not yet connected to this repo**: the project was twice linked to a stale/wrong GitHub repo (`nathanielsupp2/firecall`, repo id 1495335175, which 404s on GitHub; this repo is `Micnayel/FireCall`, id 1495262000) — both links were disconnected via API. The Vercel account's GitHub identity is `nathanielsupp2`, so in the connect dialog make sure the selected GitHub account is **Micnayel** (install/authorize the Vercel GitHub app on that account if prompted), then select **`Micnayel/FireCall`** (Settings → Git). Root directory is already `admin`, production branch `main`. Until then, deploy manually with the CLI command above.

## D. Mobile app
- **Quick test (no build):** in a GitHub Codespace, `cd mobile && npm install && npx expo install --fix && npx expo start --tunnel`; scan the QR with **Expo Go**.
- **Installable link for testers (Android):** `npm i -g eas-cli && eas login && eas build:configure && eas build --profile preview --platform android` → Expo gives a download link for the APK.
- Add restricted Google Maps keys to `mobile/app.json` first.

## Troubleshooting Vercel
- Root Directory must be `admin`. Framework preset: Next.js.
- Env vars must be set for **Production** and redeployed after changing them.
- 404 after deploy usually means the Root Directory is wrong.

## E. Production checklist & verification (Phase 11)
Run these before calling a build production:

```bash
# unit tests + typecheck (both apps)
cd mobile && npm ci --legacy-peer-deps && npx tsc --noEmit && npx jest --ci
cd ../admin && npm ci --legacy-peer-deps && npx tsc --noEmit && npm test && npm run build

# migration parity + deployed functions (needs SUPABASE_ACCESS_TOKEN)
npx supabase@latest migration list --remote fchfxqvsxhneqolbdqzz
npx supabase@latest functions list --project-ref fchfxqvsxhneqolbdqzz

# live end-to-end (17 checks; self-cleaning with DATABASE_URL + pg)
SUPABASE_URL=... SUPABASE_ANON_KEY=... ADMIN_EMAIL=... ADMIN_PASSWORD=... \
FIREFIGHTER_EMAIL=... FIREFIGHTER_PASSWORD=... DATABASE_URL=... PG_PATH=... \
node scripts/e2e.mjs
```

Owner-only steps that cannot be automated here:
1. **Rotate secrets shared in chat**: the Supabase personal access token (`sbp_…`, full account scope) and confirm the DB password; restrict the Google Routes key to the Routes API + app restrictions; replace the placeholder Maps keys in `mobile/app.json` with bundle-restricted keys.
2. **Mobile release**: `cd mobile && eas init` (writes `extra.eas.projectId` for push tokens), add Firebase `google-services.json` for Android push, then `eas build --profile preview` / `--profile production` (see `mobile/eas.json`). Expo Go cannot receive Android remote push — test push with a dev build.
3. **Admin release**: import the repo in Vercel with root directory `admin`, set `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, then set that URL as the Supabase **Site URL** (Authentication → URL Configuration).
4. **Real data**: seeded stations are unverified samples (`is_verified=false`) — load official BFP-12 names/addresses/hotlines/GPS (admin → Fire Stations) and barangays (admin → Locations) before public launch; dispatch to a station is blocked until it is verified.

## F. Station accounts (Phase 12)
Deploy `create-station-account` with **Verify JWT ON**: `supabase functions deploy create-station-account --project-ref <ref>`. Admins create each station's login from Admin → Fire Stations → Create login (password shown once, hand it to the station). Dispatch is restricted to a station's `station_coverage` cities (seeded to its own city; add rows for mutual aid).
