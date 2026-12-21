// Medya/dosya şifreleme: her dosya için rastgele AES-256-GCM anahtarı.
// Anahtar, Signal ile şifrelenmiş mesajın içinde alıcıya gider; sunucu yalnızca şifreli blobu görür.
import { Bytes, fromB64, randomBytes, toB64 } from '../lib/b64';

export interface MediaKey { key: string; digest: string }

export async function encryptMedia(data: ArrayBuffer): Promise<{ blob: Bytes; meta: MediaKey }> {
  const raw = randomBytes(32), iv = randomBytes(12);
  const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, data));
  const blob = new Uint8Array(12 + ct.length); blob.set(iv); blob.set(ct, 12);
  const digest = await crypto.subtle.digest('SHA-256', blob);
  return { blob, meta: { key: toB64(raw), digest: toB64(digest) } };
}

export async function decryptMedia(blob: ArrayBuffer, meta: MediaKey): Promise<ArrayBuffer> {
  const d = toB64(await crypto.subtle.digest('SHA-256', blob));
  if (d !== meta.digest) throw new Error('Dosya bütünlüğü doğrulanamadı');
  const u = new Uint8Array(blob);
  const k = await crypto.subtle.importKey('raw', fromB64(meta.key), 'AES-GCM', false, ['decrypt']);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, k, u.subarray(12));
}
