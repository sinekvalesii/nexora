import { useState } from 'react';
import { useEngine } from '../useEngine';
import type { ConvId } from '../../core/types';
import { Modal } from './Modal';
import { IcArchive, IcBlock, IcLogout, IcMute, IcPin, IcTrash, IcCheck2, IcBell, IcLock } from './icons';
import { toast, toastError } from '../toast';

export const MUTE_OPTIONS: [string, number | undefined][] = [['8 saat', 8 * 3600_000], ['1 hafta', 7 * 86400_000], ['Her zaman', undefined]];

/** Sohbet listesi eylemleri: tek sohbet veya çoklu seçim için ortak */
export function useConvActions() {
  const e = useEngine();
  const run = (fn: () => Promise<unknown>, ok?: string, undo?: () => Promise<unknown>) =>
    fn().then(() => ok && toast(ok, 'info', undo ? { label: 'Geri al', run: () => void undo().catch(toastError) } : undefined)).catch(toastError);
  const all = (ids: ConvId[], f: (id: ConvId) => Promise<unknown>) => Promise.all(ids.map(f));
  return {
    archive: (ids: ConvId[], on = true) => run(() => all(ids, (id) => e.setConvFlags(id, { archived: on })),
      on ? (ids.length > 1 ? `${ids.length} sohbet arşivlendi` : 'Sohbet arşivlendi') : 'Arşivden çıkarıldı',
      on ? () => all(ids, (id) => e.setConvFlags(id, { archived: false })) : undefined),
    pin: (ids: ConvId[], on: boolean) => run(() => all(ids, (id) => e.setConvFlags(id, { pinned: on })), on ? 'Sabitlendi' : 'Sabitleme kaldırıldı'),
    mute: (ids: ConvId[], ms: number | undefined) => run(() => all(ids, (id) => e.setConvFlags(id, { muted: true, mutedUntil: ms ? Date.now() + ms : undefined })), 'Bildirimler sessize alındı'),
    lock: (id: ConvId, on: boolean) => run(() => e.setConvFlags(id, { locked: on }), on ? 'Sohbet kilitlendi' : 'Sohbet kilidi kaldırıldı'),
    unmute: (ids: ConvId[]) => run(() => all(ids, (id) => e.setConvFlags(id, { muted: false })), 'Bildirimler açıldı'),
    toggleRead: (ids: ConvId[]) => run(() => all(ids, (id) => e.toggleRead(id))),
    clear: (id: ConvId) => run(() => e.clearConv(id), 'Sohbet temizlendi'),
    remove: (ids: ConvId[]) => run(() => all(ids, (id) => e.deleteConv(id)), ids.length > 1 ? `${ids.length} sohbet silindi` : 'Sohbet silindi'),
    block: (userId: string) => run(() => e.setBlocked(userId, true), 'Kişi engellendi'),
    leave: (id: ConvId) => run(() => e.updateGroup(id, { leave: true }), 'Gruptan çıktınız'),
  };
}

export function MuteDialog({ count, onPick, onClose }: { count: number; onPick: (ms: number | undefined) => void; onClose: () => void }) {
  const [v, setV] = useState(0);
  return (
    <Modal title={count > 1 ? `${count} sohbeti sessize al` : 'Bildirimler sessize alınsın mı?'} onClose={onClose}>
      <p className="mb-3 text-[14px] text-muted">Mesajlar gelmeye devam eder; yalnızca bildirim ve ses gelmez.</p>
      {MUTE_OPTIONS.map(([l], i) => (
        <label key={l} className="flex cursor-pointer items-center gap-3.5 py-2.5 text-[15.5px]"><input type="radio" name="mute" className="h-[18px] w-[18px] accent-[#22C55E]" checked={v === i} onChange={() => setV(i)} /> {l}</label>
      ))}
      <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={onClose}>İptal</button><button className="btn-primary" onClick={() => { onPick(MUTE_OPTIONS[v][1]); onClose(); }}>Sessize al</button></div>
    </Modal>
  );
}

export function DeleteDialog({ count, onConfirm, onClose }: { count: number; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal title={count > 1 ? `${count} sohbet silinsin mi?` : 'Bu sohbet silinsin mi?'} onClose={onClose}>
      <p className="text-[14px] leading-relaxed text-muted">Mesajlar ve medya bu cihazdan ve bağlı diğer cihazlarınızdan silinir. Karşı taraftaki kopyalar etkilenmez. Bu işlem geri alınamaz.</p>
      <div className="mt-5 flex justify-end gap-2"><button className="btn-ghost" onClick={onClose}>İptal</button><button className="btn-danger" onClick={() => { onConfirm(); onClose(); }}>Sohbeti sil</button></div>
    </Modal>
  );
}

/** Tek sohbet için açılır menü (masaüstünde sağ tık / ok düğmesi, mobilde uzun basma yerine seçim modu kullanılır) */
export function ConvMenu({ convId, rect, onClose, onSelect }: { convId: ConvId; rect: DOMRect; onClose: () => void; onSelect?: () => void }) {
  const e = useEngine();
  const a = useConvActions();
  const c = e.convs.get(convId);
  const [dlg, setDlg] = useState<null | 'mute' | 'delete'>(null);
  if (!c) return null;
  const unread = c.unread > 0 || c.markedUnread;
  const muted = e.isMuted(c);
  const W = 240, H = 390;
  const top = rect.bottom + H < window.innerHeight ? rect.top + rect.height / 2 : Math.max(8, rect.bottom - H);
  const left = Math.min(window.innerWidth - W - 8, Math.max(8, rect.right - W - 12));
  const it = 'row-btn gap-3.5 px-4 py-2.5 text-[15px]';
  const close = (f: () => void) => () => { f(); onClose(); };
  if (dlg === 'mute') return <MuteDialog count={1} onPick={(ms) => a.mute([convId], ms)} onClose={onClose} />;
  if (dlg === 'delete') return <DeleteDialog count={1} onConfirm={() => a.remove([convId])} onClose={onClose} />;
  return (
    <div className="fixed inset-0 z-40" onMouseDown={onClose} onContextMenu={(x) => { x.preventDefault(); onClose(); }}>
      <div className="anim-pop absolute overflow-hidden rounded-xl bg-card py-1.5 shadow-[0_10px_40px_rgba(0,0,0,0.55)]" style={{ top, left, width: W }} onMouseDown={(x) => x.stopPropagation()} role="menu">
        <button role="menuitem" className={it} onClick={close(() => a.archive([convId], !c.archived))}><IcArchive size={19} className="text-muted" /> {c.archived ? 'Arşivden çıkar' : 'Arşivle'}</button>
        {!c.archived && <button role="menuitem" className={it} onClick={close(() => a.pin([convId], !c.pinned))}><IcPin size={19} className="text-muted" /> {c.pinned ? 'Sabitlemeyi kaldır' : 'Sohbeti sabitle'}</button>}
        {muted ? <button role="menuitem" className={it} onClick={close(() => a.unmute([convId]))}><IcBell size={19} className="text-muted" /> Bildirimleri aç</button>
          : <button role="menuitem" className={it} onClick={() => setDlg('mute')}><IcMute size={19} className="text-muted" /> Bildirimleri sessize al</button>}
        <button role="menuitem" className={it} onClick={close(() => a.toggleRead([convId]))}><IcCheck2 size={19} className="text-muted" /> {unread ? 'Okundu olarak işaretle' : 'Okunmadı olarak işaretle'}</button>
        <button role="menuitem" className={it} onClick={close(() => a.lock(convId, !c.locked))}><IcLock size={19} className="text-muted" /> {c.locked ? 'Kilidi kaldır' : 'Sohbeti kilitle'}</button>
        {onSelect && <button role="menuitem" className={it} onClick={close(onSelect)}><span className="flex h-[19px] w-[19px] items-center justify-center rounded border-[1.8px] border-muted" /> Seç</button>}
        <div className="my-1 border-t border-line" />
        {c.type === 'direct' && c.peer && !e.isSelf(c) && !e.blocked.has(c.peer) && <button role="menuitem" className={`${it} text-danger`} onClick={close(() => a.block(c.peer!))}><IcBlock size={19} /> Engelle</button>}
        {c.type === 'group' && !c.left && <button role="menuitem" className={`${it} text-danger`} onClick={close(() => a.leave(convId))}><IcLogout size={19} /> Gruptan çık</button>}
        <button role="menuitem" className={`${it} text-danger`} onClick={close(() => a.clear(convId))}><IcTrash size={19} /> Sohbeti temizle</button>
        <button role="menuitem" className={`${it} text-danger`} onClick={() => setDlg('delete')}><IcTrash size={19} /> Sohbeti sil</button>
      </div>
    </div>
  );
}
