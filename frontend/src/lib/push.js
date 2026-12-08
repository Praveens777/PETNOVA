import { supabase } from './supabase';

const KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY;

export const notificationsSupported = () => 'Notification' in window && 'serviceWorker' in navigator;
export const serverPushConfigured = () => Boolean(KEY) && 'PushManager' in window;

const toBytes = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

/** 'unsupported' | 'denied' | 'on' | 'off' */
export async function alertsState() {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' ? 'on' : 'off';
}

/** Ask permission, then (if VAPID is configured) register this phone/browser for push even when the site is closed. */
export async function enableAlerts(userId) {
  if (!notificationsSupported()) throw new Error('This browser does not support notifications.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notification permission was not granted. You can allow it in your browser settings.');
  if (!serverPushConfigured()) return 'local';
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(KEY) }));
  const j = sub.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert({ user_id: userId, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: 'endpoint' });
  if (error) throw error;
  return 'push';
}

export async function disableAlerts() {
  const reg = await navigator.serviceWorker?.getRegistration();
  const sub = await reg?.pushManager?.getSubscription();
  if (sub) { await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
}
