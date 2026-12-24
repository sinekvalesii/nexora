import { FormEvent, useState } from 'react';
import { useEngine } from '../useEngine';
import { ErrorText, Modal } from './Modal';

export function PasscodeDialog({ title, hint, onOk, onClose }: { title: string; hint: string; onOk: () => void; onClose: () => void }) {
  const e = useEngine();
  const [p, setP] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (x: FormEvent) => { x.preventDefault(); setBusy(true); setErr(''); if (await e.vault.verify(p)) onOk(); else setErr('Parola hatalı'); setBusy(false); setP(''); };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={go}><p className="mb-3 text-[14px] text-muted">{hint}</p>
        <input className="input" type="password" autoComplete="current-password" aria-label="Kilit parolası" value={p} onChange={(x) => setP(x.target.value)} required />
        <ErrorText>{err}</ErrorText><button className="btn-primary mt-4 w-full" disabled={busy}>{busy ? 'Denetleniyor…' : 'Aç'}</button></form>
    </Modal>
  );
}
