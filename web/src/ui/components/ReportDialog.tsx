import { useState } from 'react';
import { useEngine } from '../useEngine';
import type { ReportReason } from '../../core/engine';
import type { Message } from '../../core/types';
import { Modal, Toggle } from './Modal';
import { toast, toastError } from '../toast';

const REASONS: [ReportReason, string][] = [['spam', 'İstenmeyen mesaj veya dolandırıcılık'], ['abuse', 'Taciz, tehdit veya nefret söylemi'], ['sexual', 'İstenmeyen cinsel içerik'], ['child_safety', 'Çocuk güvenliği'], ['impersonation', 'Başkasının kimliğine bürünme'], ['illegal', 'Yasa dışı içerik veya satış'], ['other', 'Diğer']];

export function ReportDialog({ userId, message, onClose }: { userId: string; message?: Message; onClose: () => void }) {
  const e = useEngine();
  const [reason, setReason] = useState<ReportReason>('spam'); const [note, setNote] = useState('');
  const [share, setShare] = useState(!!message?.text); const [block, setBlock] = useState(true); const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await e.report(userId, reason, { note, message: share && message ? message.text : undefined });
      if (block) await e.setBlocked(userId, true);
      toast(block ? 'Bildirildi ve engellendi' : 'Bildirildi'); onClose();
    } catch (x) { toastError(x); setBusy(false); }
  };
  return (
    <Modal title={message ? 'Mesajı bildir' : `${e.nameOf(userId)} adlı kişiyi bildir`} onClose={onClose}>
      {REASONS.map(([k, l]) => <label key={k} className="flex cursor-pointer items-center gap-3.5 py-2 text-[15px]"><input type="radio" name="rep" className="h-[18px] w-[18px] accent-[#22C55E]" checked={reason === k} onChange={() => setReason(k)} /> {l}</label>)}
      <textarea className="input mt-3" rows={2} maxLength={1000} placeholder="Açıklama (isteğe bağlı)" aria-label="Açıklama" value={note} onChange={(x) => setNote(x.target.value)} />
      {message?.text && <Toggle label="Bu mesajın metnini ekle" hint="Mesajlar şifreli olduğu için içeriği siz eklemezseniz inceleyemeyiz. Yalnızca bu mesaj gönderilir." checked={share} onChange={setShare} />}
      <Toggle label="Kişiyi engelle" checked={block} onChange={setBlock} />
      {reason === 'child_safety' && <p className="mb-2 rounded-lg bg-warn/10 px-3 py-2 text-[13px] text-warn">Bir çocuk şu anda tehlikedeyse önce 112'yi arayın.</p>}
      <button className="btn-danger mt-2 w-full" disabled={busy} onClick={() => void send()}>Bildir</button>
    </Modal>
  );
}
