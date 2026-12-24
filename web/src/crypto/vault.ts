// Şifreli yerel depo (IndexedDB).
// - Rastgele 256 bit ana anahtar her kaydı AES-256-GCM ile şifreler (AAD = kayıt adı).
// - Ana anahtar, kullanıcının cihaz parolasından Argon2id ile türetilen anahtarla sarmalanır.
// - Kilitlendiğinde ana anahtar bellekten atılır; veriler okunamaz hale gelir.
let sodiumP: Promise<typeof import('libsodium-wrappers-sumo')['default']> | null = null;
/** libsodium (~190 KB) ilk ekranı yavaşlatmasın diye ilk kullanımda yüklenir */
export function loadSodium() {
  sodiumP ??= import('libsodium-wrappers-sumo').then(async (m) => { await m.default.ready; return m.default; });
  return sodiumP;
}
import { Bytes, fromB64, randomBytes, toB64, utf8 } from '../lib/b64';

const META = 'meta';
const KV = 'kv';

export interface KdfParams { salt: string; ops: number; mem: number }
interface Meta { kdf: KdfParams; wrapped: string; iv: string; version: 1 }

export const DEFAULT_KDF = { ops: 3, mem: 64 * 1024 * 1024 };

export async function argon2id(passcode: string, salt: Uint8Array, ops: number, mem: number): Promise<Bytes> {
  const sodium = await loadSodium();
  return sodium.crypto_pwhash(32, passcode, salt, ops, mem, sodium.crypto_pwhash_ALG_ARGON2ID13) as Bytes;
}

export const vaultConfig = { dbName: 'nexora' };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(vaultConfig.dbName, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(META); r.result.createObjectStore(KV); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function reqP<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}

// ArrayBuffer/Uint8Array değerlerini JSON içinde koru
const replacer = (_k: string, v: unknown) => {
  if (v instanceof ArrayBuffer) return { $ab: toB64(v) };
  if (v instanceof Uint8Array) return { $u8: toB64(v) };
  return v;
};
const reviver = (_k: string, v: any) => {
  if (v && typeof v === 'object') {
    if (typeof v.$ab === 'string') { const u = fromB64(v.$ab); return u.buffer; }
    if (typeof v.$u8 === 'string') return fromB64(v.$u8);
  }
  return v;
};
export const serialize = (v: unknown) => JSON.stringify(v, replacer);
export const deserialize = <T>(s: string): T => JSON.parse(s, reviver);

async function aesKey(raw: Uint8Array, usage: KeyUsage[]) {
  return crypto.subtle.importKey('raw', raw as Bytes, 'AES-GCM', false, usage);
}

export class Vault {
  private constructor(private db: IDBDatabase, private key: CryptoKey | null) {}

  static async exists(): Promise<boolean> {
    const db = await openDb();
    const m = await reqP(db.transaction(META).objectStore(META).get('meta'));
    db.close();
    return !!m;
  }

  static async create(passcode: string, kdf = DEFAULT_KDF): Promise<Vault> {
    const db = await openDb();
    const salt = randomBytes(16);
    const kek = await aesKey(await argon2id(passcode, salt, kdf.ops, kdf.mem), ['encrypt']);
    const master = randomBytes(32);
    const iv = randomBytes(12);
    const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8('nexora-vault-v1') }, kek, master);
    const meta: Meta = { version: 1, kdf: { salt: toB64(salt), ...kdf }, wrapped: toB64(wrapped), iv: toB64(iv) };
    const t = db.transaction([META, KV], 'readwrite');
    t.objectStore(KV).clear();
    t.objectStore(META).put(meta, 'meta');
    await new Promise((r, j) => { t.oncomplete = r; t.onerror = () => j(t.error); });
    const key = await aesKey(master, ['encrypt', 'decrypt']);
    master.fill(0);
    return new Vault(db, key);
  }

  static async unlock(passcode: string): Promise<Vault> {
    const db = await openDb();
    const meta: Meta | undefined = await reqP(db.transaction(META).objectStore(META).get('meta'));
    if (!meta) throw new Error('Bu cihazda kayıtlı hesap yok');
    const kek = await aesKey(await argon2id(passcode, fromB64(meta.kdf.salt), meta.kdf.ops, meta.kdf.mem), ['decrypt']);
    let master: Bytes;
    try {
      master = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(meta.iv), additionalData: utf8('nexora-vault-v1') }, kek, fromB64(meta.wrapped)));
    } catch { db.close(); throw new Error('Parola hatalı'); }
    const key = await aesKey(master, ['encrypt', 'decrypt']);
    master.fill(0);
    return new Vault(db, key);
  }

  /** 'Bu cihazda açık kal': dışa aktarılamayan (non-extractable) CryptoKey tarayıcı deposunda tutulur; ham anahtar diske yazılmaz. */
  static async unlockRemembered(): Promise<Vault | null> {
    const db = await openDb();
    const key = await reqP(db.transaction(META).objectStore(META).get('remembered'));
    if (key) return new Vault(db, key as CryptoKey);
    db.close(); return null;
  }
  async remember(on: boolean) {
    const st = this.db.transaction(META, 'readwrite').objectStore(META);
    if (on) await reqP(st.put(this.k(), 'remembered')); else await reqP(st.delete('remembered'));
  }
  /** Parolayı kasayı değiştirmeden doğrula (kilitli sohbetler) */
  async verify(passcode: string): Promise<boolean> {
    const meta: Meta = await reqP(this.db.transaction(META).objectStore(META).get('meta'));
    const kek = await aesKey(await argon2id(passcode, fromB64(meta.kdf.salt), meta.kdf.ops, meta.kdf.mem), ['decrypt']);
    try { await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(meta.iv), additionalData: utf8('nexora-vault-v1') }, kek, fromB64(meta.wrapped)); return true; } catch { return false; }
  }

  static async destroy(): Promise<void> {
    await new Promise<void>((res) => { const r = indexedDB.deleteDatabase(vaultConfig.dbName); r.onsuccess = r.onerror = r.onblocked = () => res(); });
  }

  get locked() { return !this.key; }
  lock() { this.key = null; this.db.close(); }

  async changePasscode(current: string, next: string) {
    const meta: Meta = await reqP(this.db.transaction(META).objectStore(META).get('meta'));
    const oldKek = await aesKey(await argon2id(current, fromB64(meta.kdf.salt), meta.kdf.ops, meta.kdf.mem), ['decrypt']);
    let master: Bytes;
    try { master = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(meta.iv), additionalData: utf8('nexora-vault-v1') }, oldKek, fromB64(meta.wrapped))); }
    catch { throw new Error('Mevcut parola hatalı'); }
    const salt = randomBytes(16), iv = randomBytes(12);
    const kek = await aesKey(await argon2id(next, salt, DEFAULT_KDF.ops, DEFAULT_KDF.mem), ['encrypt']);
    const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8('nexora-vault-v1') }, kek, master);
    master.fill(0);
    const nm: Meta = { version: 1, kdf: { salt: toB64(salt), ...DEFAULT_KDF }, wrapped: toB64(wrapped), iv: toB64(iv) };
    await reqP(this.db.transaction(META, 'readwrite').objectStore(META).put(nm, 'meta'));
  }

  private k(): CryptoKey { if (!this.key) throw new Error('Kasa kilitli'); return this.key; }

  async encryptValue(name: string, value: unknown): Promise<{ iv: Bytes; ct: ArrayBuffer }> {
    const iv = randomBytes(12);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(name) }, this.k(), utf8(serialize(value)));
    return { iv, ct };
  }
  async decryptValue<T>(name: string, rec: { iv: Uint8Array; ct: ArrayBuffer }): Promise<T> {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv as Bytes, additionalData: utf8(name) }, this.k(), rec.ct);
    return deserialize<T>(new TextDecoder().decode(pt));
  }

  async get<T>(name: string): Promise<T | undefined> {
    const rec = await reqP(this.db.transaction(KV).objectStore(KV).get(name));
    return rec ? this.decryptValue<T>(name, rec) : undefined;
  }
  async put(name: string, value: unknown): Promise<void> {
    const rec = await this.encryptValue(name, value);
    await reqP(this.db.transaction(KV, 'readwrite').objectStore(KV).put(rec, name));
  }
  /** Çok sayıda kaydı tek işlemde yaz */
  async putMany(entries: [string, unknown][]): Promise<void> {
    if (!entries.length) return;
    const recs = await Promise.all(entries.map(async ([k, v]) => [k, await this.encryptValue(k, v)] as const));
    const t = this.db.transaction(KV, 'readwrite'), st = t.objectStore(KV);
    for (const [k, rec] of recs) st.put(rec, k);
    await new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  }
  /** Şifreyi çözmeden kayıt boyutları */
  async sizes(prefix: string): Promise<Map<string, number>> {
    const st = this.db.transaction(KV).objectStore(KV), range = IDBKeyRange.bound(prefix, prefix + '\uffff');
    const out = new Map<string, number>();
    await new Promise<void>((res, rej) => { const c = st.openCursor(range); c.onerror = () => rej(c.error); c.onsuccess = () => { const cur = c.result; if (!cur) return res(); out.set(cur.key as string, cur.value.ct.byteLength); cur.continue(); }; });
    return out;
  }
  async delete(name: string): Promise<void> {
    await reqP(this.db.transaction(KV, 'readwrite').objectStore(KV).delete(name));
  }
  async deletePrefix(prefix: string): Promise<void> {
    await reqP(this.db.transaction(KV, 'readwrite').objectStore(KV).delete(IDBKeyRange.bound(prefix, prefix + '\uffff')));
  }
  async keys(prefix: string): Promise<string[]> {
    return (await reqP(this.db.transaction(KV).objectStore(KV).getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff')))) as string[];
  }
  async list<T>(prefix: string): Promise<{ key: string; value: T }[]> {
    const store = this.db.transaction(KV).objectStore(KV);
    const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
    const [keys, vals] = await Promise.all([reqP(store.getAllKeys(range)), reqP(store.getAll(range))]);
    return Promise.all(keys.map(async (k, i) => ({ key: k as string, value: await this.decryptValue<T>(k as string, vals[i]) })));
  }
  /** Şifreli yedek için tüm kayıtların düz değerleri */
  async dumpAll(): Promise<[string, unknown][]> {
    return (await this.list<unknown>('')).map((r) => [r.key, r.value]);
  }
  async restoreAll(entries: [string, unknown][]): Promise<void> {
    for (const [k, v] of entries) await this.put(k, v);
  }
}
