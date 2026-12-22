import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import * as OTPAuth from 'otpauth';
import { setup, Client, b64, fakeDevice, ORIGIN } from './helpers.js';

let ctx: Awaited<ReturnType<typeof setup>>;
let port = 0;
before(async () => { ctx = await setup(); await ctx.app.listen({ port: 0, host: '127.0.0.1' }); port = (ctx.app.server.address() as any).port; });
after(async () => { await ctx.app.close(); await ctx.db.end(); });

const newClient = () => new Client(ctx.app);
let seq = 0;
const uname = (p = 'u') => `${p}${Date.now().toString(36)}${seq++}`;

function wsConnect(c: Client, origin = ORIGIN): Promise<{ ws: WebSocket; msgs: any[]; closed: Promise<number> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/ws`, { headers: { origin, cookie: c.cookie } });
    const msgs: any[] = [];
    const closed = new Promise<number>((r) => ws.on('close', (code) => r(code)));
    ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
    ws.on('open', () => resolve({ ws, msgs, closed }));
    ws.on('error', reject);
  });
}
const waitFor = async (fn: () => boolean, ms = 3000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('zaman aşımı'); await new Promise((r) => setTimeout(r, 20)); } };

test('kayıt: geçerli kayıt, tekrar eden kullanıcı adı, zayıf parola', async () => {
  const a = newClient(); const n = uname();
  assert.equal((await a.register(n)).status, 200);
  assert.ok(a.cookie.startsWith('nx='));
  assert.equal((await newClient().register(n)).status, 409);
  assert.equal((await newClient().register(uname(), 'kisa')).status, 400);
  assert.equal((await newClient().register('../etc', 'cok-guclu-parola-123')).status, 400);
});

test('çerez: HttpOnly + SameSite=Strict', async () => {
  const c = newClient(); const r = await c.register(uname());
  const sc = String(r.res.headers['set-cookie']);
  assert.match(sc, /HttpOnly/i); assert.match(sc, /SameSite=Strict/i);
});

test('kaba kuvvet: 5 hatalı denemede hesap kilitlenir, kullanıcı adı numaralandırılamaz', async () => {
  const n = uname(); await newClient().register(n);
  const c = newClient();
  for (let i = 0; i < 5; i++) assert.equal((await c.req('POST', '/v1/auth/login', { username: n, password: 'yanlis-parola-xx' })).status, 401);
  const locked = await c.req('POST', '/v1/auth/login', { username: n, password: 'cok-guclu-parola-123' });
  assert.equal(locked.status, 429);
  const missing = await c.req('POST', '/v1/auth/login', { username: 'yok_boyle_biri', password: 'x' });
  assert.equal(missing.status, 401);
  assert.equal(missing.json.message, 'Kullanıcı adı veya parola hatalı');
});

test('CSRF ve Origin koruması', async () => {
  const c = newClient(); await c.register(uname());
  const csrf = c.csrf;
  c.csrf = '';
  assert.equal((await c.req('PATCH', '/v1/me', { about: 'x' })).status, 403);
  c.csrf = 'yanlis';
  assert.equal((await c.req('PATCH', '/v1/me', { about: 'x' })).status, 403);
  c.csrf = csrf;
  assert.equal((await c.req('PATCH', '/v1/me', { about: 'x' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await c.req('PATCH', '/v1/me', { about: 'x' })).status, 200);
});

test('yetkilendirme: oturumsuz erişim reddedilir', async () => {
  const anon = newClient();
  for (const [m, u] of [['GET', '/v1/devices'], ['GET', '/v1/keys/00000000-0000-4000-8000-000000000000'], ['GET', '/v1/media/00000000-0000-4000-8000-000000000000'], ['GET', '/v1/auth/session']]) {
    assert.equal((await anon.req(m, u)).status, 401, `${m} ${u}`);
  }
});

test('SQL enjeksiyonu: parametreli sorgular, şema doğrulaması', async () => {
  const c = newClient(); await c.register(uname());
  assert.equal((await c.req('GET', `/v1/users/by-username/${encodeURIComponent("' OR '1'='1")}`)).status, 404);
  assert.equal((await c.req('GET', `/v1/keys/${encodeURIComponent("1; DROP TABLE users;--")}`)).status, 400);
  assert.equal((await c.req('POST', '/v1/auth/login', { username: "admin'--", password: "' OR 1=1--" })).status, 401);
  const { rows } = await ctx.db.query("SELECT to_regclass('public.users') AS t");
  assert.equal(rows[0].t, 'users');
});

test('XSS: güvenlik başlıkları ve SVG avatar reddi', async () => {
  const c = newClient(); await c.register(uname());
  const r = await c.req('GET', '/v1/health');
  const csp = String(r.res.headers['content-security-policy']);
  assert.match(csp, /default-src 'self'/); assert.match(csp, /frame-ancestors 'none'/); assert.doesNotMatch(csp, /unsafe-inline/);
  assert.equal(r.res.headers['x-content-type-options'], 'nosniff');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');
  assert.equal((await c.req('PUT', '/v1/me/avatar', svg, { 'content-type': 'image/png' })).status, 415);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
  assert.equal((await c.req('PUT', '/v1/me/avatar', png, { 'content-type': 'image/png' })).status, 200);
  const av = await c.req('GET', `/v1/users/${c.userId}/avatar`);
  assert.equal(av.res.headers['content-type'], 'image/png');
  assert.match(String(av.res.headers['content-security-policy']), /sandbox/);
  // Görünen ad ham HTML olarak saklanır, yalnızca JSON olarak döner (istemci React ile kaçışlar)
  await c.req('PATCH', '/v1/me', { displayName: '<img src=x onerror=alert(1)>' });
  const me = await c.req('GET', '/v1/auth/session');
  assert.equal(me.res.headers['content-type'], 'application/json; charset=utf-8');
});

test('anahtar paketi: tek kullanımlık prekey tüketilir, kendi cihaz dışlanır', async () => {
  const a = newClient(); await a.register(uname());
  const b = newClient(); await b.register(uname());
  const k1 = await a.req('GET', `/v1/keys/${b.userId}`);
  assert.equal(k1.status, 200);
  assert.equal(k1.json.devices.length, 1);
  assert.equal(k1.json.devices[0].preKey.keyId, 1);
  const k2 = await a.req('GET', `/v1/keys/${b.userId}`);
  assert.equal(k2.json.devices[0].preKey.keyId, 2);
  const self = await a.req('GET', `/v1/keys/${a.userId}`);
  assert.equal(self.json.devices.length, 0);
});

test('mesaj: cihaz uyuşmazlığı 409/410, WebSocket teslimi, ack ve yetkisiz ack', async () => {
  const a = newClient(); await a.register(uname());
  const bDev = fakeDevice('B');
  const b = newClient(); await b.register(uname(), undefined, undefined, bDev);
  const m409 = await a.req('PUT', `/v1/messages/${b.userId}`, { messages: [{ deviceId: 9, registrationId: 1, type: 1, body: b64(40) }] });
  assert.equal(m409.status, 409); assert.deepEqual(m409.json.missingDevices, [1]); assert.deepEqual(m409.json.extraDevices, [9]);
  const m410 = await a.req('PUT', `/v1/messages/${b.userId}`, { messages: [{ deviceId: 1, registrationId: bDev.registrationId + 1, type: 1, body: b64(40) }] });
  assert.equal(m410.status, 410);

  const body = b64(60);
  assert.equal((await a.req('PUT', `/v1/messages/${b.userId}`, { messages: [{ deviceId: 1, registrationId: bDev.registrationId, type: 3, body }] })).status, 200);
  const conn = await wsConnect(b);
  await waitFor(() => conn.msgs.some((m) => m.t === 'env'));
  const env = conn.msgs.find((m) => m.t === 'env').e;
  assert.equal(env.body, body); assert.equal(env.senderId, a.userId); assert.equal(env.type, 3);

  // Başka bir kullanıcı bu zarfı ack ile silemez
  const intruder = newClient(); await intruder.register(uname());
  const iw = await wsConnect(intruder);
  iw.ws.send(JSON.stringify({ t: 'ack', ids: [env.id] }));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await ctx.db.query('SELECT 1 FROM envelopes WHERE id=$1', [env.id])).rowCount, 1);

  conn.ws.send(JSON.stringify({ t: 'ack', ids: [env.id] }));
  await waitFor(() => false, 200).catch(() => {});
  assert.equal((await ctx.db.query('SELECT 1 FROM envelopes WHERE id=$1', [env.id])).rowCount, 0);

  // Canlı bağlantıya anlık iletim
  const body2 = b64(50);
  await a.req('PUT', `/v1/messages/${b.userId}`, { messages: [{ deviceId: 1, registrationId: bDev.registrationId, type: 1, body: body2 }] });
  await waitFor(() => conn.msgs.some((m) => m.t === 'env' && m.e.body === body2));
  // Yazıyor göstergesi gibi anlık (saklanmayan) mesaj
  const body3 = b64(30);
  await a.req('PUT', `/v1/messages/${b.userId}`, { online: true, messages: [{ deviceId: 1, registrationId: bDev.registrationId, type: 1, body: body3 }] });
  await waitFor(() => conn.msgs.some((m) => m.t === 'env' && m.e.body === body3 && m.e.online));
  assert.equal((await ctx.db.query('SELECT 1 FROM envelopes WHERE body=$1', [body3])).rowCount, 0);
  conn.ws.close(); iw.ws.close();
});

test('WebSocket: oturumsuz veya yabancı kaynaklı bağlantı reddedilir', async () => {
  const anon = newClient();
  const a = await wsConnect(anon);
  assert.equal(await a.closed, 4401);
  const c = newClient(); await c.register(uname());
  const b = await wsConnect(c, 'https://evil.example');
  assert.equal(await b.closed, 4401);
});

test('engelleme: engelleyen kullanıcıya mesaj sessizce düşer', async () => {
  const a = newClient(); await a.register(uname());
  const bDev = fakeDevice();
  const b = newClient(); await b.register(uname(), undefined, undefined, bDev);
  assert.equal((await b.req('PUT', `/v1/blocks/${a.userId}`)).status, 200);
  const body = b64(40);
  assert.equal((await a.req('PUT', `/v1/messages/${b.userId}`, { messages: [{ deviceId: 1, registrationId: bDev.registrationId, type: 1, body }] })).status, 200);
  assert.equal((await ctx.db.query('SELECT 1 FROM envelopes WHERE body=$1', [body])).rowCount, 0);
  assert.equal((await b.req('POST', '/v1/reports', { userId: a.userId, reason: 'spam' })).status, 200);
});

test('2FA: TOTP etkinleştirme ve iki adımlı giriş', async () => {
  const n = uname(); const c = newClient(); await c.register(n);
  const setupRes = await c.req('POST', '/v1/me/totp/setup');
  const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(setupRes.json.secret), digits: 6, period: 30 });
  assert.equal((await c.req('POST', '/v1/me/totp/enable', { code: '000000' === totp.generate() ? '111111' : '000000' })).status, 400);
  assert.equal((await c.req('POST', '/v1/me/totp/enable', { code: totp.generate() })).status, 200);

  const d = newClient();
  const l = await d.req('POST', '/v1/auth/login', { username: n, password: 'cok-guclu-parola-123' });
  assert.equal(l.json.totpRequired, true);
  // TOTP olmadan kimlik sıfırlanamaz
  assert.equal((await d.req('POST', '/v1/auth/login/reset-identity', { pendingToken: l.json.pendingToken, identityKey: b64(33), device: fakeDevice() })).status, 401);
  assert.equal((await d.req('POST', '/v1/auth/login/totp', { pendingToken: l.json.pendingToken, code: totp.generate() })).status, 200);
  const r = await d.req('POST', '/v1/auth/login/reset-identity', { pendingToken: l.json.pendingToken, identityKey: b64(33), device: fakeDevice('Yeni') });
  assert.equal(r.status, 200);
  assert.equal(r.json.deviceId, 2);
  // Eski cihazın oturumu artık geçersiz
  assert.equal((await c.req('GET', '/v1/devices')).status, 401);
});

test('cihaz eşleştirme: QR kanalı + tek kullanımlık kod + cihaz kaldırma', async () => {
  const a = newClient(); await a.register(uname());
  const nd = newClient();
  const p = await nd.req('POST', '/v1/provisioning');
  assert.equal((await nd.req('GET', `/v1/provisioning/${p.json.id}`)).status, 204);
  const code = (await a.req('POST', '/v1/devices/link-code')).json.code;
  const ct = b64(200);
  assert.equal((await a.req('PUT', `/v1/provisioning/${p.json.id}`, { ciphertext: ct })).status, 200);
  assert.equal((await a.req('PUT', `/v1/provisioning/${p.json.id}`, { ciphertext: ct })).status, 404); // üzerine yazılamaz
  const got = await nd.req('GET', `/v1/provisioning/${p.json.id}`);
  assert.equal(got.json.ciphertext, ct);
  assert.equal((await nd.req('GET', `/v1/provisioning/${p.json.id}`)).status, 404); // tek sefer
  const link = await nd.req('POST', '/v1/devices/link', { code, device: fakeDevice('Laptop') });
  assert.equal(link.status, 200); assert.equal(link.json.userId, a.userId); assert.equal(link.json.deviceId, 2);
  assert.equal((await newClient().req('POST', '/v1/devices/link', { code, device: fakeDevice() })).status, 401); // kod tekrar kullanılamaz
  const list = await a.req('GET', '/v1/devices');
  assert.equal(list.json.devices.length, 2);
  // Gönderen kendi diğer cihazını da kapsamalı
  const m = await a.req('PUT', `/v1/messages/${a.userId}`, { messages: [{ deviceId: 1, registrationId: 1, type: 1, body: b64(10) }] });
  assert.equal(m.status, 409);
  const ws = await wsConnect(nd);
  assert.equal((await a.req('DELETE', '/v1/devices/2')).status, 200);
  assert.equal(await ws.closed, 4403);
  assert.equal((await nd.req('GET', '/v1/devices')).status, 401);
});

test('medya: yalnızca şifreli blob, oturumla erişim, kimlik doğrulamasız erişim yok', async () => {
  const a = newClient(); await a.register(uname());
  const blob = Buffer.from(b64(1000), 'base64');
  const up = await a.req('POST', '/v1/media', blob, { 'content-type': 'application/octet-stream' });
  assert.equal(up.status, 200);
  const b = newClient(); await b.register(uname());
  const dl = await b.req('GET', `/v1/media/${up.json.id}`);
  assert.equal(dl.status, 200); assert.ok(Buffer.from(dl.res.rawPayload).equals(blob));
  assert.equal(dl.res.headers['content-type'], 'application/octet-stream');
  assert.equal((await newClient().req('GET', `/v1/media/${up.json.id}`)).status, 401);
});

test('günlükler: şifreli içerik, parola ve çerezler loglara sızmaz', async () => {
  const marker = 'SIZINTI' + b64(30).replace(/[^A-Za-z0-9]/g, '');
  const a = newClient(); await a.register(uname(), 'parola-' + marker);
  const bDev = fakeDevice(); const b = newClient(); await b.register(uname(), undefined, undefined, bDev);
  await a.req('PUT', `/v1/messages/${b.userId}`, { messages: [{ deviceId: 1, registrationId: bDev.registrationId, type: 1, body: marker }] });
  await a.req('PUT', `/v1/messages/${b.userId}`, { messages: 'bozuk' as any });
  const all = ctx.logs.join('');
  assert.ok(all.length > 0);
  assert.ok(!all.includes(marker), 'işaretleyici loglarda bulundu');
  assert.ok(!all.includes(a.cookie.split('=')[1]), 'oturum çerezi loglarda');
  assert.ok(!all.includes(a.csrf), 'CSRF belirteci loglarda');
});

test('parola değişikliği diğer oturumları sonlandırır; hesap silme', async () => {
  const n = uname(); const a = newClient(); await a.register(n);
  const nd = newClient();
  const code = (await a.req('POST', '/v1/devices/link-code')).json.code;
  await nd.req('POST', '/v1/devices/link', { code, device: fakeDevice() });
  assert.equal((await a.req('POST', '/v1/me/password', { current: 'cok-guclu-parola-123', next: 'yepyeni-parola-456' })).status, 200);
  assert.equal((await nd.req('GET', '/v1/devices')).status, 401);
  assert.equal((await a.req('DELETE', '/v1/me', { password: 'yanlis' })).status, 401);
  assert.equal((await a.req('DELETE', '/v1/me', { password: 'yepyeni-parola-456' })).status, 200);
  assert.equal((await ctx.db.query('SELECT 1 FROM users WHERE username=$1', [n])).rowCount, 0);
});

test('arama ICE yapılandırması oturum ister; medya saklama süresi sınırlanır', async () => {
  assert.equal((await newClient().req('GET', '/v1/calls/ice')).status, 401);
  const a = newClient(); await a.register(uname());
  const ice = await a.req('GET', '/v1/calls/ice');
  assert.equal(ice.status, 200); assert.ok(ice.json.iceServers.length >= 1);
  const blob = Buffer.from(b64(200), 'base64');
  const up = await a.req('POST', '/v1/media?ttl=1', blob, { 'content-type': 'application/octet-stream' });
  const big = await a.req('POST', '/v1/media?ttl=9999', blob, { 'content-type': 'application/octet-stream' });
  const { rows } = await ctx.db.query('SELECT id, extract(epoch from expires_at - created_at)/86400 AS d FROM media WHERE id = ANY($1::uuid[])', [[up.json.id, big.json.id]]);
  const d = Object.fromEntries(rows.map((r: any) => [r.id, Number(r.d)]));
  assert.ok(d[up.json.id] <= 1.01); assert.ok(d[big.json.id] <= 30.01);
  assert.equal((await a.req('GET', '/v1/ping')).json.ok, true);
});
