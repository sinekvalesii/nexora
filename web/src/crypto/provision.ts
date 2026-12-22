// Cihaz eşleştirme: yeni cihaz geçici X25519 anahtarı üretir ve QR'da gösterir.
// Birincil cihaz hesap kimlik anahtarını libsodium "sealed box" (X25519 + XSalsa20-Poly1305) ile bu anahtara şifreler.
import { fromB64, toB64, utf8, fromUtf8 } from '../lib/b64';
import { serialize, deserialize, loadSodium } from './vault';
import type { KeyPairType } from '@privacyresearch/libsignal-protocol-typescript';

export interface ProvisionPayload { userId: string; username: string; identity: KeyPairType; linkCode: string; primaryDevice: number }

export async function newProvisioningKeys() { const sodium = await loadSodium(); return sodium.crypto_box_keypair(); }
export const qrString = (id: string, pub: Uint8Array) => `nexora-link:${id}:${toB64(pub)}`;
export function parseQr(s: string): { id: string; pub: Uint8Array } | null {
  const m = /^nexora-link:([A-Za-z0-9_-]{10,64}):([A-Za-z0-9+/=]{40,48})$/.exec(s.trim());
  return m ? { id: m[1], pub: fromB64(m[2]) } : null;
}
export async function sealProvision(pub: Uint8Array, p: ProvisionPayload): Promise<string> {
  const sodium = await loadSodium();
  return toB64(sodium.crypto_box_seal(utf8(serialize(p)), pub));
}
export async function openProvision(ct: string, kp: { publicKey: Uint8Array; privateKey: Uint8Array }): Promise<ProvisionPayload> {
  const sodium = await loadSodium();
  return deserialize<ProvisionPayload>(fromUtf8(sodium.crypto_box_seal_open(fromB64(ct), kp.publicKey, kp.privateKey)));
}
