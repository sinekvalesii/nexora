// Şifreli yedekleme: tüm yerel kasa içeriği, yedek parolasından Argon2id ile türetilen anahtarla AES-256-GCM şifrelenir.
// Dosya yalnızca kullanıcının cihazına indirilir; sunucuya gönderilmez.
import { argon2id, serialize, deserialize, DEFAULT_KDF } from './vault';
import { fromB64, randomBytes, toB64, utf8, fromUtf8 } from '../lib/b64';

export async function createBackup(entries: [string, unknown][], passphrase: string): Promise<string> {
  const salt = randomBytes(16), iv = randomBytes(12);
  const k = await crypto.subtle.importKey('raw', await argon2id(passphrase, salt, DEFAULT_KDF.ops, DEFAULT_KDF.mem), 'AES-GCM', false, ['encrypt']);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8('nexora-backup-v1') }, k, utf8(serialize(entries)));
  return JSON.stringify({ format: 'nexora-backup', v: 1, kdf: { alg: 'argon2id', salt: toB64(salt), ...DEFAULT_KDF }, iv: toB64(iv), ct: toB64(ct) });
}
export async function readBackup(text: string, passphrase: string): Promise<[string, unknown][]> {
  const f = JSON.parse(text);
  if (f.format !== 'nexora-backup' || f.v !== 1) throw new Error('Geçersiz yedek dosyası');
  const k = await crypto.subtle.importKey('raw', await argon2id(passphrase, fromB64(f.kdf.salt), f.kdf.ops, f.kdf.mem), 'AES-GCM', false, ['decrypt']);
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(f.iv), additionalData: utf8('nexora-backup-v1') }, k, fromB64(f.ct));
    return deserialize(fromUtf8(pt));
  } catch { throw new Error('Yedek parolası hatalı'); }
}
