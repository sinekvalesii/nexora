import pg from 'pg';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

export type Db = pg.Pool;

export function createPool(url: string): Db {
  const ssl = /sslmode=require|neon\.tech|supabase\.co/.test(url) ? { rejectUnauthorized: true } : undefined;
  return new pg.Pool({ connectionString: url, max: 10, ssl });
}

const MIGRATIONS: string[] = [
  readFileSync(join(here, 'schema.sql'), 'utf8'),
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS next_device_id INT NOT NULL DEFAULT 2;`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_v INT NOT NULL DEFAULT 0;`,
  `CREATE TABLE IF NOT EXISTS server_config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS push_subs (
     user_id UUID NOT NULL, device_id INT NOT NULL,
     endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, device_id),
     FOREIGN KEY (user_id, device_id) REFERENCES devices(user_id, device_id) ON DELETE CASCADE
   );
   ALTER TABLE reports ADD COLUMN IF NOT EXISTS message TEXT;
   ALTER TABLE reports ADD COLUMN IF NOT EXISTS note TEXT;
   ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;
   ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended BOOLEAN NOT NULL DEFAULT FALSE;`,
  `CREATE TABLE IF NOT EXISTS scheduled (
     id TEXT PRIMARY KEY, sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     recipients UUID[] NOT NULL, key TEXT NOT NULL, push BOOLEAN NOT NULL DEFAULT TRUE, tags JSONB,
     deliver_at TIMESTAMPTZ NOT NULL
   );
   CREATE INDEX IF NOT EXISTS scheduled_due ON scheduled(deliver_at);
   CREATE INDEX IF NOT EXISTS scheduled_sender ON scheduled(sender_id);
   CREATE TABLE IF NOT EXISTS push_mutes (
     user_id UUID NOT NULL, device_id INT NOT NULL, tag TEXT NOT NULL, until TIMESTAMPTZ,
     PRIMARY KEY (user_id, device_id, tag),
     FOREIGN KEY (user_id, device_id) REFERENCES devices(user_id, device_id) ON DELETE CASCADE
   );
   ALTER TABLE reports ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
   ALTER TABLE reports ADD COLUMN IF NOT EXISTS resolution TEXT;
   CREATE INDEX IF NOT EXISTS media_owner ON media(owner_id);
   CREATE INDEX IF NOT EXISTS media_expiry ON media(expires_at);`,
];

export async function migrate(db: Db): Promise<void> {
  const client = await db.connect();
  try {
    await client.query('SELECT pg_advisory_lock(424242)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_version (version INT PRIMARY KEY)');
    const { rows } = await client.query('SELECT COALESCE(MAX(version), 0) AS v FROM schema_version');
    const current = Number(rows[0].v);
    for (let i = current; i < MIGRATIONS.length; i++) {
      await client.query('BEGIN');
      await client.query(MIGRATIONS[i]);
      await client.query('INSERT INTO schema_version (version) VALUES ($1)', [i + 1]);
      await client.query('COMMIT');
    }
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await client.query('SELECT pg_advisory_unlock(424242)').catch(() => {});
    client.release();
  }
}

export async function tx<T>(db: Db, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
