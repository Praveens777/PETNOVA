// Supabase Edge Function: sends a web-push message to the user's phones/browsers whenever a row is inserted into `notifications`.
// Wire it up with a Database Webhook (INSERT on public.notifications -> this function, header x-webhook-secret).
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com), WEBHOOK_SECRET.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT')!, Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!);
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

Deno.serve(async (req) => {
  if (req.headers.get('x-webhook-secret') !== Deno.env.get('WEBHOOK_SECRET')) return new Response('forbidden', { status: 403 });
  const { record } = await req.json();
  if (!record?.user_id) return new Response('ignored');

  const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', record.user_id);
  const payload = JSON.stringify({ title: record.title, body: record.body ?? '', url: record.link ?? '/', tag: record.id });

  const results = await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      return 'sent';
    } catch (e) {
      // 404/410 means the phone unsubscribed or the browser data was cleared: remove the dead endpoint.
      if (e.statusCode === 404 || e.statusCode === 410) await db.from('push_subscriptions').delete().eq('id', s.id);
      return 'failed';
    }
  }));
  return new Response(JSON.stringify({ sent: results.filter((r) => r === 'sent').length }), { headers: { 'content-type': 'application/json' } });
});
