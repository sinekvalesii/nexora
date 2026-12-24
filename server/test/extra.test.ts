import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, b64, setup } from './helpers.js';
import { iceProvider, STUN } from '../src/turn.js';

let ctx: Awaited<ReturnType<typeof setup>>;
const sent: string[] = [];
before(async () => { ctx = await setup({ adminUsernames: ['Patron'], pushSender: async (s: any, k: string) => { sent.push(`${s.endpoint.split('/').pop()}:${k}`); return 201; } }); await ctx.app.ready(); });
after(async () => { await ctx.app.close(); await ctx.db.end(); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mk = async (n: string) => { const c = new Client(ctx.app); await c.register(n); return c; };
const TAG = 'a'.repeat(22);

test('zamanlanmış anahtar vaktinde bırakılır, iptal edilir, başkası silemez, engelleyene gitmez', async () => {
  const a = await mk('zam_a'), b = await mk('zam_b'), x = await mk('zam_x');
  await x.req('PUT', `/v1/blocks/${a.userId}`);
  const put = (id: string, ms: number, key = 'QUJD') => a.req('PUT', `/v1/scheduled/${id}`, { recipients: [b.userId, x.userId], key, deliverAt: Date.now() + ms });
  assert.equal((await put('gelecek01', 700)).status, 200);
  assert.equal((await put('gelecek01', 700)).status, 409);
  assert.equal((await put('iptal0001', 900)).status, 200);
  assert.equal((await put('uzak00001', 400 * 86400_000)).status, 400);
  assert.equal((await b.req('DELETE', '/v1/scheduled/iptal0001')).status, 404);
  assert.equal((await a.req('DELETE', '/v1/scheduled/iptal0001')).status, 200);
  const env = () => ctx.db.query('SELECT recipient_id, type, body FROM envelopes WHERE sender_id=$1', [a.userId]);
  assert.equal((await env()).rowCount, 0);
  await wait(1300);
  const { rows } = await env();
  assert.deepEqual(rows.map((r) => r.recipient_id).sort(), [a.userId, b.userId].sort()); // engelleyen (x) almaz
  assert.equal(rows[0].type, 9);
  assert.deepEqual(JSON.parse(Buffer.from(rows[0].body, 'base64').toString()), { id: 'gelecek01', key: 'QUJD' });
  assert.equal((await ctx.db.query('SELECT 1 FROM scheduled')).rowCount, 0);
});

test('istemci sahte zaman zarfı (tip 9) gönderemez', async () => {
  const a = await mk('sahte_a'), b = await mk('sahte_b');
  const reg = (await ctx.db.query('SELECT registration_id FROM devices WHERE user_id=$1', [b.userId])).rows[0].registration_id;
  assert.equal((await a.req('PUT', `/v1/messages/${b.userId}`, { messages: [{ deviceId: 1, registrationId: reg, type: 9, body: 'AAAA' }] })).status, 400);
});

test('sessize alınmış sohbet kapalı cihazı uyandırmaz; süresi dolunca uyandırır', async () => {
  const a = await mk('ses_a'), b = await mk('ses_b');
  await b.req('PUT', '/v1/push', { endpoint: 'https://fcm.googleapis.com/ses', p256dh: b64(65), auth: b64(16) });
  const reg = (await ctx.db.query('SELECT registration_id FROM devices WHERE user_id=$1', [b.userId])).rows[0].registration_id;
  const msg = (pushTag?: string) => a.req('PUT', `/v1/messages/${b.userId}`, { push: 'msg', pushTag, messages: [{ deviceId: 1, registrationId: reg, type: 1, body: b64(40) }] });
  assert.equal((await b.req('PUT', '/v1/push/mutes', { mutes: [{ tag: TAG }, { tag: 'b'.repeat(22), until: Date.now() - 1000 }] })).status, 200);
  await msg(TAG); await wait(120); assert.equal(sent.length, 0);
  await msg('b'.repeat(22)); await wait(120); assert.equal(sent.length, 1);
});

test('yönetim paneli yalnızca yöneticiye; askıya alma oturumu kapatır', async () => {
  const p = await mk('patron'), a = await mk('yon_a'), b = await mk('yon_b');
  await a.req('POST', '/v1/reports', { userId: b.userId, reason: 'spam' });
  await b.req('POST', '/v1/reports', { userId: a.userId, reason: 'child_safety' });
  assert.equal((await a.req('GET', '/v1/admin/reports')).status, 404);
  assert.equal((await p.req('GET', '/v1/auth/session')).json.user.admin, true);
  assert.equal((await a.req('GET', '/v1/auth/session')).json.user.admin, undefined);
  const { reports } = (await p.req('GET', '/v1/admin/reports')).json;
  assert.equal(reports[0].reason, 'child_safety');
  const spam = reports.find((r: any) => r.reason === 'spam');
  assert.equal((await a.req('POST', `/v1/admin/reports/${spam.id}`, { action: 'suspend' })).status, 404);
  assert.equal((await p.req('POST', `/v1/admin/reports/${spam.id}`, { action: 'suspend' })).status, 200);
  assert.equal((await b.req('GET', '/v1/auth/session')).status, 401);
  await p.req('POST', `/v1/admin/reports/${spam.id}`, { action: 'restore' });
  assert.equal((await new Client(ctx.app).req('POST', '/v1/auth/login', { username: 'yon_b', password: 'cok-guclu-parola-123' })).status, 200);
});

test('TURN: önbellek, hata hâlinde STUN, anahtar günlüğe sızmaz', async () => {
  let n = 0;
  const ok = iceProvider({ meteredUrl: 'https://x.metered.live/api/v1/turn/credentials?apiKey=GIZLI' }, (async () => { n++; return new Response(JSON.stringify([{ urls: 'turn:a:80', username: 'u', credential: 'c', extra: 1 }])); }) as any);
  assert.deepEqual((await Promise.all([ok.get(), ok.get()]))[1], [{ urls: 'turn:a:80', username: 'u', credential: 'c' }]); await ok.get(); assert.equal(n, 1); assert.ok(ok.relay);
  let logged = '';
  const bad = iceProvider({ meteredUrl: 'https://x/?apiKey=GIZLI' }, (async () => { throw new Error('fail https://x/?apiKey=GIZLI'); }) as any);
  assert.equal(await bad.get((m) => { logged = m; }), STUN); assert.ok(logged && !logged.includes('GIZLI'));
});
