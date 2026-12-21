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

export function notify(e: Engine, n: NotifyEvent, open: () => void) {
  const s = e.settings;
  if (!s.notifications) return;
  const visible = !document.hidden && document.hasFocus();
  if (visible && e.activeConv === n.convId) return;
  if (s.sound) beep();
  if (visible || !('Notification' in window) || Notification.permission !== 'granted') return;
  // Önizleme kapalıysa bildirim içeriği gösterilmez (kilit ekranında sızıntı olmaz)
  const nt = new Notification(s.notificationPreview ? n.title : 'Nexora', { body: s.notificationPreview ? n.body : 'Yeni mesaj', tag: n.convId, icon: '/icon-192.png' });
  nt.onclick = () => { window.focus(); open(); nt.close(); };
}
