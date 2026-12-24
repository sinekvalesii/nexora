import { useState } from 'react';
import { useEngine } from '../useEngine';
import type { ConvId, Scheduled } from '../../core/types';
import { Modal } from './Modal';
import { toast, toastError } from '../toast';

const pad = (n: number) => String(n).padStart(2, '0');
const local = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const whenLabel = (t: number) => new Date(t).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', ...(new Date(t).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
const at = (days: number, h: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d; };

export function ScheduleDialog({ onPick, onClose }: { onPick: (at: number) => void; onClose: () => void }) {
  const [v, setV] = useState(local(new Date(Date.now() + 3600_000)));
  const opts: [string, Date][] = [['1 saat sonra', new Date(Date.now() + 3600_000)], ...(new Date().getHours() < 20 ? [['Bu akşam 21.00', at(0, 21)] as [string, Date]] : []), ['Yarın 09.00', at(1, 9)]];
  const t = new Date(v).getTime();
  return (
    <Modal title="Mesajı zamanla" onClose={onClose}>
      <div className="-mx-5">{opts.map(([l, d]) => <button key={l} className="row-btn justify-between text-[15px]" onClick={() => onPick(d.getTime())}><span>{l}</span><span className="text-[13px] text-faint tabular">{whenLabel(d.getTime())}</span></button>)}</div>
      <label className="label mt-3" htmlFor="sc-t">Tarih ve saat</label>
      <input id="sc-t" type="datetime-local" className="input" value={v} min={local(new Date())} onChange={(x) => setV(x.target.value)} />
      <p className="mt-3 text-xs leading-relaxed text-muted">Telefonunuz kapalı olsa da gönderilir. Mesaj şimdi kilitlenir; vakti gelene kadar ne alıcı ne sunucu okuyabilir.</p>
      <button className="btn-primary mt-4 w-full" disabled={!(t > Date.now() + 30_000)} onClick={() => onPick(t)}>Zamanla</button>
    </Modal>
  );
}
/** Bu sohbette bekleyen zamanlanmış mesajlar */
export function ScheduledBar({ convId }: { convId: ConvId }) {
  const e = useEngine(); const [open, setOpen] = useState(false);
  const list = [...e.scheduled.values()].filter((x) => x.convId === convId).sort((a, b) => a.at - b.at);
  if (!list.length) return null;
  const run = (fn: () => Promise<unknown>, ok: string) => void fn().then(() => toast(ok)).catch(toastError);
  return (<>
    <button className="flex w-full items-center gap-2.5 border-b border-line px-5 py-2 text-left text-[13.5px] text-muted" onClick={() => setOpen(true)}><Clock /><span className="flex-1">{list.length} zamanlanmış mesaj</span><span className="text-accent">Görüntüle</span></button>
    {open && <Modal title="Zamanlanmış mesajlar" onClose={() => setOpen(false)}>
      <div className="space-y-2.5">{list.map((x: Scheduled) => (
        <div key={x.id} className="rounded-xl bg-own px-3.5 py-3"><p className="line-clamp-4 whitespace-pre-wrap break-words text-[14.5px]">{x.content.text}</p><p className="mt-1 text-[12.5px] text-ink/60">{whenLabel(x.at)}</p>
          <div className="mt-2 flex gap-4 text-[13.5px] font-medium"><button className="text-accent" onClick={() => run(() => e.sendScheduledNow(x.id), 'Gönderildi')}>Şimdi gönder</button><button className="text-danger" onClick={() => run(() => e.cancelScheduled(x.id), 'İptal edildi')}>İptal et</button></div></div>))}</div>
    </Modal>}
  </>);
}
export const Clock = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0"><circle cx="12" cy="12" r="8.500" /><path d="M12 7.500V12l3 2" /></svg>;
