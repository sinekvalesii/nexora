import { buildApp } from './app.js';
import { createPool, migrate } from './db.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const env = (k: string, d?: string) => {
  const v = process.env[k] ?? d;
  if (v === undefined) { console.error(`Eksik ortam değişkeni: ${k}`); process.exit(1); }
  return v;
};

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
  iceServers: process.env.ICE_SERVERS ? JSON.parse(process.env.ICE_SERVERS) : undefined,
}, db);
await app.listen({ host: '0.0.0.0', port });
const stop = async () => { await app.close(); await db.end(); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
