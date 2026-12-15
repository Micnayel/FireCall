// Delivers one notification row to the owner's devices via the Expo Push service.
// Invoked by pg_net (trigger on notifications) with the x-push-secret header;
// deployed with --no-verify-jwt because the caller is Postgres, not a user.
// The service-role key (auto-provided) reads tokens server-side only.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

function secretEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok');
  const expected = Deno.env.get('PUSH_WEBHOOK_SECRET');
  if (!expected) return json({ error: 'PUSH_WEBHOOK_SECRET is not configured.' }, 500);
  const given = req.headers.get('x-push-secret') ?? '';
  if (!secretEquals(given, expected)) return json({ error: 'Unauthorized.' }, 401);

  const { notification_id } = await req.json().catch(() => ({}));
  if (!notification_id) return json({ error: 'notification_id is required.' }, 400);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: n, error } = await sb
    .from('notifications')
    .select('id,user_id,incident_id,kind,title,body,data')
    .eq('id', notification_id)
    .maybeSingle();
  if (error) return json({ error: 'Could not load the notification.' }, 500);
  if (!n) return json({ sent: 0, skipped: 'notification_not_found' });

  const { data: tokens } = await sb.from('push_tokens').select('token').eq('user_id', n.user_id);
  const list = ((tokens ?? []) as { token: string }[]).map((t) => t.token).filter(Boolean);
  if (!list.length) return json({ sent: 0, skipped: 'no_tokens', notification_id: n.id });

  const data = { ...(n.data ?? {}), notification_id: n.id, incident_id: n.incident_id, kind: n.kind };
  const dead: string[] = [];
  let sent = 0, failed = 0;

  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const messages = chunk.map((to) => ({
      to, sound: 'default', channelId: 'firecall-alerts',
      title: n.title ?? 'FireCall', body: n.body ?? '', data,
    }));
    let tickets: any[] = [];
    try {
      const r = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(messages),
      });
      if (!r.ok) throw new Error(`Expo push responded ${r.status}`);
      tickets = ((await r.json()) as { data?: any[] }).data ?? [];
    } catch (e) {
      console.error('expo push failed', e);
      failed += chunk.length;
      continue;
    }
    tickets.forEach((t, idx) => {
      if (t.status === 'ok') { sent += 1; return; }
      failed += 1;
      const code = t.details?.error;
      console.error('push ticket error', chunk[idx], code, t.message);
      // DeviceNotRegistered / invalid token: stop billing sends to it forever.
      if (code === 'DeviceNotRegistered' || !/^ExponentPushToken\[.+\]$/.test(chunk[idx])) dead.push(chunk[idx]);
    });
  }

  if (dead.length) await sb.from('push_tokens').delete().in('token', dead);
  return json({ sent, failed, removed_tokens: dead.length, notification_id: n.id });
});
