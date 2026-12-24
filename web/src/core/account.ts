// Hesap akışları: kayıt, giriş (2FA), kimlik sıfırlama, QR ile cihaz eşleştirme, kilit açma.
import { Api } from '../lib/api';
import { toB64 } from '../lib/b64';
import { Vault } from '../crypto/vault';
import { SignalStore } from '../crypto/signal-store';
import * as P from '../crypto/protocol';
import { newProvisioningKeys, openProvision, qrString, sealProvision, parseQr } from '../crypto/provision';
import { Engine } from './engine';
import type { Account } from './types';

export function deviceName(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'Node';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Tarayıcı';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `${browser}${os ? ' · ' + os : ''}`;
}

async function freshDevice(passcode: string) {
  const vault = await Vault.create(passcode);
  const store = new SignalStore(vault);
  return { vault, store };
}

export async function register(api: Api, p: { username: string; displayName: string; password: string }) {
  const { vault, store } = await freshDevice(p.password);
  const identity = await P.generateIdentity();
  const device = await P.setupDevice(vault, store, identity, deviceName());
  const r = await api.post('/v1/auth/register', { username: p.username, displayName: p.displayName, password: p.password, identityKey: toB64(identity.pubKey), device, acceptTerms: true });
  const acct: Account = { userId: r.userId, deviceId: r.deviceId, username: p.username.toLowerCase(), displayName: p.displayName };
  await vault.put('acct', acct);
  return new Engine(api, vault, acct);
}

export async function loginStart(api: Api, username: string, password: string) {
  return api.post<{ pendingToken: string; totpRequired: boolean }>('/v1/auth/login', { username, password });
}
export async function loginTotp(api: Api, pendingToken: string, code: string) {
  await api.post('/v1/auth/login/totp', { pendingToken, code });
}
/** Bağlı başka cihaz yokken giriş: yeni kimlik üretilir, eski cihazlar kaldırılır, kişiler uyarılır. */
export async function loginResetIdentity(api: Api, pendingToken: string, username: string, password: string) {
  const { vault, store } = await freshDevice(password);
  const identity = await P.generateIdentity();
  const device = await P.setupDevice(vault, store, identity, deviceName());
  const r = await api.post('/v1/auth/login/reset-identity', { pendingToken, identityKey: toB64(identity.pubKey), device });
  const session = await api.get('/v1/auth/session');
  const acct: Account = { userId: r.userId, deviceId: r.deviceId, username: username.toLowerCase(), displayName: session.user.displayName };
  await vault.put('acct', acct);
  return new Engine(api, vault, acct);
}

/** Yeni cihaz tarafı: QR göster, birincil cihazın paketini bekle, kendini kaydet. */
export async function linkAsNewDevice(api: Api, passcode: string, onQr: (qr: string) => void, signal?: AbortSignal) {
  const kp = await newProvisioningKeys();
  const { id } = await api.post<{ id: string }>('/v1/provisioning');
  onQr(qrString(id, kp.publicKey));
  let ct: string | null = null;
  const started = Date.now();
  while (!ct) {
    if (signal?.aborted) throw new Error('İptal edildi');
    if (Date.now() - started > 9.5 * 60_000) throw new Error('QR kodunun süresi doldu');
    await new Promise((r) => setTimeout(r, 1500));
    const r = await api.get<{ ciphertext: string } | undefined>(`/v1/provisioning/${id}`);
    if (r?.ciphertext) ct = r.ciphertext;
  }
  const payload = await openProvision(ct, kp);
  kp.privateKey.fill(0);
  const { vault, store } = await freshDevice(passcode);
  const device = await P.setupDevice(vault, store, payload.identity, deviceName());
  const r = await api.post('/v1/devices/link', { code: payload.linkCode, device });
  const session = await api.get('/v1/auth/session');
  const acct: Account = { userId: r.userId, deviceId: r.deviceId, username: payload.username, displayName: session.user.displayName };
  await vault.put('acct', acct);
  await vault.put('needs-sync', true);
  return new Engine(api, vault, acct);
}

/** Birincil cihaz tarafı: taranan QR'a hesap kimliğini şifreli olarak gönder. */
export async function approveLink(engine: Engine, qr: string) {
  const parsed = parseQr(qr);
  if (!parsed) throw new Error('Geçersiz eşleştirme kodu');
  const { code } = await engine.api.post<{ code: string }>('/v1/devices/link-code');
  const identity = (await engine.store.getIdentityKeyPair())!;
  const ct = await sealProvision(parsed.pub, { userId: engine.account.userId, username: engine.account.username, identity, linkCode: code, primaryDevice: engine.account.deviceId });
  await engine.api.put(`/v1/provisioning/${parsed.id}`, { ciphertext: ct });
}

export async function unlock(api: Api, passcode: string) {
  return open(api, await Vault.unlock(passcode));
}
/** 'Açık kal' seçiliyse parola sormadan aç; seçili değilse null */
export async function resume(api: Api) {
  const vault = await Vault.unlockRemembered();
  return vault ? open(api, vault) : null;
}
async function open(api: Api, vault: Vault) {
  const acct = await vault.get<Account>('acct');
  if (!acct) throw new Error('Hesap bilgisi bulunamadı');
  return new Engine(api, vault, acct);
}
