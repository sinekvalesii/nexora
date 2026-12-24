// Uygulama kapalıyken bildirim: tarayıcının push aboneliğini bu cihaza kaydeder.
import type { Engine } from '../core/engine';
import { fromB64 } from '../lib/b64';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64url = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function syncPush(e: Engine): Promise<'on' | 'off' | 'unsupported'> {
  if (!pushSupported()) return 'unsupported';
  const reg = await navigator.serviceWorker.getRegistration(); if (!reg) return 'unsupported';
  let sub = await reg.pushManager.getSubscription();
  if (!e.settings.notifications || Notification.permission !== 'granted') {
    if (sub) { await sub.unsubscribe().catch(() => {}); await e.api.del('/v1/push').catch(() => {}); }
    return 'off';
  }
  const { publicKey } = await e.api.get<{ publicKey: string }>('/v1/push/key');
  const cur = sub?.options.applicationServerKey;
  if (sub && cur && b64url(cur) !== publicKey) { await sub.unsubscribe().catch(() => {}); sub = null; } // sunucu anahtarı değişmiş
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64(publicKey.replace(/-/g, '+').replace(/_/g, '/')) });
  await e.api.put('/v1/push', { endpoint: sub.endpoint, p256dh: b64url(sub.getKey('p256dh')!), auth: b64url(sub.getKey('auth')!) });
  return 'on';
}
/** Uygulama açılınca/öne gelince bekleyen bildirimleri temizle */
export async function clearNotifications() {
  try { const reg = await navigator.serviceWorker?.getRegistration(); for (const n of (await reg?.getNotifications()) ?? []) n.close(); } catch { /* yok */ }
}
