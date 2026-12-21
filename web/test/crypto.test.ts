import { describe, it, expect } from 'vitest';
import { KeyHelper } from '@privacyresearch/libsignal-protocol-typescript';
import { safetyNumber, referenceSafetyNumber, pad, unpad } from '../src/crypto/protocol';
import { encryptMedia, decryptMedia } from '../src/crypto/media';
import { newProvisioningKeys, sealProvision, openProvision, parseQr, qrString } from '../src/crypto/provision';
import { safeMime } from '../src/core/engine';

describe('kripto birimleri', () => {
  it('güvenlik numarası referans libsignal uygulamasıyla birebir aynı ve simetrik', async () => {
    const a = await KeyHelper.generateIdentityKeyPair(), b = await KeyHelper.generateIdentityKeyPair();
    const mine = await safetyNumber('alice-id', a.pubKey, 'bob-id', b.pubKey);
    expect(mine).toMatch(/^\d{60}$/);
    expect(mine).toBe(await referenceSafetyNumber('alice-id', a.pubKey, 'bob-id', b.pubKey));
    expect(await safetyNumber('bob-id', b.pubKey, 'alice-id', a.pubKey)).toBe(mine);
  });
  it('dolgu: uzunluk 160 baytın katı, geri alınabilir', () => {
    for (const n of [0, 1, 159, 160, 1000]) {
      const u = crypto.getRandomValues(new Uint8Array(n)); const p = pad(u);
      expect(p.length % 160).toBe(0); expect(unpad(p)).toEqual(u);
    }
  });
  it('medya: yanlış anahtar ve değiştirilmiş veri reddedilir', async () => {
    const data = new TextEncoder().encode('gizli').buffer;
    const { blob, meta } = await encryptMedia(data);
    expect(new TextDecoder().decode(await decryptMedia(blob.buffer, meta))).toBe('gizli');
    const other = await encryptMedia(data);
    await expect(decryptMedia(blob.buffer, { ...meta, key: other.meta.key })).rejects.toThrow();
    const t = blob.slice(); t[20] ^= 1;
    await expect(decryptMedia(t.buffer, meta)).rejects.toThrow(/bütünlüğü/);
  });
  it('eşleştirme: yalnızca QR anahtarının sahibi paketi açabilir', async () => {
    const kp = await newProvisioningKeys(), other = await newProvisioningKeys();
    const id = await KeyHelper.generateIdentityKeyPair();
    const ct = await sealProvision(kp.publicKey, { userId: 'u', username: 'x', identity: id, linkCode: 'c', primaryDevice: 1 });
    const back = await openProvision(ct, kp);
    expect(new Uint8Array(back.identity.privKey)).toEqual(new Uint8Array(id.privKey));
    await expect(openProvision(ct, other)).rejects.toThrow();
    expect(parseQr(qrString('abcdefghijklmnop', kp.publicKey))?.id).toBe('abcdefghijklmnop');
    expect(parseQr('javascript:alert(1)')).toBeNull();
  });
  it('tehlikeli MIME türleri (HTML/SVG) indirilebilir ikili türe düşürülür', () => {
    expect(safeMime('text/html')).toBe('application/octet-stream');
    expect(safeMime('image/svg+xml')).toBe('application/octet-stream');
    expect(safeMime('image/png')).toBe('image/png');
  });
});
