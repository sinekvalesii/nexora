import { useCallback, useEffect, useState } from 'react';
import { useEngine } from '../useEngine';
import { toast, toastError } from '../toast';

interface Report { id: number; reason: string; message?: string; note?: string; createdAt: string; resolution?: string; reporters: number; user: { username: string; displayName: string; suspended: boolean } }
const REASON: Record<string, string> = { spam: 'Spam / dolandırıcılık', abuse: 'Taciz / nefret', sexual: 'Cinsel içerik', child_safety: 'Çocuk güvenliği', impersonation: 'Kimlik taklidi', illegal: 'Yasa dışı', other: 'Diğer' };
const DONE: Record<string, string> = { dismiss: 'Kapatıldı', suspend: 'Askıya alındı', restore: 'Hesap geri açıldı' };

/** Yalnızca ADMIN_USERNAMES içindeki hesaplara görünür; yetkiyi sunucu denetler */
export default function AdminPanel() {
  const e = useEngine(); const [list, setList] = useState<Report[]>(); const [err, setErr] = useState('');
  const load = useCallback(() => e.api.get<{ reports: Report[] }>('/v1/admin/reports').then((r) => setList(r.reports)).catch((x) => setErr(x.message)), [e]);
  useEffect(() => { void load(); }, [load]);
  const act = async (r: Report, action: 'dismiss' | 'suspend' | 'restore') => {
    if (action === 'suspend' && !confirm(`@${r.user.username} askıya alınsın mı? Tüm oturumları kapanır.`)) return;
    try { await e.api.post(`/v1/admin/reports/${r.id}`, { action }); toast(DONE[action]); await load(); } catch (x) { toastError(x); }
  };
  if (err) return <p className="p-5 text-danger">{err}</p>;
  if (!list) return <p className="p-5 text-muted">Yükleniyor…</p>;
  if (!list.length) return <p className="p-8 text-center text-muted">Bildirim yok.</p>;
  return (
    <div className="divide-y divide-line">{list.map((r) => (
      <div key={r.id} className={`px-5 py-4 ${r.resolution ? 'opacity-60' : ''}`}>
        <p className="flex items-baseline justify-between gap-3"><span className={`text-[14px] font-medium ${r.reason === 'child_safety' ? 'text-danger' : 'text-warn'}`}>{REASON[r.reason] ?? r.reason}</span><span className="text-xs text-faint tabular">{new Date(r.createdAt).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}</span></p>
        <p className="mt-0.5 break-words text-[15px]">{r.user.displayName} <span className="text-muted">@{r.user.username}</span></p>
        <p className="text-[12.5px] text-faint">{r.reporters} farklı kişi bildirdi{r.user.suspended && ' · hesap askıda'}{r.resolution && ` · ${DONE[r.resolution] ?? ''}`}</p>
        {r.message && <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-card px-3 py-2 text-[14px]">{r.message}</p>}
        {r.note && <p className="mt-2 break-words text-[13.5px] text-muted">Not: {r.note}</p>}
        <div className="mt-3 flex gap-2">
          {r.user.suspended ? <button className="btn-ghost border border-line px-3 py-1.5 text-[13.5px]" onClick={() => void act(r, 'restore')}>Geri aç</button> : <button className="btn-danger px-3 py-1.5 text-[13.5px]" onClick={() => void act(r, 'suspend')}>Askıya al</button>}
          {!r.resolution && <button className="btn-ghost border border-line px-3 py-1.5 text-[13.5px]" onClick={() => void act(r, 'dismiss')}>İhlal yok</button>}
        </div>
      </div>))}</div>
  );
}
