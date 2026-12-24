import { PassThrough } from 'node:stream';
import { randomBytes } from 'node:crypto';
import { buildApp } from '../src/app.js';
import { createPool, migrate } from '../src/db.js';

export const ORIGIN = 'http://localhost:5173';
export const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://nexora:nexora_dev@localhost:5432/nexora_test';

export async function setup(extra: Record<string, unknown> = {}) {
  const db = createPool(DB_URL);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(db);
  const logs: string[] = [];
  const logStream = new PassThrough();
  logStream.on('data', (c) => logs.push(c.toString()));
  const app = await buildApp({ databaseUrl: DB_URL, origin: ORIGIN, cookieSecure: false, logLevel: 'debug', logStream, rateLimitMax: 10_000, authRateMax: 10_000, pubsub: (process.env.PUBSUB as any) ?? 'memory', ...extra }, db);
  await app.ready();
  return { app, db, logs };
}

export const b64 = (n: number) => randomBytes(n).toString('base64');
export const fakeDevice = (name = 'Test') => ({
  name, registrationId: 1 + Math.floor(Math.random() * 16000),
  signedPreKey: { keyId: 1, publicKey: b64(33), signature: b64(64) },
  preKeys: Array.from({ length: 5 }, (_, i) => ({ keyId: i + 1, publicKey: b64(33) })),
});

export class Client {
  cookie = ''; csrf = ''; userId = ''; deviceId = 0;
  constructor(private app: any) {}
  async req(method: string, url: string, payload?: unknown, extra: Record<string, string> = {}) {
    const headers: Record<string, string> = { origin: ORIGIN, ...extra };
    if (this.cookie) headers.cookie = this.cookie;
    if (this.csrf) headers['x-csrf-token'] = this.csrf;
    const res = await this.app.inject({ method, url, payload: payload as any, headers });
    const sc = res.headers['set-cookie'];
    if (sc) { const c = (Array.isArray(sc) ? sc : [sc]).find((x: string) => x.startsWith('nx=')); if (c) this.cookie = c.split(';')[0]; }
    let json: any; try { json = res.json(); } catch { json = undefined; }
    if (json?.csrf) this.csrf = json.csrf;
    if (json?.userId && json?.deviceId) { this.userId = json.userId; this.deviceId = json.deviceId; }
    return { status: res.statusCode, json, res };
  }
  register(username: string, password = 'cok-guclu-parola-123', identityKey = b64(33), device = fakeDevice()) {
    return this.req('POST', '/v1/auth/register', { username, displayName: username, password, identityKey, device, acceptTerms: true });
  }
}
