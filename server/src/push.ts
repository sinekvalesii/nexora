// Web Push: uygulama kapalıyken "Yeni mesaj" / "Gelen arama" uyandırması.
// İçerik, gönderen veya sohbet bilgisi ASLA bildirime konmaz; push servisi (Google/Mozilla/Apple) yalnızca bir uyandırma görür.
import webpush from 'web-push';
import type { Db } from './db.js';

export type PushKind = 'msg' | 'call';
export interface PushSub { endpoint: string; p256dh: string; auth: string }
/** Bildirimi ilet; HTTP durum kodunu döndür (404/410: abonelik ölmüş) */
export type PushSender = (sub: PushSub, kind: PushKind) => Promise<number>;

// SSRF koruması: sunucu yalnızca bilinen push servislerine istek atar
const HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /\.notify\.windows\.com$/];
export function allowedEndpoint(u: string) {
  try { const x = new URL(u); return x.protocol === 'https:' && !x.port && !x.username && HOSTS.some((h) => h.test(x.hostname)); } catch { return false; }
}

/** VAPID anahtarları ilk açılışta üretilir ve veritabanında saklanır; elle ayar gerekmez. */
export async function vapidKeys(db: Db): Promise<{ publicKey: string; privateKey: string }> {
  const read = async () => (await db.query(`SELECT value FROM server_config WHERE key='vapid'`)).rows[0]?.value;
  const have = await read();
  if (have) return JSON.parse(have);
  await db.query(`INSERT INTO server_config (key, value) VALUES ('vapid', $1) ON CONFLICT DO NOTHING`, [JSON.stringify(webpush.generateVAPIDKeys())]);
  return JSON.parse(await read());
}

export function webPushSender(origin: string, keys: { publicKey: string; privateKey: string }): PushSender {
  return async (s, kind) => {
    try {
      const r = await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ t: kind }), {
        vapidDetails: { subject: origin, ...keys }, timeout: 10_000,
        // Arama bildirimi bekletilmez; mesaj bildirimi cihaz çevrimdışıysa 3 gün bekler. Aynı konu, bekleyen eskisinin yerini alır.
        TTL: kind === 'call' ? 45 : 3 * 86400, urgency: 'high', topic: kind,
      });
      return r.statusCode;
    } catch (e: any) { return Number(e?.statusCode) || 0; }
  };
}

const MSG_THROTTLE_MS = 4000;

/**
 * Cihaz bağlı değilse hemen, bağlı görünüyorsa kısa süre sonra hâlâ teslim alınmadıysa bildirim gönderir.
 * (Android arka plandaki sayfayı dondurunca soket bir süre açık görünür; onay gelmemesi bunu yakalar.)
 */
export function createPusher(db: Db, send: PushSender, connected: (u: string, d: number) => boolean) {
  const last = new Map<string, number>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  async function fire(u: string, d: number, kind: PushKind, tag?: string) {
    if (tag && (await db.query('SELECT 1 FROM push_mutes WHERE user_id=$1 AND device_id=$2 AND tag=$3 AND (until IS NULL OR until > now())', [u, d, tag])).rowCount) return; // sessize alınmış sohbet
    const k = `${u}:${d}`;
    if (kind === 'msg') {
      if (Date.now() - (last.get(k) ?? 0) < MSG_THROTTLE_MS) return;
      last.set(k, Date.now()); if (last.size > 10_000) last.clear();
    }
    const { rows } = await db.query('SELECT endpoint, p256dh, auth FROM push_subs WHERE user_id=$1 AND device_id=$2', [u, d]);
    if (!rows[0]) return;
    const status = await send(rows[0], kind);
    if (status === 404 || status === 410) await db.query('DELETE FROM push_subs WHERE user_id=$1 AND device_id=$2 AND endpoint=$3', [u, d, rows[0].endpoint]);
  }
  return {
    queued(u: string, d: number, envelopeId: number, kind: PushKind, tag?: string) {
      if (!connected(u, d)) { void fire(u, d, kind, tag).catch(() => {}); return; }
      const t = setTimeout(() => {
        timers.delete(t);
        void db.query('SELECT 1 FROM envelopes WHERE id=$1', [envelopeId]).then((r) => (r.rowCount ? fire(u, d, kind, tag) : undefined)).catch(() => {});
      }, kind === 'call' ? 1500 : 4000);
      timers.add(t);
    },
    close() { timers.forEach(clearTimeout); },
  };
}
