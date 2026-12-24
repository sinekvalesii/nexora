import { buildApp } from './app.js';
import { createPool, migrate } from './db.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const env = (k: string, d?: string) => {
  const v = process.env[k] ?? d;
  if (v === undefined) { console.error(`Eksik ortam değişkeni: ${k}`); process.exit(1); }
  return v;
};

// Play Console'a yükleme anahtarının (gizli olmayan) parmak izi. Play'in kendi imza anahtarının parmak izi ANDROID_CERT_SHA256 ile eklenir.
const UPLOAD_CERT_SHA256 = '08:35:E0:B0:A0:AC:EA:63:66:DE:19:55:0A:DB:7C:81:34:CB:A3:F8:76:88:FF:19:99:4E:94:73:CF:60:8D:43';

const here = dirname(fileURLToPath(import.meta.url));
const db = createPool(env('DATABASE_URL'));
await migrate(db);
const port = Number(env('PORT', '8080'));
const origin = env('ORIGIN', `http://localhost:${port}`);
const app = await buildApp({
  databaseUrl: env('DATABASE_URL'),
  origin,
  cookieSecure: origin.startsWith('https://'),
  trustProxy: env('TRUST_PROXY', 'false') === 'true',
  webDist: process.env.WEB_DIST ?? join(here, '../../web/dist'),
  logLevel: env('LOG_LEVEL', 'info'),
  pubsub: env('PUBSUB', 'memory') === 'postgres' ? 'postgres' : 'memory',
  mediaQuotaBytes: Number(env('MEDIA_QUOTA_MB', '100')) * 1024 * 1024,
  mediaTtlDays: Number(env('MEDIA_TTL_DAYS', '30')),
  androidCertSha256: env('ANDROID_CERT_SHA256', UPLOAD_CERT_SHA256).split(',').map((x) => x.trim().toUpperCase()).filter(Boolean).concat(process.env.ANDROID_CERT_SHA256 ? [UPLOAD_CERT_SHA256] : []),
turn: {
    fixed: process.env.ICE_SERVERS ? JSON.parse(process.env.ICE_SERVERS) : undefined,
    meteredUrl: process.env.METERED_TURN_URL?.trim() || undefined,
    cloudflare: process.env.CLOUDFLARE_TURN_KEY_ID && process.env.CLOUDFLARE_TURN_TOKEN ? { keyId: process.env.CLOUDFLARE_TURN_KEY_ID.trim(), token: process.env.CLOUDFLARE_TURN_TOKEN.trim() } : undefined,
  },
  adminUsernames: env('ADMIN_USERNAMES', '').split(','),
  contactEmail: process.env.CONTACT_EMAIL?.trim() || undefined,
}, db);
await app.listen({ host: '0.0.0.0', port });
const stop = async () => { await app.close(); await db.end(); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
