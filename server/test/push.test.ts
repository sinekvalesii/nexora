import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import WS from 'ws';
import { Client, ORIGIN, b64, setup } from './helpers.js';
import { allowedEndpoint } from '../src/push.js';

let ctx: Awaited<ReturnType<typeof setup>>; let port = 0;
const sent: { endpoint: string; kind: string }[] = []; let status = 201;
before(async () => {
  ctx = await setup({ androidCertSha256: ['AA:BB'], pushSender: async (s: any, kind: string) => { sent.push({ endpoint: s.endpoint, kind }); return status; } });
  await ctx.app.listen({ port: 0, host: '127.0.0.1' }); port = (ctx.app.server.address() as any).port;
});
after(async () => { await ctx.app.close(); await ctx.db.end(); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const EP = 'https://fcm.googleapis.com/fcm/send/abc';
const reg = async (c: Client) => (await ctx.db.query('SELECT registration_id FROM devices WHERE user_id=$1', [c.userId])).rows[0].registration_id;
const msg = async (from: Client, to: Client, extra: object) => from.req('PUT', `/v1/messages/${to.userId}`, { messages: [{ deviceId: 1, registrationId: await reg(to), type: 1, body: b64(40) }], ...extra });

test('push uç noktası yalnızca bilinen servisler (SSRF)', async () => {
  for (const ok of [EP, 'https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://db5p.notify.windows.com/w/?token=1']) assert.ok(allowedEndpoint(ok), ok);
  for (const no of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/', 'https://fcm.googleapis.com.evil.com/', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/']) assert.ok(!allowedEndpoint(no), no);
});

test('kapalı cihaza yalnızca ipucu varsa bildirim gider; kısıtlanır; ölü abonelik silinir', async () => {
  const a = new Client(ctx.app), b = new Client(ctx.app);
  await a.register('push_a'); await b.register('push_b');
  assert.equal((await b.req('PUT', '/v1/push', { endpoint: 'https://localhost/x', p256dh: b64(65), auth: b64(16) })).status, 400);
  assert.equal((await b.req('PUT', '/v1/push', { endpoint: EP, p256dh: b64(65), auth: b64(16) })).status, 200);
  assert.match((await b.req('GET', '/v1/push/key')).json.publicKey, /^[\w-]{80,}$/);
  await msg(a, b, {}); await wait(100); assert.equal(sent.length, 0);           // okundu bilgisi vb.
  await msg(a, b, { push: 'msg' }); await wait(100); assert.deepEqual(sent, [{ endpoint: EP, kind: 'msg' }]);
  await msg(a, b, { push: 'msg' }); await wait(100); assert.equal(sent.length, 1); // art arda mesaj: tek uyandırma
  await msg(a, b, { push: 'call' }); await wait(100); assert.equal(sent[1].kind, 'call');
  status = 410; await msg(a, b, { push: 'call' }); await wait(150);
  assert.equal((await ctx.db.query('SELECT 1 FROM push_subs')).rowCount, 0); status = 201;
});

test('bağlı cihaz: teslim alınırsa bildirim yok, donmuşsa var', async () => {
  const a = new Client(ctx.app), b = new Client(ctx.app);
  await a.register('push_c'); await b.register('push_d');
  await b.req('PUT', '/v1/push', { endpoint: EP + '2', p256dh: b64(65), auth: b64(16) });
  sent.length = 0; let ack = true;
  const ws = new WS(`ws://127.0.0.1:${port}/v1/ws`, { headers: { origin: ORIGIN, cookie: b.cookie } });
  ws.on('message', (m) => { const x = JSON.parse(m.toString()); if (x.t === 'env' && ack) ws.send(JSON.stringify({ t: 'ack', ids: [x.e.id] })); });
  await new Promise((r) => ws.on('open', r)); await wait(100);
  await msg(a, b, { push: 'call' }); await wait(1900); assert.equal(sent.length, 0);
  ack = false; await msg(a, b, { push: 'call' }); await wait(1900); assert.equal(sent.length, 1);
  ws.close();
});

test('koşullar zorunlu, ayrıntılı bildirim, askıya alma, assetlinks', async () => {
  const a = new Client(ctx.app), b = new Client(ctx.app);
  await a.register('mod_a'); await b.register('mod_b');
  const bad = await new Client(ctx.app).req('POST', '/v1/auth/register', { username: 'kosulsuz', displayName: 'x', password: 'cok-guclu-parola-123' });
  assert.equal(bad.status, 400);
  assert.equal((await a.req('POST', '/v1/reports', { userId: b.userId, reason: 'child_safety', message: 'örnek ileti', note: 'not' })).status, 200);
  assert.equal((await ctx.db.query('SELECT message FROM reports')).rows[0].message, 'örnek ileti');
  assert.equal((await a.req('POST', '/v1/reports', { userId: b.userId, reason: 'gecersiz' })).status, 400);
  await ctx.db.query('UPDATE users SET suspended=TRUE WHERE id=$1', [b.userId]);
  assert.equal((await b.req('GET', '/v1/auth/session')).status, 401);
  assert.equal((await new Client(ctx.app).req('POST', '/v1/auth/login', { username: 'mod_b', password: 'cok-guclu-parola-123' })).status, 403);
  const al = await a.req('GET', '/.well-known/assetlinks.json');
  assert.equal(al.json[0].target.package_name, 'com.selcukyus.nexora'); assert.deepEqual(al.json[0].target.sha256_cert_fingerprints, ['AA:BB']);
});
