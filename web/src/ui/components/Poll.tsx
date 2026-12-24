import { FormEvent, useState } from 'react';
import { useEngine } from '../useEngine';
import type { ConvId, Message } from '../../core/types';
import { Modal, Toggle } from './Modal';
import { IcCheck, IcClose } from './icons';
import { toastError } from '../toast';

export function PollView({ m }: { m: Message }) {
  const e = useEngine();
  const [who, setWho] = useState(false);
  const p = m.poll!, votes = Object.entries(m.votes ?? {});
  const mine = m.votes?.[e.account.userId] ?? [];
  const counts = p.options.map((_, i) => votes.filter(([, v]) => v.includes(i)).length);
  const max = Math.max(1, ...counts);
  const pick = (i: number) => { const on = mine.includes(i); void e.vote(m, p.multi ? (on ? mine.filter((x) => x !== i) : [...mine, i]) : on ? [] : [i]).catch(toastError); };
  return (
    <div className="w-[min(300px,68vw)] px-0.5 pb-5" onClick={(x) => x.stopPropagation()}>
      <p className="msg-text break-words font-medium">{p.q}</p>
      <p className="mb-2 mt-0.5 text-[12px] text-ink/55">{p.multi ? 'Birden fazla seçebilirsiniz' : 'Bir seçenek seçin'}</p>
      {p.options.map((o, i) => (
        <button key={i} className="focus-ring block w-full rounded-md py-1.5 text-left" onClick={() => pick(i)} aria-pressed={mine.includes(i)}>
          <span className="flex items-start gap-2.5">
            <span className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center border-2 ${p.multi ? 'rounded-[5px]' : 'rounded-full'} ${mine.includes(i) ? 'border-accent bg-accent text-night' : 'border-ink/40'}`}>{mine.includes(i) && <IcCheck size={11} strokeWidth={4} />}</span>
            <span className="min-w-0 flex-1 break-words text-[14.5px] leading-snug">{o}</span>
            <span className="text-[13px] text-ink/70 tabular">{counts[i]}</span>
          </span>
          <span className="ml-7 mt-1.5 block h-1.5 overflow-hidden rounded-full bg-ink/12"><span className="block h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${(counts[i] / max) * 100}%` }} /></span>
        </button>
      ))}
      <button className="mt-1 text-[13px] font-medium text-accent disabled:text-ink/45" disabled={!votes.length} onClick={() => setWho(true)}>{votes.length ? `${votes.length} kişi oy verdi · Göster` : 'Henüz oy yok'}</button>
      {who && <Modal title="Anket sonuçları" onClose={() => setWho(false)}>
        <p className="mb-3 font-medium">{p.q}</p>
        {p.options.map((o, i) => <div key={i} className="mb-3"><p className="flex justify-between text-[14px] text-muted"><span>{o}</span><span className="tabular">{counts[i]}</span></p>{votes.filter(([, v]) => v.includes(i)).map(([u]) => <p key={u} className="py-1 pl-3 text-[14.5px]">{e.nameOf(u)}</p>)}</div>)}
      </Modal>}
    </div>
  );
}

export function PollComposer({ convId, onClose }: { convId: ConvId; onClose: () => void }) {
  const e = useEngine();
  const [q, setQ] = useState(''); const [o, setO] = useState(['', '']); const [multi, setMulti] = useState(false);
  const ok = q.trim() && o.filter((x) => x.trim()).length >= 2;
  const set = (i: number, v: string) => { const n = o.map((x, j) => (j === i ? v : x)); if (i === n.length - 1 && v && n.length < 12) n.push(''); setO(n); };
  const submit = (ev: FormEvent) => { ev.preventDefault(); if (!ok) return; onClose(); void e.sendMessage(convId, { poll: { q, options: o, multi } }).catch(toastError); };
  return (
    <Modal title="Anket oluştur" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div><label className="label" htmlFor="pl-q">Soru</label><input id="pl-q" className="input" maxLength={300} value={q} onChange={(x) => setQ(x.target.value)} /></div>
        <div><p className="label">Seçenekler</p>
          {o.map((v, i) => <div key={i} className="mb-2 flex gap-1"><input className="input" maxLength={120} placeholder={`Seçenek ${i + 1}`} aria-label={`Seçenek ${i + 1}`} value={v} onChange={(x) => set(i, x.target.value)} />{o.length > 2 && <button type="button" className="icon-btn" aria-label={`Seçenek ${i + 1} kaldır`} onClick={() => setO(o.filter((_, j) => j !== i))}><IcClose size={16} /></button>}</div>)}</div>
        <Toggle label="Birden fazla yanıta izin ver" checked={multi} onChange={setMulti} />
        <button className="btn-primary w-full" disabled={!ok}>Gönder</button>
      </form>
    </Modal>
  );
}
