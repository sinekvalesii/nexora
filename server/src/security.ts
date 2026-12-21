import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import argon2 from 'argon2';

// OWASP 2024 önerisi: Argon2id, m=19 MiB, t=2, p=1 (minimum). Daha güçlü bir profil kullanıyoruz.
const ARGON_OPTS = { type: argon2.argon2id, memoryCost: 47104, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (pw: string) => argon2.hash(pw, ARGON_OPTS);
export const verifyPassword = async (hash: string, pw: string) => {
  try { return await argon2.verify(hash, pw); } catch { return false; }
};
// Kullanıcı yoksa da aynı süreyi harcamak için (kullanıcı adı numaralandırmayı zorlaştırır)
let dummyHash: string | null = null;
export async function burnPasswordTime(pw: string) {
  dummyHash ??= await hashPassword(randomBytes(16).toString('hex'));
  await verifyPassword(dummyHash, pw);
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Yalnızca gerçek görsel türlerine izin ver (SVG/HTML yüklemesiyle XSS'i engeller). */
export function sniffImage(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}
