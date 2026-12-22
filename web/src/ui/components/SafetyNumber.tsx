import { useCallback, useEffect, useState } from 'react';
import { useEngine } from '../useEngine';
import { Modal, Toggle } from './Modal';
import { QrScanner } from './QrScanner';
import { IcCheck, IcQr, IcShield } from './icons';
import { toast, toastError } from '../toast';

export function SafetyNumber({ userId, onClose }: { userId: string; onClose: () => void }) {
  const e = useEngine();
  const [sn, setSn] = useState<{ number: string; verified: boolean }>();
  const [qr, setQr] = useState(''); const [scan, setScan] = useState(false);
  const name = e.nameOf(userId);
  const conv = e.convs.get(`d:${userId}`);

  const load = useCallback(async () => {
    const r = await e.safetyNumber(userId); setSn(r);
    const { default: QRCode } = await import('qrcode');
    setQr(await QRCode.toDataURL(`nexora-safety:${r.number}`, { margin: 1, width: 220, color: { dark: '#0B1120', light: '#F9FAFB' } }));
  }, [e, userId]);
  useEffect(() => { void load().catch(toastError); }, [load]);

  const onScan = useCallback(async (s: string) => {
    setScan(false);
    const n = s.replace(/^nexora-safety:/, '').replace(/\s/g, '');
    if (sn && n === sn.number) { await e.setVerified(userId, true); toast(`${name} doğrulandı ✓`); await load(); }
    else toast('Güvenlik numaraları eşleşmiyor! Bu sohbet ele geçirilmiş olabilir.', 'error');
  }, [sn, e, userId, name, load]);

  return (
    <Modal title="Güvenlik numarasını doğrula" onClose={onClose}>
      {!sn ? <p className="text-sm text-muted">Hesaplanıyor…</p> : scan ? <QrScanner onResult={onScan} hint={`${name} adlı kişinin ekranındaki QR kodu tarayın`} /> : (
        <div className="space-y-4">
          {conv?.identityAlert && <p className="rounded-lg bg-warn/10 px-3 py-2 text-sm text-warn">{name} için güvenlik numarası değişti. Doğrulamadan önce kişiyle başka bir kanaldan (yüz yüze, telefon) teyit edin.</p>}
          <div className="flex justify-center rounded-xl bg-ink p-3"><img src={qr} alt="Güvenlik numarası QR kodu" width={220} height={220} /></div>
          <div className="grid grid-cols-4 gap-x-4 gap-y-2 rounded-xl bg-card p-4 text-center font-mono text-lg tracking-wider" aria-label="Güvenlik numarası">
            {sn.number.match(/.{5}/g)!.map((g, i) => <span key={i}>{g}</span>)}
          </div>
          <p className="text-xs text-muted">Uçtan uca şifrelemeyi doğrulamak için bu numarayı {name} adlı kişinin cihazındakiyle karşılaştırın veya QR kodunu tarayın. Numaralar eşleşiyorsa araya kimse girmemiştir.</p>
          <button className="btn-primary w-full" onClick={() => setScan(true)}><IcQr size={18} /> Kodu tara</button>
          <Toggle label={sn.verified ? 'Doğrulandı' : 'Doğrulandı olarak işaretle'} hint="Doğrulanmış bir kişinin anahtarı değişirse onayınız olmadan mesaj gönderilmez." checked={sn.verified}
            onChange={async (v) => { try { await e.setVerified(userId, v); await load(); } catch (x) { toastError(x); } }} />
          {conv?.identityAlert && <button className="btn-ghost w-full border border-line" onClick={async () => { await e.acceptIdentity(userId); toast('Yeni anahtar kabul edildi'); onClose(); }}><IcCheck size={18} /> Yeni anahtarı kabul et ve devam et</button>}
          <p className="flex items-center justify-center gap-1.5 text-xs text-muted"><IcShield size={14} /> 5200 tur SHA-512 ile türetilmiş 60 haneli parmak izi</p>
        </div>
      )}
    </Modal>
  );
}
