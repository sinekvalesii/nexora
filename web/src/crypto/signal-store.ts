// libsignal StorageType'ın şifreli kasa üzerindeki uygulaması.
import { Direction, KeyPairType, StorageType } from '@privacyresearch/libsignal-protocol-typescript';
import { equalBytes, toB64 } from '../lib/b64';
import type { Vault } from './vault';

export interface IdentityRecord { key: ArrayBuffer; verified: boolean; firstSeen: number; changedAt?: number; pendingApproval?: boolean }

/** Adres "kullanıcıId.cihazId" biçimindedir; kimlik anahtarı hesap düzeyindedir (tüm cihazlar ortak). */
const userOf = (addr: string) => addr.split('.')[0];

export class SignalStore implements StorageType {
  /** Kimlik değiştiğinde çağrılır (güvenlik numarası değişti uyarısı için). */
  onIdentityChange?: (userId: string, wasVerified: boolean) => void;
  constructor(private v: Vault) {}

  async getIdentityKeyPair() { return this.v.get<KeyPairType>('sig:identity'); }
  async getLocalRegistrationId() { return this.v.get<number>('sig:regid'); }

  async getIdentity(userId: string) { return this.v.get<IdentityRecord>(`sig:idk:${userId}`); }
  async setVerified(userId: string, verified: boolean) {
    const r = await this.getIdentity(userId);
    if (r) await this.v.put(`sig:idk:${userId}`, { ...r, verified, pendingApproval: false, changedAt: verified ? undefined : r.changedAt });
  }

  // Signal davranışı: doğrulanmış bir kişinin anahtarı değiştiyse kullanıcı onaylayana kadar GÖNDERİM engellenir.
  // Doğrulanmamış kişide uyarı gösterilir ve iletişim devam eder. Alım her zaman mümkündür.
  async isTrustedIdentity(identifier: string, identityKey: ArrayBuffer, direction: Direction) {
    const r = await this.getIdentity(userOf(identifier));
    if (!r) return true;
    if (direction === Direction.RECEIVING) return true;
    if (equalBytes(r.key, identityKey)) return !r.pendingApproval;
    return !r.verified;
  }

  async saveIdentity(encodedAddress: string, publicKey: ArrayBuffer) {
    const userId = userOf(encodedAddress);
    const r = await this.getIdentity(userId);
    if (r && equalBytes(r.key, publicKey)) return false;
    await this.v.put(`sig:idk:${userId}`, { key: publicKey, verified: false, pendingApproval: !!r?.verified, firstSeen: r?.firstSeen ?? Date.now(), changedAt: r ? Date.now() : undefined } satisfies IdentityRecord);
    if (r) {
      // Eski anahtarla kurulmuş tüm oturumları kapat
      for (const k of await this.v.keys(`sig:sess:${userId}.`)) if (k !== `sig:sess:${encodedAddress}`) await this.v.delete(k);
      this.onIdentityChange?.(userId, r.verified);
      return true;
    }
    return false;
  }
  /** Gelen kimlik anahtarını sunucudaki ile karşılaştırmak için (anahtar paketi alırken) */
  async identityMatches(userId: string, key: ArrayBuffer) { const r = await this.getIdentity(userId); return !r || equalBytes(r.key, key); }

  async loadPreKey(id: string | number) { return this.v.get<KeyPairType>(`sig:pk:${id}`); }
  async storePreKey(id: string | number, kp: KeyPairType) { await this.v.put(`sig:pk:${id}`, kp); }
  async removePreKey(id: string | number) { await this.v.delete(`sig:pk:${id}`); this.onPreKeyUsed?.(); }
  onPreKeyUsed?: () => void;

  async loadSignedPreKey(id: string | number) { return this.v.get<KeyPairType>(`sig:spk:${id}`); }
  async storeSignedPreKey(id: string | number, kp: KeyPairType) { await this.v.put(`sig:spk:${id}`, kp); }
  async removeSignedPreKey(id: string | number) { await this.v.delete(`sig:spk:${id}`); }

  async loadSession(addr: string) { return this.v.get<string>(`sig:sess:${addr}`); }
  async storeSession(addr: string, rec: string) { await this.v.put(`sig:sess:${addr}`, rec); }
  async removeSession(addr: string) { await this.v.delete(`sig:sess:${addr}`); }
  async removeAllSessions(userId: string) { await this.v.deletePrefix(`sig:sess:${userId}.`); }
  async deviceIdsWithSession(userId: string): Promise<number[]> {
    return (await this.v.keys(`sig:sess:${userId}.`)).map((k) => Number(k.split('.').pop()));
  }
}

export const fingerprintKey = (k: ArrayBuffer) => toB64(k);
