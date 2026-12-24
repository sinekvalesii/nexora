import type { Engine, NotifyEvent } from '../core/engine';

let audio: AudioContext | null = null;
function beep() {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'sine'; o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.15, audio.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.25);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.26);
  } catch { /* ses yok */ }
}

export async function requestNotifications() {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.requestPermission();
}

/** Android'de `new Notification()` çalışmaz; bildirimler service worker üzerinden gösterilir */
export async function showNotification(title: string, o: NotificationOptions & { renotify?: boolean; vibrate?: number[] }, onClick?: () => void) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const opts = { icon: '/icon-192.png', badge: '/badge-96.png', lang: 'tr', ...o };
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (reg?.active) { await reg.showNotification(title, opts).catch(() => {}); return; }
  try { const n = new Notification(title, opts); n.onclick = () => { window.focus(); onClick?.(); n.close(); }; } catch { /* desteklenmiyor */ }
}

export function notify(e: Engine, n: NotifyEvent, open: () => void) {
  const s = e.settings;
  if (!s.notifications) return;
  const visible = !document.hidden && document.hasFocus();
  if (visible && e.activeConv === n.convId) return;
  if (s.sound && !n.silent) beep();
  if (visible) return;
  // Önizleme kapalıysa bildirim içeriği gösterilmez (kilit ekranında sızıntı olmaz)
  void showNotification(s.notificationPreview ? n.title : 'Nexora', { body: s.notificationPreview ? n.body : 'Yeni mesaj', tag: s.notificationPreview ? n.convId : 'nx-msg', renotify: !n.silent, silent: !!n.silent, data: { convId: n.convId } }, open);
}
