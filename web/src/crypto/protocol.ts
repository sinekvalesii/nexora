// Signal Protocol (X3DH + Double Ratchet) işlemleri — @privacyresearch/libsignal-protocol-typescript.
import { KeyHelper, KeyPairType, SessionBuilder, SessionCipher, SignalProtocolAddress, FingerprintGenerator } from '@privacyresearch/libsignal-protocol-typescript';
import { ab, b64ToBin, binToB64, fromB64, toB64 } from '../lib/b64';
import type { SignalStore } from './signal-store';
import type { Vault } from './vault';

export const PREKEY_BATCH = 100;
export const PREKEY_LOW_WATER = 20;

export interface DeviceUpload {
  name: string; registrationId: number;
  signedPreKey: { keyId: number; publicKey: string; signature: string };
  preKeys: { keyId: number; publicKey: string }[];
}

export async function generateIdentity(): Promise<KeyPairType> { return KeyHelper.generateIdentityKeyPair(); }

/** Bu cihaz için kayıt kimliği, imzalı ön anahtar ve tek kullanımlık ön anahtarlar üretir ve kasaya yazar. */
export async function setupDevice(v: Vault, store: SignalStore, identity: KeyPairType, name: string): Promise<DeviceUpload> {
  const registrationId = KeyHelper.generateRegistrationId();
  await v.put('sig:identity', identity);
  await v.put('sig:regid', registrationId);
  const spk = await rotateSignedPreKey(v, store, identity);
  const preKeys = await generatePreKeys(v, store, PREKEY_BATCH);
  return { name, registrationId, signedPreKey: spk, preKeys };
}

export async function rotateSignedPreKey(v: Vault, store: SignalStore, identity: KeyPairType) {
  const id = ((await v.get<number>('sig:spk-next')) ?? 1);
  const spk = await KeyHelper.generateSignedPreKey(identity, id);
  await store.storeSignedPreKey(id, spk.keyPair);
  await v.put('sig:spk-next', (id % 0xfffff) + 1);
  await v.put('sig:spk-rotated', Date.now());
  // Bir önceki imzalı anahtarı geç gelen mesajlar için tut, daha eskileri sil
  if (id > 2) await store.removeSignedPreKey(id - 2);
  return { keyId: id, publicKey: toB64(spk.keyPair.pubKey), signature: toB64(spk.signature) };
}

export async function generatePreKeys(v: Vault, store: SignalStore, n: number) {
  let next = (await v.get<number>('sig:pk-next')) ?? 1;
  const out: { keyId: number; publicKey: string }[] = [];
  for (let i = 0; i < n; i++) {
    const pk = await KeyHelper.generatePreKey(next);
    await store.storePreKey(next, pk.keyPair);
    out.push({ keyId: next, publicKey: toB64(pk.keyPair.pubKey) });
    next = (next % 0xfffff) + 1;
  }
  await v.put('sig:pk-next', next);
  return out;
}

export interface Bundle {
  deviceId: number; registrationId: number;
  signedPreKey: { keyId: number; publicKey: string; signature: string };
  preKey: { keyId: number; publicKey: string } | null;
}

export async function processBundle(store: SignalStore, userId: string, identityKey: string, b: Bundle) {
  const addr = new SignalProtocolAddress(userId, b.deviceId);
  await new SessionBuilder(store, addr).processPreKey({
    identityKey: ab(fromB64(identityKey)),
    registrationId: b.registrationId,
    signedPreKey: { keyId: b.signedPreKey.keyId, publicKey: ab(fromB64(b.signedPreKey.publicKey)), signature: ab(fromB64(b.signedPreKey.signature)) },
    preKey: b.preKey ? { keyId: b.preKey.keyId, publicKey: ab(fromB64(b.preKey.publicKey)) } : undefined,
  });
}

// Signal tarzı dolgu: içerik uzunluğunu gizlemek için 160 baytın katlarına tamamla
export function pad(u: Uint8Array): Uint8Array {
  const len = Math.ceil((u.length + 1) / 160) * 160;
  const out = new Uint8Array(len); out.set(u); out[u.length] = 0x80; return out;
}
export function unpad(u: Uint8Array): Uint8Array {
  for (let i = u.length - 1; i >= 0; i--) { if (u[i] === 0x80) return u.subarray(0, i); if (u[i] !== 0) throw new Error('Geçersiz dolgu'); }
  throw new Error('Geçersiz dolgu');
}

export async function encryptFor(store: SignalStore, userId: string, deviceId: number, plaintext: Uint8Array) {
  const cipher = new SessionCipher(store, new SignalProtocolAddress(userId, deviceId));
  const r = await cipher.encrypt(ab(pad(plaintext)));
  return { deviceId, registrationId: r.registrationId!, type: r.type as 1 | 3, body: binToB64(r.body!) };
}

export async function decryptFrom(store: SignalStore, userId: string, deviceId: number, type: number, body: string): Promise<Uint8Array> {
  const cipher = new SessionCipher(store, new SignalProtocolAddress(userId, deviceId));
  const bin = b64ToBin(body);
  const pt = type === 3 ? await cipher.decryptPreKeyWhisperMessage(bin, 'binary') : await cipher.decryptWhisperMessage(bin, 'binary');
  return unpad(new Uint8Array(pt));
}

/**
 * 60 haneli güvenlik numarası — Signal'in NumericFingerprint (sürüm 0) algoritması:
 * her taraf için SHA-512'yi 5200 kez yinele: H(önceki || açık anahtar), ilk girdi = sürüm(2 bayt) || anahtar || kimlik.
 * Kütüphanenin saf JS SHA-512 yerine yerel WebCrypto kullanılır (aynı çıktı, testle doğrulanır).
 */
export async function safetyNumber(localId: string, localKey: ArrayBuffer, remoteId: string, remoteKey: ArrayBuffer): Promise<string> {
  const display = async (id: string, key: ArrayBuffer) => {
    const k = new Uint8Array(key);
    const idBytes = Uint8Array.from(id, (c) => c.charCodeAt(0) & 0xff);
    let data = new Uint8Array(2 + k.length + idBytes.length);
    data.set(new Uint8Array(new Uint16Array([0]).buffer)); data.set(k, 2); data.set(idBytes, 2 + k.length);
    for (let i = 0; i < 5200; i++) {
      const buf = new Uint8Array(data.length + k.length); buf.set(data); buf.set(k, data.length);
      data = new Uint8Array(await crypto.subtle.digest('SHA-512', buf));
    }
    let out = '';
    for (let o = 0; o < 30; o += 5) {
      const chunk = (data[o] * 2 ** 32 + data[o + 1] * 2 ** 24 + data[o + 2] * 2 ** 16 + data[o + 3] * 2 ** 8 + data[o + 4]) % 100000;
      out += String(chunk).padStart(5, '0');
    }
    return out;
  };
  return [await display(localId, localKey), await display(remoteId, remoteKey)].sort().join('');
}

/** Referans uygulama (testlerde karşılaştırma için) */
export const referenceSafetyNumber = (a: string, ak: ArrayBuffer, b: string, bk: ArrayBuffer) => new FingerprintGenerator(5200).createFor(a, ak, b, bk);
