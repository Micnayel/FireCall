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

## C. Admin website → gets your link
1. vercel.com → sign in with GitHub → **Add New → Project** → import `firecall`.
2. **Root Directory: `admin`**. Add env vars `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (values in `admin/.env.local`).
3. Deploy → your link looks like `https://firecall-xxxx.vercel.app`.
4. Supabase → Authentication → URL Configuration → set **Site URL** to that link.

## D. Mobile app
- **Quick test (no build):** in a GitHub Codespace, `cd mobile && npm install && npx expo install --fix && npx expo start --tunnel`; scan the QR with **Expo Go**.
- **Installable link for testers (Android):** `npm i -g eas-cli && eas login && eas build:configure && eas build --profile preview --platform android` → Expo gives a download link for the APK.
- Add restricted Google Maps keys to `mobile/app.json` first.

## Troubleshooting Vercel
- Root Directory must be `admin`. Framework preset: Next.js.
- Env vars must be set for **Production** and redeployed after changing them.
- 404 after deploy usually means the Root Directory is wrong.
