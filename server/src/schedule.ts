// Zamanlanmış mesaj: "zaman kilidi".
// İstemci mesajı rastgele bir anahtarla kilitler ve kilitli hâlini alıcılara Signal kanalından HEMEN gönderir.
// Sunucu yalnızca o anahtarı saklar ve vakti gelince alıcılara bırakır: anahtarı bilen sunucu kilitli metni göremez,
// kilitli metni alan kişi anahtarsız okuyamaz. Gönderenin cihazı o sırada kapalı olabilir.
import { Db, tx } from './db.js';

export function createScheduler(db: Db, onQueued: (userId: string, dev: number, envelopeId: number, push: boolean, tag?: string) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined, next = Infinity, closed = false;
  // Veritabanı boşta uyuyabilsin diye düzenli sorgu yok: yalnızca bir sonraki teslim anına kurulur
  function arm(at: number) {
    if (closed || at >= next) return;
    next = at; clearTimeout(timer);
    timer = setTimeout(() => { next = Infinity; void run().catch(() => arm(Date.now() + 15_000)); }, Math.min(Math.max(0, at - Date.now()), 2 ** 31 - 1));
  }
  async function run() {
    for (;;) {
      const out = await tx(db, async (c) => {
        const { rows } = await c.query(`DELETE FROM scheduled WHERE id = (SELECT id FROM scheduled WHERE deliver_at <= now() ORDER BY deliver_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id, sender_id, key, recipients, push, tags`);
        const s = rows[0]; if (!s) return null;
        const body = Buffer.from(JSON.stringify({ id: s.id, key: s.key })).toString('base64');
        const { rows: env } = await c.query(`INSERT INTO envelopes (recipient_id, recipient_dev, sender_id, sender_dev, type, body)
          SELECT d.user_id, d.device_id, $1, 0, 9, $2 FROM devices d WHERE d.user_id = ANY($3::uuid[])
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.user_id = d.user_id AND b.blocked_id = $1) RETURNING id, recipient_id, recipient_dev`, [s.sender_id, body, [...s.recipients, s.sender_id]]);
        return { s, env };
      });
      if (!out) break;
      for (const e of out.env) onQueued(e.recipient_id, e.recipient_dev, Number(e.id), out.s.push && e.recipient_id !== out.s.sender_id, out.s.tags?.[e.recipient_id]);
    }
    await boot();
  }
  async function boot() {
    const { rows } = await db.query('SELECT extract(epoch from min(deliver_at))*1000 AS t FROM scheduled');
    if (rows[0].t !== null) arm(Number(rows[0].t));
  }
  return { arm, boot, close() { closed = true; clearTimeout(timer); } };
}
