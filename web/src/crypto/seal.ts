// Zaman kilidi: tek kullanımlık AES-256-GCM anahtarı. Kilitli metin alıcıya, anahtar sunucuya gider;
// ikisi ancak teslim anında bir araya gelir. AAD, metni gönderene ve mesaj kimliğine bağlar.
import { fromB64, fromUtf8, randomBytes, toB64, utf8 } from '../lib/b64';
export async function seal(text: string, aad: string): Promise<{ blob: string; key: string }> {
  const raw = randomBytes(32), iv = randomBytes(12);
  const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(aad) }, k, utf8(text)));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return { blob: toB64(out), key: toB64(raw) };
}
export async function openSealed(blob: string, key: string, aad: string): Promise<string> {
  const u = fromB64(blob);
  const k = await crypto.subtle.importKey('raw', fromB64(key), 'AES-GCM', false, ['decrypt']);
  return fromUtf8(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: utf8(aad) }, k, u.subarray(12))));
}
