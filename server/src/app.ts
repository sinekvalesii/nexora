import Fastify, { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import * as OTPAuth from 'otpauth';
import type { WebSocket } from 'ws';
import pg from 'pg';
import { Db, tx } from './db.js';
import { allowedEndpoint, createPusher, vapidKeys, webPushSender, type PushSender } from './push.js';
import { createScheduler } from './schedule.js';
import { iceProvider, type TurnConfig } from './turn.js';
import { burnPasswordTime, hashPassword, randomToken, safeEqual, sha256, sniffImage, verifyPassword } from './security.js';

export interface Config {
  databaseUrl: string;
  origin: string;            // ör. https://nexora.onrender.com
  cookieSecure: boolean;
  webDist?: string;          // derlenmiş istemci (tek origin dağıtımı)
  trustProxy?: boolean;
  logLevel?: string;
  logStream?: NodeJS.WritableStream;
  mediaMaxBytes?: number;
  rateLimitMax?: number;
  authRateMax?: number;
  pubsub?: 'memory' | 'postgres';   // tek örnek: memory (veritabanı boştayken uyuyabilir); çok örnek: postgres LISTEN/NOTIFY
  mediaQuotaBytes?: number;
  mediaTtlDays?: number;
  pushSender?: PushSender;         // testler için
  androidCertSha256?: string[];    // Android uygulamasının imza parmak izleri (assetlinks.json)
turn?: TurnConfig;
  adminUsernames?: string[];       // şikâyetleri uygulama içinden inceleyebilecek hesaplar
  contactEmail?: string;           // yasal sayfalarda gösterilecek adres
}

interface Auth { userId: string; deviceId: number; csrf: string; tokenHash: string }
declare module 'fastify' {
  interface FastifyRequest { auth?: Auth }
}

const ANDROID_PACKAGE = 'com.selcukyus.nexora';
const SESSION_DAYS = 30;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

// ---- Doğrulama şemaları ----
const b64 = (max: number) => z.string().min(1).max(max).regex(/^[A-Za-z0-9+/=_-]+$/);
const preKeySchema = z.object({ keyId: z.number().int().min(0).max(0xffffff), publicKey: b64(64) });
const signedPreKeySchema = z.object({ keyId: z.number().int().min(0).max(0xffffff), publicKey: b64(64), signature: b64(128) });
const deviceSchema = z.object({
  name: z.string().trim().min(1).max(64),
  registrationId: z.number().int().min(1).max(16380),
  signedPreKey: signedPreKeySchema,
  preKeys: z.array(preKeySchema).min(1).max(200),
});
const usernameSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9_.]{3,32}$/, 'Kullanıcı adı 3-32 karakter: a-z 0-9 _ .');
const passwordSchema = z.string().min(10, 'Parola en az 10 karakter olmalı').max(256);
const uuidSchema = z.string().uuid();
const tagSchema = z.string().regex(/^[\w-]{16,43}$/);

export async function buildApp(cfg: Config, db: Db): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: cfg.trustProxy ?? false,
    bodyLimit: 1024 * 1024,
    logger: {
      level: cfg.logLevel ?? 'info',
      stream: cfg.logStream,
      // Gövde hiç loglanmaz; başlıklarda çerez/CSRF gizlenir.
      redact: { paths: ['req.headers.cookie', 'req.headers["x-csrf-token"]', 'req.headers.authorization', 'res.headers["set-cookie"]'], censor: '[gizli]' },
      serializers: {
        req: (r: FastifyRequest) => ({ method: r.method, url: r.url.replace(/\/provisioning\/[^/?]+/, '/provisioning/:id'), ip: r.ip }),
      },
    },
    genReqId: () => randomUUID(),
  });

  const originUrl = new URL(cfg.origin);
  const cookieName = cfg.cookieSecure ? '__Host-nx' : 'nx';

  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'blob:', 'data:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'", `${originUrl.protocol === 'https:' ? 'wss' : 'ws'}://${originUrl.host}`],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'no-referrer' },
    hsts: cfg.cookieSecure ? { maxAge: 63072000, includeSubDomains: true } : false,
  });
  app.addHook('onSend', async (_req, reply) => { reply.header('permissions-policy', 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()'); });
  await app.register(rateLimit, { max: cfg.rateLimitMax ?? 600, timeWindow: '1 minute' });
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });

  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: cfg.mediaMaxBytes ?? 25 * 1024 * 1024 }, (_r, body, done) => done(null, body));
  for (const t of ['image/png', 'image/jpeg', 'image/webp']) {
    app.addContentTypeParser(t, { parseAs: 'buffer', bodyLimit: 512 * 1024 }, (_r, body, done) => done(null, body));
  }

  // ---- Hata yönetimi: iç ayrıntı sızdırma ----
  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: 'invalid_request', message: err.issues[0]?.message ?? 'Geçersiz istek' });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.code ?? 'error', message: err.message });
    req.log.error({ errName: err.name, errCode: err.code }, 'internal error');
    return reply.code(500).send({ error: 'internal', message: 'Sunucu hatası' });
  });

  // ---- Origin + CSRF koruması ----
  const sameOrigin = (o: string | undefined) => o === originUrl.origin;
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/v1/')) return;
    const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (unsafe && !sameOrigin(req.headers.origin)) return reply.code(403).send({ error: 'bad_origin', message: 'Geçersiz kaynak' });
    const token = req.cookies[cookieName];
    if (token) {
      const th = sha256(token);
      const { rows } = await db.query('SELECT s.user_id, s.device_id, s.csrf_token, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash=$1 AND s.expires_at > now() AND NOT u.suspended', [th]);
      if (rows[0]) {
        req.auth = { userId: rows[0].user_id, deviceId: rows[0].device_id, csrf: rows[0].csrf_token, tokenHash: th };
        // Kayan oturum: aktif cihazın oturumu süresi dolmadan uzatılır
        if (new Date(rows[0].expires_at).getTime() - Date.now() < (SESSION_DAYS / 2) * 86400_000) {
          await db.query(`UPDATE sessions SET expires_at = now() + interval '${SESSION_DAYS} days' WHERE token_hash=$1`, [th]);
          reply.setCookie(cookieName, token, { httpOnly: true, secure: cfg.cookieSecure, sameSite: 'strict', path: '/', maxAge: SESSION_DAYS * 86400 });
        }
      }
    }
    if (unsafe && req.auth) {
      const h = req.headers['x-csrf-token'];
      if (typeof h !== 'string' || !safeEqual(h, req.auth.csrf)) return reply.code(403).send({ error: 'bad_csrf', message: 'CSRF doğrulaması başarısız' });
    }
  });

  const requireAuth = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.auth) return reply.code(401).send({ error: 'unauthorized', message: 'Oturum gerekli' });
  };
  const authed = { preHandler: requireAuth };
  const strict = { config: { rateLimit: { max: cfg.authRateMax ?? 10, timeWindow: '1 minute' } } };

  async function issueSession(reply: FastifyReply, c: pg.PoolClient | Db, userId: string, deviceId: number) {
    const token = randomToken();
    const csrf = randomToken(24);
    await c.query(`INSERT INTO sessions (token_hash, user_id, device_id, csrf_token, expires_at) VALUES ($1,$2,$3,$4, now() + interval '${SESSION_DAYS} days')`,
      [sha256(token), userId, deviceId, csrf]);
    reply.setCookie(cookieName, token, { httpOnly: true, secure: cfg.cookieSecure, sameSite: 'strict', path: '/', maxAge: SESSION_DAYS * 86400 });
    return csrf;
  }

  async function insertDevice(c: pg.PoolClient, userId: string, deviceId: number, d: z.infer<typeof deviceSchema>) {
    await c.query(`INSERT INTO devices (user_id, device_id, name, registration_id, signed_prekey_id, signed_prekey, signed_prekey_sig) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [userId, deviceId, d.name, d.registrationId, d.signedPreKey.keyId, d.signedPreKey.publicKey, d.signedPreKey.signature]);
    await insertPreKeys(c, userId, deviceId, d.preKeys);
  }
  async function insertPreKeys(c: pg.PoolClient | Db, userId: string, deviceId: number, keys: z.infer<typeof preKeySchema>[]) {
    if (!keys.length) return;
    const vals: unknown[] = [];
    const ph = keys.map((k, i) => { vals.push(userId, deviceId, k.keyId, k.publicKey); const b = i * 4; return `($${b + 1},$${b + 2},$${b + 3},$${b + 4})`; });
    await c.query(`INSERT INTO prekeys (user_id, device_id, key_id, pub) VALUES ${ph.join(',')} ON CONFLICT DO NOTHING`, vals);
  }

  const publicUser = (u: any) => ({ id: u.id, username: u.username, displayName: u.display_name, about: u.about, hasAvatar: !!u.avatar_type, avatarV: u.avatar_v ?? 0, identityKey: u.identity_key });

  // ================= KİMLİK DOĞRULAMA =================
  app.post('/v1/auth/register', strict, async (req, reply) => {
    const body = z.object({
      username: usernameSchema, displayName: z.string().trim().min(1).max(48), password: passwordSchema,
      identityKey: b64(64), device: deviceSchema,
      acceptTerms: z.literal(true, { error: 'Devam etmek için Kullanım Koşulları\'nı kabul edin' }),
    }).parse(req.body);
    const exists = await db.query('SELECT 1 FROM users WHERE username=$1', [body.username]);
    if (exists.rowCount) return reply.code(409).send({ error: 'username_taken', message: 'Bu kullanıcı adı alınmış' });
    const hash = await hashPassword(body.password);
    const userId = randomUUID();
    const csrf = await tx(db, async (c) => {
      await c.query('INSERT INTO users (id, username, display_name, password_hash, identity_key, terms_accepted_at) VALUES ($1,$2,$3,$4,$5, now())', [userId, body.username, body.displayName, hash, body.identityKey]);
      await insertDevice(c, userId, 1, body.device);
      return issueSession(reply, c, userId, 1);
    }).catch((e) => { if (e.code === '23505') return null; throw e; });
    if (!csrf) return reply.code(409).send({ error: 'username_taken', message: 'Bu kullanıcı adı alınmış' });
    return { userId, deviceId: 1, csrf };
  });

  // Adım 1: parola. Başarılıysa kısa ömürlü "bekleyen giriş" belirteci döner.
  app.post('/v1/auth/login', strict, async (req, reply) => {
    const body = z.object({ username: z.string().trim().toLowerCase().max(32), password: z.string().max(256) }).parse(req.body);
    const { rows } = await db.query('SELECT id, password_hash, totp_enabled, locked_until, suspended FROM users WHERE username=$1', [body.username]);
    const u = rows[0];
    const fail = () => reply.code(401).send({ error: 'invalid_credentials', message: 'Kullanıcı adı veya parola hatalı' });
    if (!u) { await burnPasswordTime(body.password); return fail(); }
    if (u.locked_until && new Date(u.locked_until) > new Date()) return reply.code(429).send({ error: 'locked', message: 'Çok fazla hatalı deneme. Biraz sonra tekrar deneyin.' });
    if (!(await verifyPassword(u.password_hash, body.password))) {
      await db.query(`UPDATE users SET
        locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + interval '${LOCK_MINUTES} minutes' ELSE locked_until END,
        failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END WHERE id=$1`, [u.id, MAX_FAILED]);
      return fail();
    }
    if (u.suspended) return reply.code(403).send({ error: 'suspended', message: 'Bu hesap Kullanım Koşulları ihlali nedeniyle askıya alındı' });
    await db.query('UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1', [u.id]);
    const pending = randomToken();
    await db.query(`INSERT INTO pending_logins (token_hash, user_id, totp_ok, expires_at) VALUES ($1,$2,$3, now() + interval '10 minutes')`, [sha256(pending), u.id, !u.totp_enabled]);
    return { pendingToken: pending, totpRequired: u.totp_enabled };
  });

  async function loadPending(token: string) {
    const { rows } = await db.query('SELECT user_id, totp_ok FROM pending_logins WHERE token_hash=$1 AND expires_at > now()', [sha256(token)]);
    return rows[0] as { user_id: string; totp_ok: boolean } | undefined;
  }

  app.post('/v1/auth/login/totp', strict, async (req, reply) => {
    const body = z.object({ pendingToken: z.string().max(64), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const p = await loadPending(body.pendingToken);
    if (!p) return reply.code(401).send({ error: 'expired', message: 'Giriş süresi doldu' });
    const { rows } = await db.query('SELECT totp_secret FROM users WHERE id=$1', [p.user_id]);
    if (!verifyTotp(rows[0].totp_secret, body.code)) return reply.code(401).send({ error: 'invalid_code', message: 'Doğrulama kodu hatalı' });
    await db.query('UPDATE pending_logins SET totp_ok=TRUE WHERE token_hash=$1', [sha256(body.pendingToken)]);
    return { ok: true };
  });

  // Adım 2 (yeni cihazda bağlı cihaz yoksa): kimliği sıfırla. Tüm eski cihazlar kaldırılır,
  // kişilere güvenlik numarası değişikliği bildirilir.
  app.post('/v1/auth/login/reset-identity', strict, async (req, reply) => {
    const body = z.object({ pendingToken: z.string().max(64), identityKey: b64(64), device: deviceSchema }).parse(req.body);
    const p = await loadPending(body.pendingToken);
    if (!p || !p.totp_ok) return reply.code(401).send({ error: 'expired', message: 'Giriş doğrulanmadı' });
    const r = await tx(db, async (c) => {
      const { rows } = await c.query('UPDATE users SET identity_key=$2, identity_epoch=identity_epoch+1, next_device_id=next_device_id+1 WHERE id=$1 RETURNING next_device_id - 1 AS dev', [p.user_id, body.identityKey]);
      const dev = rows[0].dev as number;
      await c.query('DELETE FROM devices WHERE user_id=$1', [p.user_id]);
      await c.query('DELETE FROM link_codes WHERE user_id=$1', [p.user_id]);
      await c.query('DELETE FROM pending_logins WHERE token_hash=$1', [sha256(body.pendingToken)]);
      await insertDevice(c, p.user_id, dev, body.device);
      const csrf = await issueSession(reply, c, p.user_id, dev);
      return { userId: p.user_id, deviceId: dev, csrf };
    });
    hub.kickUser(r.userId, r.deviceId);
    return r;
  });

  app.get('/v1/auth/session', authed, async (req) => {
    const { rows } = await db.query('SELECT * FROM users WHERE id=$1', [req.auth!.userId]);
    return { userId: req.auth!.userId, deviceId: req.auth!.deviceId, csrf: req.auth!.csrf, user: { ...publicUser(rows[0]), totpEnabled: rows[0].totp_enabled, lastSeenVisibility: rows[0].last_seen_visibility, termsAccepted: !!rows[0].terms_accepted_at, admin: admins.has(rows[0].username) || undefined } };
  });

  app.post('/v1/auth/logout', authed, async (req, reply) => {
    await db.query('DELETE FROM sessions WHERE token_hash=$1', [req.auth!.tokenHash]);
    await db.query('DELETE FROM push_subs WHERE user_id=$1 AND device_id=$2', [req.auth!.userId, req.auth!.deviceId]);
    reply.clearCookie(cookieName, { path: '/' });
    return { ok: true };
  });

  // ================= CİHAZLAR & EŞLEŞTİRME =================
  app.get('/v1/devices', authed, async (req) => {
    const { rows } = await db.query('SELECT device_id, name, created_at, last_active FROM devices WHERE user_id=$1 ORDER BY device_id', [req.auth!.userId]);
    return { current: req.auth!.deviceId, devices: rows.map((d) => ({ deviceId: d.device_id, name: d.name, createdAt: d.created_at, lastActive: d.last_active })) };
  });

  app.delete('/v1/devices/:id', authed, async (req, reply) => {
    const id = z.coerce.number().int().min(1).parse((req.params as any).id);
    const r = await db.query('DELETE FROM devices WHERE user_id=$1 AND device_id=$2', [req.auth!.userId, id]);
    if (!r.rowCount) return reply.code(404).send({ error: 'not_found', message: 'Cihaz bulunamadı' });
    hub.kickDevice(req.auth!.userId, id);
    if (id === req.auth!.deviceId) reply.clearCookie(cookieName, { path: '/' });
    return { ok: true };
  });

  // Yeni cihaz: geçici eşleştirme kanalı açar (QR içinde id + geçici açık anahtar gösterilir)
  app.post('/v1/provisioning', strict, async () => {
    const id = randomToken(16);
    await db.query(`INSERT INTO provisioning (id, expires_at) VALUES ($1, now() + interval '10 minutes')`, [id]);
    await db.query('DELETE FROM provisioning WHERE expires_at < now()');
    return { id };
  });
  // Birincil cihaz: şifreli eşleştirme paketini bırakır
  app.put('/v1/provisioning/:id', authed, async (req, reply) => {
    const id = z.string().max(64).parse((req.params as any).id);
    const body = z.object({ ciphertext: b64(8192) }).parse(req.body);
    const r = await db.query('UPDATE provisioning SET ciphertext=$2 WHERE id=$1 AND ciphertext IS NULL AND expires_at > now()', [id, body.ciphertext]);
    if (!r.rowCount) return reply.code(404).send({ error: 'not_found', message: 'Eşleştirme kodu geçersiz veya süresi dolmuş' });
    return { ok: true };
  });
  // Yeni cihaz: paketi bir kez alır (sonra silinir)
  app.get('/v1/provisioning/:id', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const id = z.string().max(64).parse((req.params as any).id);
    const { rows } = await db.query('SELECT ciphertext FROM provisioning WHERE id=$1 AND expires_at > now()', [id]);
    if (!rows[0]) return reply.code(404).send({ error: 'not_found', message: 'Süresi doldu' });
    if (!rows[0].ciphertext) return reply.code(204).send();
    await db.query('DELETE FROM provisioning WHERE id=$1', [id]);
    return { ciphertext: rows[0].ciphertext };
  });
  app.post('/v1/devices/link-code', authed, async (req) => {
    const code = randomToken(24);
    const { rows } = await db.query('SELECT identity_epoch FROM users WHERE id=$1', [req.auth!.userId]);
    await db.query(`INSERT INTO link_codes (code_hash, user_id, identity_epoch, expires_at) VALUES ($1,$2,$3, now() + interval '10 minutes')`, [sha256(code), req.auth!.userId, rows[0].identity_epoch]);
    return { code };
  });
  app.post('/v1/devices/link', strict, async (req, reply) => {
    const body = z.object({ code: z.string().max(64), device: deviceSchema }).parse(req.body);
    const r = await tx(db, async (c) => {
      const { rows } = await c.query(`DELETE FROM link_codes l USING users u WHERE l.code_hash=$1 AND l.expires_at > now() AND u.id=l.user_id AND u.identity_epoch=l.identity_epoch RETURNING l.user_id`, [sha256(body.code)]);
      if (!rows[0]) return null;
      const userId = rows[0].user_id;
      const { rows: d } = await c.query('UPDATE users SET next_device_id=next_device_id+1 WHERE id=$1 RETURNING next_device_id - 1 AS dev', [userId]);
      const count = await c.query('SELECT count(*)::int AS n FROM devices WHERE user_id=$1', [userId]);
      if (count.rows[0].n >= 6) return 'limit';
      await insertDevice(c, userId, d[0].dev, body.device);
      const csrf = await issueSession(reply, c, userId, d[0].dev);
      return { userId, deviceId: d[0].dev as number, csrf };
    });
    if (r === 'limit') return reply.code(409).send({ error: 'device_limit', message: 'En fazla 6 cihaz bağlanabilir' });
    if (!r) return reply.code(401).send({ error: 'invalid_code', message: 'Eşleştirme kodu geçersiz' });
    return r;
  });

  // ================= ANAHTARLAR =================
  app.get('/v1/keys/:userId', authed, async (req, reply) => {
    const userId = uuidSchema.parse((req.params as any).userId);
    const dev = (req.query as any).device ? z.coerce.number().int().parse((req.query as any).device) : null;
    const { rows: u } = await db.query('SELECT identity_key FROM users WHERE id=$1', [userId]);
    if (!u[0]) return reply.code(404).send({ error: 'not_found', message: 'Kullanıcı bulunamadı' });
    const { rows: devs } = await db.query('SELECT device_id, registration_id, signed_prekey_id, signed_prekey, signed_prekey_sig FROM devices WHERE user_id=$1 AND ($2::int IS NULL OR device_id=$2) ORDER BY device_id', [userId, dev]);
    const out = [];
    for (const d of devs) {
      if (userId === req.auth!.userId && d.device_id === req.auth!.deviceId) continue;
      const { rows: pk } = await db.query(`DELETE FROM prekeys WHERE ctid = (SELECT ctid FROM prekeys WHERE user_id=$1 AND device_id=$2 ORDER BY key_id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING key_id, pub`, [userId, d.device_id]);
      out.push({
        deviceId: d.device_id, registrationId: d.registration_id,
        signedPreKey: { keyId: d.signed_prekey_id, publicKey: d.signed_prekey, signature: d.signed_prekey_sig },
        preKey: pk[0] ? { keyId: pk[0].key_id, publicKey: pk[0].pub } : null,
      });
    }
    return { identityKey: u[0].identity_key, devices: out };
  });
  app.get('/v1/keys/count', authed, async (req) => {
    const { rows } = await db.query('SELECT count(*)::int AS n FROM prekeys WHERE user_id=$1 AND device_id=$2', [req.auth!.userId, req.auth!.deviceId]);
    return { count: rows[0].n };
  });
  app.put('/v1/keys', authed, async (req) => {
    const body = z.object({ preKeys: z.array(preKeySchema).max(200), signedPreKey: signedPreKeySchema.optional() }).parse(req.body);
    await insertPreKeys(db, req.auth!.userId, req.auth!.deviceId, body.preKeys);
    if (body.signedPreKey) await db.query('UPDATE devices SET signed_prekey_id=$3, signed_prekey=$4, signed_prekey_sig=$5 WHERE user_id=$1 AND device_id=$2',
      [req.auth!.userId, req.auth!.deviceId, body.signedPreKey.keyId, body.signedPreKey.publicKey, body.signedPreKey.signature]);
    return { ok: true };
  });

  // ================= MESAJLAR (yalnızca şifreli zarflar) =================
  const sendSchema = z.object({
    online: z.boolean().optional(),
    pushTag: tagSchema.optional(),              // sohbetin alıcıya özel, geri çevrilemez etiketi: alıcı sohbeti sessize aldıysa uyandırılmaz
    push: z.enum(['msg', 'call']).optional(),   // uygulama kapalıysa uyandırma ipucu (içerik taşımaz)
    messages: z.array(z.object({ deviceId: z.number().int().min(1), registrationId: z.number().int(), type: z.union([z.literal(1), z.literal(3)]), body: b64(300_000) })).min(0).max(8),
  });
  app.put('/v1/messages/:userId', { ...authed, config: { rateLimit: { max: 300, timeWindow: '1 minute' } } }, async (req, reply) => {
    const to = uuidSchema.parse((req.params as any).userId);
    const body = sendSchema.parse(req.body);
    const me = req.auth!;
    const { rows: devs } = await db.query('SELECT device_id, registration_id FROM devices WHERE user_id=$1', [to]);
    if (!devs.length && to !== me.userId) return reply.code(404).send({ error: 'not_found', message: 'Kullanıcı bulunamadı' });
    const expected = new Map<number, number>(devs.filter((d) => !(to === me.userId && d.device_id === me.deviceId)).map((d) => [d.device_id, d.registration_id]));
    const given = new Set(body.messages.map((m) => m.deviceId));
    const missing = [...expected.keys()].filter((d) => !given.has(d));
    const extra = [...given].filter((d) => !expected.has(d));
    if (missing.length || extra.length) return reply.code(409).send({ error: 'mismatched_devices', missingDevices: missing, extraDevices: extra });
    if (!body.messages.length) return { ok: true };
    const stale = body.messages.filter((m) => expected.get(m.deviceId) !== m.registrationId).map((m) => m.deviceId);
    if (stale.length) return reply.code(410).send({ error: 'stale_devices', staleDevices: stale });

    // Engellenmişse sessizce düşür (gönderene engellendiği bilgisi sızdırılmaz)
    if (to !== me.userId) {
      const b = await db.query('SELECT 1 FROM blocks WHERE user_id=$1 AND blocked_id=$2', [to, me.userId]);
      if (b.rowCount) return { ok: true };
    }
    if (body.online) {
      if (body.messages.some((m) => m.body.length > 6000)) return reply.code(413).send({ error: 'too_large', message: 'Anlık mesaj çok büyük' });
      for (const m of body.messages) hub.publish(to, m.deviceId, { id: 0, senderId: me.userId, senderDevice: me.deviceId, type: m.type, body: m.body, ts: Date.now(), online: true });
      return { ok: true };
    }
    const vals: unknown[] = []; const ph: string[] = [];
    body.messages.forEach((m, i) => { const b = i * 6; vals.push(to, m.deviceId, me.userId, me.deviceId, m.type, m.body); ph.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6})`); });
    const ins = await db.query(`INSERT INTO envelopes (recipient_id, recipient_dev, sender_id, sender_dev, type, body) VALUES ${ph.join(',')} RETURNING id, recipient_dev, extract(epoch from server_ts)*1000 AS ts`, vals);
    for (const r of ins.rows) { hub.notifyQueued(to, r.recipient_dev); if (body.push) pusher.queued(to, r.recipient_dev, Number(r.id), body.push, body.pushTag); }
    return { ok: true, serverTs: Number(ins.rows[0].ts) };
  });

  // ================= ZAMANLANMIŞ MESAJ ANAHTARLARI =================
  const scheduler = createScheduler(db, (u, d, id, push, tag) => { hub.notifyQueued(u, d); if (push) pusher.queued(u, d, id, 'msg', tag); });
  app.addHook('onReady', async () => { await scheduler.boot(); });
  app.addHook('onClose', async () => scheduler.close());
  const schedId = z.string().regex(/^[\w-]{8,64}$/);
  app.put('/v1/scheduled/:id', authed, async (req, reply) => {
    const id = schedId.parse((req.params as any).id);
    const b = z.object({ recipients: z.array(uuidSchema).max(256), key: b64(64), deliverAt: z.number().int(), push: z.boolean().default(true), tags: z.record(uuidSchema, tagSchema).optional() }).parse(req.body);
    if (b.deliverAt < Date.now() - 60_000 || b.deliverAt > Date.now() + 366 * 86400_000) return reply.code(400).send({ error: 'bad_time', message: 'Zaman en fazla bir yıl sonrası olabilir' });
    const n = await db.query('SELECT count(*)::int AS n FROM scheduled WHERE sender_id=$1', [req.auth!.userId]);
    if (n.rows[0].n >= 100) return reply.code(409).send({ error: 'limit', message: 'En fazla 100 zamanlanmış mesajınız olabilir' });
    const r = await db.query(`INSERT INTO scheduled (id, sender_id, recipients, key, push, tags, deliver_at) VALUES ($1,$2,$3,$4,$5,$6, to_timestamp($7/1000.0)) ON CONFLICT DO NOTHING`,
      [id, req.auth!.userId, b.recipients, b.key, b.push, b.tags ? JSON.stringify(b.tags) : null, b.deliverAt]);
    if (!r.rowCount) return reply.code(409).send({ error: 'exists', message: 'Bu mesaj zaten zamanlanmış' });
    scheduler.arm(b.deliverAt);
    return { ok: true };
  });
  // Anahtar silinince alıcıdaki kilitli metin bir daha açılamaz
  app.delete('/v1/scheduled/:id', authed, async (req, reply) => {
    const r = await db.query('DELETE FROM scheduled WHERE id=$1 AND sender_id=$2', [schedId.parse((req.params as any).id), req.auth!.userId]);
    if (!r.rowCount) return reply.code(404).send({ error: 'not_found', message: 'Bu mesaj gönderilmiş veya iptal edilmiş' });
    return { ok: true };
  });

  // ================= MEDYA (istemcide şifreli) =================
  app.post('/v1/media', { ...authed, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length < 28) return reply.code(400).send({ error: 'invalid_media', message: 'Geçersiz dosya' });
    const { rows } = await db.query('SELECT COALESCE(SUM(size),0)::bigint AS s FROM media WHERE owner_id=$1 AND expires_at > now()', [req.auth!.userId]);
    if (Number(rows[0].s) + buf.length > (cfg.mediaQuotaBytes ?? 100 * 1024 * 1024)) return reply.code(413).send({ error: 'quota', message: 'Depolama kotası doldu' });
    const id = randomUUID();
    await db.query(`INSERT INTO media (id, owner_id, size, data, expires_at) VALUES ($1,$2,$3,$4, now() + make_interval(days => $5))`, [id, req.auth!.userId, buf.length, buf, Math.min(cfg.mediaTtlDays ?? 30, Math.max(1, Number((req.query as any).ttl) || (cfg.mediaTtlDays ?? 30)))]);
    return { id };
  });
  app.get('/v1/media/:id', authed, async (req, reply) => {
    const id = uuidSchema.parse((req.params as any).id);
    const { rows } = await db.query('SELECT data FROM media WHERE id=$1 AND expires_at > now()', [id]);
    if (!rows[0]) return reply.code(404).send({ error: 'not_found', message: 'Dosya bulunamadı veya süresi doldu' });
    reply.header('content-type', 'application/octet-stream').header('content-disposition', 'attachment').header('cache-control', 'private, max-age=86400');
    return reply.send(rows[0].data);
  });

  // ================= PROFİL & KULLANICILAR =================
  app.get('/v1/users/by-username/:u', authed, async (req, reply) => {
    const u = usernameSchema.safeParse((req.params as any).u);
    if (!u.success) return reply.code(404).send({ error: 'not_found', message: 'Kullanıcı bulunamadı' });
    const { rows } = await db.query('SELECT * FROM users WHERE username=$1', [u.data]);
    if (!rows[0]) return reply.code(404).send({ error: 'not_found', message: 'Kullanıcı bulunamadı' });
    return publicUser(rows[0]);
  });
  app.get('/v1/users/:id', authed, async (req, reply) => {
    const id = uuidSchema.parse((req.params as any).id);
    const { rows } = await db.query('SELECT * FROM users WHERE id=$1', [id]);
    if (!rows[0]) return reply.code(404).send({ error: 'not_found', message: 'Kullanıcı bulunamadı' });
    return publicUser(rows[0]);
  });
  app.get('/v1/users/:id/avatar', authed, async (req, reply) => {
    const id = uuidSchema.parse((req.params as any).id);
    const { rows } = await db.query('SELECT avatar, avatar_type FROM users WHERE id=$1', [id]);
    if (!rows[0]?.avatar) return reply.code(404).send({ error: 'not_found', message: 'Fotoğraf yok' });
    reply.header('content-type', rows[0].avatar_type).header('cache-control', 'private, max-age=31536000, immutable').header('content-security-policy', "default-src 'none'; sandbox");
    return reply.send(rows[0].avatar);
  });
  app.patch('/v1/me', authed, async (req) => {
    const body = z.object({ displayName: z.string().trim().min(1).max(48).optional(), about: z.string().trim().max(140).optional(), lastSeenVisibility: z.enum(['everyone', 'nobody']).optional() }).parse(req.body);
    await db.query('UPDATE users SET display_name=COALESCE($2,display_name), about=COALESCE($3,about), last_seen_visibility=COALESCE($4,last_seen_visibility) WHERE id=$1',
      [req.auth!.userId, body.displayName ?? null, body.about ?? null, body.lastSeenVisibility ?? null]);
    return { ok: true };
  });
  app.put('/v1/me/avatar', authed, async (req, reply) => {
    const buf = req.body as Buffer;
    const type = Buffer.isBuffer(buf) ? sniffImage(buf) : null;
    if (!type) return reply.code(415).send({ error: 'unsupported', message: 'Yalnızca PNG, JPEG veya WEBP' });
    await db.query('UPDATE users SET avatar=$2, avatar_type=$3, avatar_v=avatar_v+1 WHERE id=$1', [req.auth!.userId, buf, type]);
    return { ok: true };
  });
  app.delete('/v1/me/avatar', authed, async (req) => {
    await db.query('UPDATE users SET avatar=NULL, avatar_type=NULL, avatar_v=avatar_v+1 WHERE id=$1', [req.auth!.userId]);
    return { ok: true };
  });
  app.post('/v1/me/password', { ...authed, ...strict }, async (req, reply) => {
    const body = z.object({ current: z.string().max(256), next: passwordSchema }).parse(req.body);
    const { rows } = await db.query('SELECT password_hash FROM users WHERE id=$1', [req.auth!.userId]);
    if (!(await verifyPassword(rows[0].password_hash, body.current))) return reply.code(401).send({ error: 'invalid_credentials', message: 'Mevcut parola hatalı' });
    await db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [req.auth!.userId, await hashPassword(body.next)]);
    // Diğer tüm oturumları sonlandır
    await db.query('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [req.auth!.userId, req.auth!.tokenHash]);
    return { ok: true };
  });
  app.delete('/v1/me', { ...authed, ...strict }, async (req, reply) => {
    const body = z.object({ password: z.string().max(256) }).parse(req.body);
    const { rows } = await db.query('SELECT password_hash FROM users WHERE id=$1', [req.auth!.userId]);
    if (!(await verifyPassword(rows[0].password_hash, body.password))) return reply.code(401).send({ error: 'invalid_credentials', message: 'Parola hatalı' });
    await db.query('DELETE FROM envelopes WHERE sender_id=$1', [req.auth!.userId]);
    await db.query('DELETE FROM users WHERE id=$1', [req.auth!.userId]);
    hub.kickUser(req.auth!.userId, -1);
    reply.clearCookie(cookieName, { path: '/' });
    return { ok: true };
  });

  // ---- İki aşamalı doğrulama (TOTP, RFC 6238) ----
  const totpFor = (secret: string) => new OTPAuth.TOTP({ issuer: 'Nexora', algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) });
  const verifyTotp = (secret: string | null, code: string) => !!secret && totpFor(secret).validate({ token: code, window: 1 }) !== null;
  app.post('/v1/me/totp/setup', authed, async (req) => {
    const secret = new OTPAuth.Secret({ size: 20 }).base32;
    await db.query('UPDATE users SET totp_secret=$2 WHERE id=$1 AND totp_enabled=FALSE', [req.auth!.userId, secret]);
    const { rows } = await db.query('SELECT username FROM users WHERE id=$1', [req.auth!.userId]);
    const t = totpFor(secret); t.label = rows[0].username;
    return { secret, uri: t.toString() };
  });
  app.post('/v1/me/totp/enable', { ...authed, ...strict }, async (req, reply) => {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const { rows } = await db.query('SELECT totp_secret FROM users WHERE id=$1', [req.auth!.userId]);
    if (!verifyTotp(rows[0].totp_secret, code)) return reply.code(400).send({ error: 'invalid_code', message: 'Kod hatalı' });
    await db.query('UPDATE users SET totp_enabled=TRUE WHERE id=$1', [req.auth!.userId]);
    return { ok: true };
  });
  app.post('/v1/me/totp/disable', { ...authed, ...strict }, async (req, reply) => {
    const { password } = z.object({ password: z.string().max(256) }).parse(req.body);
    const { rows } = await db.query('SELECT password_hash FROM users WHERE id=$1', [req.auth!.userId]);
    if (!(await verifyPassword(rows[0].password_hash, password))) return reply.code(401).send({ error: 'invalid_credentials', message: 'Parola hatalı' });
    await db.query('UPDATE users SET totp_enabled=FALSE, totp_secret=NULL WHERE id=$1', [req.auth!.userId]);
    return { ok: true };
  });

  // ---- Engelleme & bildirme ----
  app.get('/v1/blocks', authed, async (req) => {
    const { rows } = await db.query('SELECT blocked_id FROM blocks WHERE user_id=$1', [req.auth!.userId]);
    return { blocked: rows.map((r) => r.blocked_id) };
  });
  app.put('/v1/blocks/:id', authed, async (req, reply) => {
    const id = uuidSchema.parse((req.params as any).id);
    if (id === req.auth!.userId) return reply.code(400).send({ error: 'invalid', message: 'Kendinizi engelleyemezsiniz' });
    await db.query('INSERT INTO blocks (user_id, blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.auth!.userId, id]).catch(() => { throw Object.assign(new Error('Kullanıcı bulunamadı'), { statusCode: 404 }); });
    return { ok: true };
  });
  app.delete('/v1/blocks/:id', authed, async (req) => {
    const id = uuidSchema.parse((req.params as any).id);
    await db.query('DELETE FROM blocks WHERE user_id=$1 AND blocked_id=$2', [req.auth!.userId, id]);
    return { ok: true };
  });
  app.post('/v1/reports', { ...authed, ...strict }, async (req) => {
    // message: yalnızca bildiren kişi açıkça seçerse gönderilir (E2EE nedeniyle sunucu içeriği başka türlü göremez)
    const body = z.object({
      userId: uuidSchema, reason: z.enum(['spam', 'abuse', 'sexual', 'child_safety', 'impersonation', 'illegal', 'other']),
      message: z.string().trim().max(4000).optional(), note: z.string().trim().max(1000).optional(),
    }).parse(req.body);
    await db.query('INSERT INTO reports (reporter_id, reported_id, reason, message, note) VALUES ($1,$2,$3,$4,$5)', [req.auth!.userId, body.userId, body.reason, body.message || null, body.note || null])
      .catch(() => { throw Object.assign(new Error('Kullanıcı bulunamadı'), { statusCode: 404 }); });
    req.log.warn({ reason: body.reason }, 'yeni kullanıcı bildirimi');
    return { ok: true };
  });
  app.post('/v1/me/accept-terms', authed, async (req) => {
    await db.query('UPDATE users SET terms_accepted_at = COALESCE(terms_accepted_at, now()) WHERE id=$1', [req.auth!.userId]);
    return { ok: true };
  });

  // ================= PUSH BİLDİRİMLERİ =================
  const vapid = await vapidKeys(db);
  const pusher = createPusher(db, cfg.pushSender ?? webPushSender(cfg.origin.startsWith('https') ? cfg.origin : 'https://example.org', vapid), (u, d) => hub.connected(u, d));
  app.addHook('onClose', async () => pusher.close());
  app.get('/v1/push/key', authed, async () => ({ publicKey: vapid.publicKey }));
  app.put('/v1/push', authed, async (req, reply) => {
    const b = z.object({ endpoint: z.string().max(1000), p256dh: b64(200), auth: b64(100) }).parse(req.body);
    if (!allowedEndpoint(b.endpoint)) return reply.code(400).send({ error: 'bad_endpoint', message: 'Desteklenmeyen bildirim servisi' });
    // Aynı tarayıcı aboneliği yalnızca son hesaba/cihaza bağlı kalır
    await db.query('DELETE FROM push_subs WHERE endpoint=$1', [b.endpoint]);
    await db.query(`INSERT INTO push_subs (user_id, device_id, endpoint, p256dh, auth) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (user_id, device_id) DO UPDATE SET endpoint=$3, p256dh=$4, auth=$5, created_at=now()`, [req.auth!.userId, req.auth!.deviceId, b.endpoint, b.p256dh, b.auth]);
    return { ok: true };
  });
  app.put('/v1/push/mutes', authed, async (req) => {
    const { mutes } = z.object({ mutes: z.array(z.object({ tag: tagSchema, until: z.number().int().optional() })).max(1000) }).parse(req.body);
    const me = req.auth!;
    await tx(db, async (c) => {
      await c.query('DELETE FROM push_mutes WHERE user_id=$1 AND device_id=$2', [me.userId, me.deviceId]);
      if (mutes.length) await c.query(`INSERT INTO push_mutes (user_id, device_id, tag, until) SELECT $1, $2, x.tag, to_timestamp(x.until/1000.0) FROM jsonb_to_recordset($3::jsonb) AS x(tag text, until float8) ON CONFLICT DO NOTHING`, [me.userId, me.deviceId, JSON.stringify(mutes)]);
    });
    return { ok: true };
  });
  app.delete('/v1/push', authed, async (req) => {
    await db.query('DELETE FROM push_subs WHERE user_id=$1 AND device_id=$2', [req.auth!.userId, req.auth!.deviceId]);
    return { ok: true };
  });

  // WebRTC için STUN/TURN sunucuları. Ücretsiz STUN varsayılan; TURN isteğe bağlı (ICE_SERVERS ortam değişkeni, JSON)
  const ice = iceProvider(cfg.turn ?? {});
  app.get('/v1/calls/ice', authed, async (req) => ({ iceServers: await ice.get((m) => req.log.warn({ m }, 'TURN alınamadı')), relay: ice.relay }));

  // ================= YÖNETİM (şikâyet inceleme) =================
  const admins = new Set((cfg.adminUsernames ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean));
  const isAdmin = async (id: string) => admins.size > 0 && admins.has((await db.query('SELECT username FROM users WHERE id=$1', [id])).rows[0]?.username);
  const adminOnly = { preHandler: [requireAuth, async (req: FastifyRequest, reply: FastifyReply) => { if (!(await isAdmin(req.auth!.userId))) return reply.code(404).send({ error: 'not_found', message: 'Bulunamadı' }); }] };
  app.get('/v1/admin/reports', adminOnly, async () => {
    const { rows } = await db.query(`SELECT r.id, r.reason, r.message, r.note, r.created_at, r.resolution, u.id AS uid, u.username, u.display_name, u.suspended,
        (SELECT count(DISTINCT reporter_id)::int FROM reports x WHERE x.reported_id = u.id) AS reporters
      FROM reports r JOIN users u ON u.id = r.reported_id
      ORDER BY (r.resolved_at IS NULL) DESC, (r.reason = 'child_safety') DESC, r.created_at DESC LIMIT 200`);
    return { reports: rows.map((r) => ({ id: Number(r.id), reason: r.reason, message: r.message, note: r.note, createdAt: r.created_at, resolution: r.resolution, reporters: r.reporters, user: { id: r.uid, username: r.username, displayName: r.display_name, suspended: r.suspended } })) };
  });
  app.post('/v1/admin/reports/:id', adminOnly, async (req, reply) => {
    const id = z.coerce.number().int().parse((req.params as any).id);
    const { action } = z.object({ action: z.enum(['dismiss', 'suspend', 'restore']) }).parse(req.body);
    const { rows } = await db.query('SELECT reported_id FROM reports WHERE id=$1', [id]);
    if (!rows[0]) return reply.code(404).send({ error: 'not_found', message: 'Bildirim bulunamadı' });
    const uid = rows[0].reported_id as string;
    if (action === 'suspend' && await isAdmin(uid)) return reply.code(400).send({ error: 'admin', message: 'Yönetici hesabı askıya alınamaz' });
    if (action !== 'dismiss') await db.query('UPDATE users SET suspended=$2 WHERE id=$1', [uid, action === 'suspend']);
    if (action === 'suspend') { await db.query('DELETE FROM sessions WHERE user_id=$1', [uid]); await db.query('DELETE FROM push_subs WHERE user_id=$1', [uid]); hub.kickUser(uid, -1); }
    await db.query('UPDATE reports SET resolved_at=now(), resolution=$2 WHERE id=$1', [id, action]);
    req.log.warn({ action, report: id }, 'yönetici işlemi');
    return { ok: true };
  });
  app.get('/v1/health', async () => { await db.query('SELECT 1'); return { ok: true }; });
  // Veritabanına dokunmayan hafif uyanık tutma ucu (Neon'u gereksiz yere uyandırmaz)
  app.get('/v1/ping', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (_req, reply) => { reply.header('cache-control', 'no-store'); return { ok: true }; });

  // ================= WEBSOCKET =================
  const hub = createHub(db, app, cfg.pubsub ?? 'memory');
  app.get('/v1/ws', { websocket: true }, (socket: WebSocket, req) => {
    if (!sameOrigin(req.headers.origin) || !req.auth) { socket.close(4401, 'unauthorized'); return; }
    hub.attach(socket, req.auth.userId, req.auth.deviceId);
  });

  // ---- Android uygulaması ile site arasındaki güven bağı (Digital Asset Links) ----
  app.get('/.well-known/assetlinks.json', async (_req, reply) => {
    reply.header('cache-control', 'public, max-age=300').type('application/json');
    return JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: cfg.androidCertSha256 ?? [] } }]);
  });

  // ---- Tek origin: derlenmiş istemciyi sun ----
  if (cfg.webDist && existsSync(cfg.webDist)) {
    await app.register(fastifyStatic, { root: cfg.webDist, wildcard: true, preCompressed: true, setHeaders: (res, path) => {
      if (/\/assets\//.test(path)) res.header('cache-control', 'public, max-age=31536000, immutable');
      else res.header('cache-control', 'no-cache');
    } });
    for (const p of ['gizlilik', 'kosullar', 'cocuk-guvenligi', 'hesap-silme']) {
      const file = join(cfg.webDist, 'yasal', `${p}.html`); if (!existsSync(file)) continue;
      const mail = cfg.contactEmail && /^[^\s<>"'&]+@[^\s<>"'&]+$/.test(cfg.contactEmail) ? cfg.contactEmail : null;
      const html = readFileSync(file, 'utf8').replace(/<!--c-->[\s\S]*?<!--\/c-->/g, (m) => (mail ? `<a href="mailto:${mail}">${mail}</a>` : m));
      app.get(`/${p}`, (_r, reply) => reply.header('cache-control', 'no-cache').type('text/html; charset=utf-8').send(html));
    }
    app.get('/u/:name', (_r, reply) => reply.header('cache-control', 'no-cache').sendFile('index.html')); // profil bağlantısı (kullanıcı adında nokta olabilir)
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/v1/') || req.method !== 'GET' || /\.[a-z0-9]+(\?|$)/i.test(req.url)) return reply.code(404).send({ error: 'not_found', message: 'Bulunamadı' });
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
    });
  }

  // ---- Bakım: süresi dolan veriler ----
  const cleanup = setInterval(() => {
    db.query(`DELETE FROM envelopes WHERE server_ts < now() - interval '30 days'`).catch(() => {});
    db.query(`DELETE FROM media WHERE expires_at < now()`).catch(() => {});
    db.query(`DELETE FROM sessions WHERE expires_at < now()`).catch(() => {});
    db.query(`DELETE FROM pending_logins WHERE expires_at < now()`).catch(() => {});
    db.query(`DELETE FROM link_codes WHERE expires_at < now()`).catch(() => {});
  }, 3600_000);
  app.addHook('onClose', async () => { clearInterval(cleanup); await hub.close(); });

  return app;
}

// ================= Gerçek zamanlı dağıtım merkezi =================
// Birden fazla sunucu örneği için PostgreSQL LISTEN/NOTIFY kullanılır (ek ücretli servis gerekmez).
interface PushEnvelope { id: number; senderId: string; senderDevice: number; type: number; body: string; ts: number; online?: boolean }

function createHub(db: Db, app: FastifyInstance, mode: 'memory' | 'postgres') {
  const sockets = new Map<string, Set<WebSocket>>();     // "user:dev" -> soketler
  const presenceSubs = new Map<WebSocket, Set<string>>();
  const flushing = new Set<string>();
  const pending = new Set<string>();                    // flush sırasında gelen yeni bildirim
  const lastPushed = new WeakMap<WebSocket, number>();  // aynı zarfın aynı sokete tekrar gönderilmesini önler
  let listener: pg.PoolClient | null = null;
  let closed = false;

  const key = (u: string, d: number) => `${u}:${d}`;
  const send = (ws: WebSocket, msg: unknown) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };

  const dispatch = (channel: string, p: any) => {
    if (channel === 'nx_env') void flush(p.u, p.d);
    else if (channel === 'nx_online') deliverLocal(p.u, p.d, p.e);
    else if (channel === 'nx_presence') localPresence(p.u, p.online, p.lastSeen);
    else if (channel === 'nx_kick') localKick(p.u, p.d, p.except);
  };
  if (mode === 'postgres') (async () => {
    try {
      listener = await db.connect();
      await listener.query('LISTEN nx_env; LISTEN nx_online; LISTEN nx_presence; LISTEN nx_kick');
      listener.on('notification', (n) => { try { dispatch(n.channel, JSON.parse(n.payload ?? '{}')); } catch { /* yoksay */ } });
    } catch { app.log.error('LISTEN bağlantısı kurulamadı'); }
  })();

  const notify = (ch: string, payload: unknown) => {
    if (mode === 'memory') { queueMicrotask(() => dispatch(ch, payload)); return Promise.resolve(); }
    return db.query('SELECT pg_notify($1, $2)', [ch, JSON.stringify(payload)]).catch(() => {});
  };

  function deliverLocal(u: string, d: number, e: PushEnvelope) {
    for (const ws of sockets.get(key(u, d)) ?? []) send(ws, { t: 'env', e });
  }

  async function flush(u: string, d: number) {
    const k = key(u, d);
    if (!sockets.get(k)?.size) return;
    if (flushing.has(k)) { pending.add(k); return; }
    flushing.add(k);
    try {
      do {
        pending.delete(k);
        for (const ws of [...(sockets.get(k) ?? [])]) {
          const after = lastPushed.get(ws) ?? 0;
          const { rows } = await db.query(`SELECT id, sender_id, sender_dev, type, body, extract(epoch from server_ts)*1000 AS ts FROM envelopes WHERE recipient_id=$1 AND recipient_dev=$2 AND id > $3 ORDER BY id LIMIT 500`, [u, d, after]);
          for (const r of rows) send(ws, { t: 'env', e: { id: Number(r.id), senderId: r.sender_id, senderDevice: r.sender_dev, type: r.type, body: r.body, ts: Number(r.ts) } });
          if (rows.length) lastPushed.set(ws, Number(rows[rows.length - 1].id));
          if (rows.length === 500) pending.add(k);
          send(ws, { t: 'queue-empty' });
        }
      } while (pending.has(k));
    } finally { flushing.delete(k); }
  }

  async function presenceOf(userIds: string[]) {
    if (!userIds.length) return [];
    const { rows } = await db.query('SELECT id, last_seen, last_seen_visibility FROM users WHERE id = ANY($1::uuid[])', [userIds]);
    return rows.map((r) => {
      const visible = r.last_seen_visibility === 'everyone';
      const online = visible && [...sockets.keys()].some((k) => k.startsWith(r.id + ':'));
      return { userId: r.id, online: visible ? online : null, lastSeen: visible && r.last_seen ? new Date(r.last_seen).getTime() : null };
    });
  }

  function localPresence(u: string, online: boolean | null, lastSeen: number | null) {
    for (const [ws, subs] of presenceSubs) if (subs.has(u)) send(ws, { t: 'presence', list: [{ userId: u, online, lastSeen }] });
  }

  async function broadcastPresence(u: string) {
    const [p] = await presenceOf([u]);
    if (p) notify('nx_presence', { u, online: p.online, lastSeen: p.lastSeen });
  }

  function localKick(u: string, d: number, except?: number) {
    for (const [k, set] of sockets) {
      const [ku, kd] = k.split(':');
      if (ku === u && (d === -1 || Number(kd) === d) && Number(kd) !== except) for (const ws of set) ws.close(4403, 'device_removed');
    }
  }

  return {
    attach(ws: WebSocket, u: string, d: number) {
      const k = key(u, d);
      if (!sockets.has(k)) sockets.set(k, new Set());
      sockets.get(k)!.add(ws);
      presenceSubs.set(ws, new Set());
      void db.query('UPDATE devices SET last_active=now() WHERE user_id=$1 AND device_id=$2', [u, d]);
      void broadcastPresence(u);
      let alive = true;
      const ping = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, 30_000);
      ws.on('pong', () => { alive = true; });
      ws.on('message', async (raw) => {
        let m: any;
        try { m = JSON.parse(raw.toString()); } catch { return; }
        if (m?.t === 'ack' && Array.isArray(m.ids)) {
          const ids = m.ids.filter((x: unknown) => Number.isSafeInteger(x)).slice(0, 500);
          if (ids.length) await db.query('DELETE FROM envelopes WHERE recipient_id=$1 AND recipient_dev=$2 AND id = ANY($3::bigint[])', [u, d, ids]).catch(() => {});
        } else if (m?.t === 'presence' && Array.isArray(m.userIds)) {
          let ids: string[] = m.userIds.filter((x: unknown) => typeof x === 'string' && uuidSchema.safeParse(x).success).slice(0, 500);
          // Beni engelleyen kullanıcıların çevrimiçi durumu gösterilmez
          const { rows: bl } = await db.query('SELECT user_id FROM blocks WHERE blocked_id=$1 AND user_id = ANY($2::uuid[])', [u, ids]).catch(() => ({ rows: [] as any[] }));
          const hidden = new Set(bl.map((r: any) => r.user_id));
          ids = ids.filter((x) => !hidden.has(x));
          presenceSubs.set(ws, new Set(ids));
          send(ws, { t: 'presence', list: await presenceOf(ids).catch(() => []) });
        } else if (m?.t === 'ping') send(ws, { t: 'pong' });
      });
      ws.on('close', async () => {
        clearInterval(ping);
        sockets.get(k)?.delete(ws);
        if (!sockets.get(k)?.size) sockets.delete(k);
        presenceSubs.delete(ws);
        if (closed) return;
        await db.query('UPDATE users SET last_seen=now() WHERE id=$1', [u]).catch(() => {});
        void broadcastPresence(u);
      });
      void flush(u, d);
    },
    connected(u: string, d: number) { return !!sockets.get(key(u, d))?.size; },
    notifyQueued(u: string, d: number) { notify('nx_env', { u, d }); },
    publish(u: string, d: number, e: PushEnvelope) { notify('nx_online', { u, d, e }); },
    kickDevice(u: string, d: number) { notify('nx_kick', { u, d }); },
    kickUser(u: string, except: number) { notify('nx_kick', { u, d: -1, except }); },
    async close() {
      if (closed) return; closed = true;
      for (const set of sockets.values()) for (const ws of set) ws.terminate();
      listener?.release();
    },
  };
}
