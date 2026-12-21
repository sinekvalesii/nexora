const tf = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
const df = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const wf = new Intl.DateTimeFormat('tr-TR', { weekday: 'long' });
const lf = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const time = (t: number) => tf.format(t);
export function listTime(t: number) {
  const today = startOfDay(Date.now());
  if (t >= today) return tf.format(t);
  if (t >= today - 86400000) return 'Dün';
  if (t >= today - 6 * 86400000) return wf.format(t);
  return df.format(t);
}
export function dayLabel(t: number) {
  const today = startOfDay(Date.now());
  if (t >= today) return 'Bugün';
  if (t >= today - 86400000) return 'Dün';
  return lf.format(t);
}
export const sameDay = (a: number, b: number) => startOfDay(a) === startOfDay(b);
export function lastSeen(p?: { online: boolean | null; lastSeen: number | null }) {
  if (!p || p.online === null) return '';
  if (p.online) return 'çevrimiçi';
  if (!p.lastSeen) return '';
  return `son görülme ${dayLabel(p.lastSeen).toLocaleLowerCase('tr')} ${tf.format(p.lastSeen)}`;
}
export function bytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
export const duration = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const groupSafety = (n: string) => n.match(/.{5}/g)!.join(' ');
