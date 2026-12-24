import { FormEvent, useState } from 'react';
import { Wordmark } from '../components/Logo';
import { ErrorText } from '../components/Modal';
import { IcLock } from '../components/icons';

export function LockScreen({ onUnlock, onWipe, error, expired }: { onUnlock: (p: string, stay: boolean) => Promise<void>; onWipe: () => Promise<void>; error?: string; expired?: boolean }) {
  const [pass, setPass] = useState(''); const [stay, setStay] = useState(false); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [confirmWipe, setConfirmWipe] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await onUnlock(pass, stay); } catch (x: any) { setErr(x.message); } finally { setBusy(false); setPass(''); }
  };
  return (
    <div className="safe-top flex min-h-full items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6 text-center">
        <div className="flex justify-center"><Wordmark /></div>
        <div className="card p-6 text-left">
          <div className="mb-4 flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/15 text-accent"><IcLock /></span>
            <div><h1 className="font-semibold">Nexora kilitli</h1><p className="text-xs text-muted">Şifreli kasayı açmak için parolanızı girin.</p></div></div>
          {error && <p className="mb-4 rounded-lg bg-warn/10 px-3 py-2 text-sm text-warn">{error}</p>}
          {!expired && (
            <form onSubmit={submit} className="space-y-4">
              <input className="input" type="password" autoFocus autoComplete="current-password" aria-label="Parola" value={pass} onChange={(e) => setPass(e.target.value)} required />
              <label className="flex cursor-pointer items-start gap-3 text-[14px]"><input type="checkbox" className="mt-0.5 h-[18px] w-[18px] accent-[#22C55E]" checked={stay} onChange={(e) => setStay(e.target.checked)} /><span>Bu cihazda açık kal<span className="block text-xs text-muted">Parola tekrar sorulmaz. Telefonunuzun kilidini açabilen biri mesajlarınızı görebilir.</span></span></label>
              <ErrorText>{err}</ErrorText>
              <button className="btn-primary w-full" disabled={busy}>{busy ? 'Açılıyor…' : 'Kilidi aç'}</button>
            </form>
          )}
          <div className="mt-4 border-t border-line pt-4">
            {!confirmWipe ? <button className="text-xs text-muted hover:text-danger" onClick={() => setConfirmWipe(true)}>{expired ? 'Yerel verileri sil ve yeniden başla' : 'Parolamı unuttum / bu cihazdan çık'}</button> : (
              <div className="space-y-3 text-sm">
                <p className="text-danger">Bu cihazdaki tüm mesajlar ve anahtarlar kalıcı olarak silinecek. Geri alınamaz.</p>
                <div className="flex gap-2"><button className="btn-danger flex-1" onClick={onWipe}>Sil</button><button className="btn-ghost flex-1" onClick={() => setConfirmWipe(false)}>Vazgeç</button></div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
