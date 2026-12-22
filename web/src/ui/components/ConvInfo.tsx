import { useState } from 'react';
import { useEngine } from '../useEngine';
import type { ConvId } from '../../core/types';
import { Avatar } from './Avatar';
import { Modal, Toggle } from './Modal';
import { IcBlock, IcFlag, IcLogout, IcShield, IcTimer, IcTrash, IcPlus } from './icons';
import { toast, toastError } from '../toast';

export const TIMERS: [number, string][] = [[0, 'Kapalı'], [300, '5 dakika'], [3600, '1 saat'], [86400, '24 saat'], [604800, '7 gün'], [7776000, '90 gün']];

export function ConvInfo({ convId, onClose, onSafety, onOpen, onDeleted }: { convId: ConvId; onClose: () => void; onSafety: () => void; onOpen: (id: ConvId) => void; onDeleted: () => void }) {
  const e = useEngine();
  const c = e.convs.get(convId)!;
  const ct = c.peer ? e.contacts.get(c.peer) : undefined;
  const isAdmin = c.type === 'group' && !!c.admins?.includes(e.account.userId);
  const [confirm, setConfirm] = useState<null | 'clear' | 'delete' | 'leave' | 'block'>(null);
  const [add, setAdd] = useState(''); const [rename, setRename] = useState(c.name ?? '');
  const title = c.type === 'group' ? c.name ?? 'Grup' : ct?.displayName ?? '…';
  const blocked = c.peer ? e.blocked.has(c.peer) : false;
  const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) toast(ok); } catch (x) { toastError(x); } };

  return (
    <Modal title={c.type === 'group' ? 'Grup bilgisi' : 'Kişi bilgisi'} onClose={onClose}>
      <div className="flex flex-col items-center gap-2 text-center">
        <Avatar name={title} userId={c.peer} hasAvatar={ct?.hasAvatar} group={c.type === 'group'} size={96} version={ct?.avatarV} />
        <h3 className="text-xl font-semibold">{title}</h3>
        {ct && <p className="text-sm text-muted">@{ct.username}</p>}
        {ct?.about && <p className="max-w-xs text-sm">{ct.about}</p>}
        {c.type === 'group' && <p className="text-sm text-muted">{c.members?.length ?? 0} üye</p>}
      </div>

      <div className="-mx-5 mt-5 divide-y divide-line border-y border-line">
        {c.type === 'direct' && <button className="row-btn" onClick={onSafety}><IcShield className="text-accent" /> <span className="flex-1 text-sm">Güvenlik numarasını doğrula</span></button>}
        <div className="flex items-center gap-3 px-4 py-3">
          <IcTimer className="text-muted" /><span className="flex-1 text-sm">Kaybolan mesajlar</span>
          <select className="input w-auto py-1.5" value={c.timer ?? 0} disabled={c.left} onChange={(x) => void run(() => e.setTimer(convId, Number(x.target.value)))} aria-label="Kaybolan mesaj süresi">
            {TIMERS.map(([s, l]) => <option key={s} value={s}>{l}</option>)}
          </select>
        </div>
        <div className="px-4">
          <Toggle label="Bildirimleri sessize al" checked={!!c.muted} onChange={(v) => void e.setConvFlags(convId, { muted: v })} />
          <Toggle label="Sohbeti sabitle" checked={!!c.pinned} onChange={(v) => void e.setConvFlags(convId, { pinned: v })} />
          <Toggle label="Arşivle" checked={!!c.archived} onChange={(v) => void e.setConvFlags(convId, { archived: v })} />
        </div>
      </div>

      {c.type === 'group' && (
        <div className="mt-5 space-y-3">
          {isAdmin && !c.left && (<>
            <div className="flex gap-2"><input className="input" value={rename} maxLength={64} onChange={(x) => setRename(x.target.value)} aria-label="Grup adı" />
              <button className="btn-ghost border border-line" disabled={!rename.trim() || rename === c.name} onClick={() => void run(() => e.updateGroup(convId, { name: rename }), 'Grup adı güncellendi')}>Kaydet</button></div>
            <div className="flex gap-2"><input className="input" placeholder="@kullanici ekle" value={add} onChange={(x) => setAdd(x.target.value)} autoCapitalize="none" aria-label="Üye ekle" />
              <button className="btn-ghost border border-line" disabled={!add.trim()} onClick={() => void run(async () => { await e.updateGroup(convId, { add: [add] }); setAdd(''); }, 'Üye eklendi')}><IcPlus size={18} /></button></div>
          </>)}
          <p className="label">Üyeler</p>
          <div className="-mx-5">
            {(c.members ?? []).map((m) => { const mc = e.contacts.get(m); const me = m === e.account.userId; return (
              <div key={m} className="flex items-center gap-3 px-5 py-2">
                <Avatar name={me ? e.account.displayName : mc?.displayName ?? '…'} userId={m} hasAvatar={mc?.hasAvatar} size={36} version={mc?.avatarV} />
                <button className="min-w-0 flex-1 text-left" disabled={me} onClick={() => mc && void e.startDirect(mc.username).then((id) => { onClose(); onOpen(id); })}>
                  <div className="truncate text-sm font-medium">{me ? 'Siz' : mc?.displayName ?? '…'}</div>
                  {c.admins?.includes(m) && <div className="text-xs text-accent">Yönetici</div>}
                </button>
                {isAdmin && !me && !c.left && (
                  <div className="flex gap-1">
                    {!c.admins?.includes(m) && <button className="btn-ghost px-2 py-1 text-xs" onClick={() => void run(() => e.updateGroup(convId, { promote: m }))}>Yönetici yap</button>}
                    <button className="btn-ghost px-2 py-1 text-xs text-danger" onClick={() => void run(() => e.updateGroup(convId, { remove: [m] }))}>Çıkar</button>
                  </div>
                )}
              </div>); })}
          </div>
        </div>
      )}

      <div className="-mx-5 mt-5 border-t border-line">
        {c.type === 'direct' && c.peer && <>
          <button className="row-btn text-danger" onClick={() => blocked ? void run(() => e.setBlocked(c.peer!, false), 'Engel kaldırıldı') : setConfirm('block')}><IcBlock /> <span className="text-sm">{blocked ? 'Engeli kaldır' : `${title} adlı kişiyi engelle`}</span></button>
          <button className="row-btn text-danger" onClick={() => void run(() => e.report(c.peer!, 'spam'), 'Bildirildi. Mesaj içerikleri paylaşılmaz.')}><IcFlag /> <span className="text-sm">Bildir</span></button>
        </>}
        {c.type === 'group' && !c.left && <button className="row-btn text-danger" onClick={() => setConfirm('leave')}><IcLogout /> <span className="text-sm">Gruptan çık</span></button>}
        <button className="row-btn text-danger" onClick={() => setConfirm('clear')}><IcTrash /> <span className="text-sm">Sohbeti temizle</span></button>
        <button className="row-btn text-danger" onClick={() => setConfirm('delete')}><IcTrash /> <span className="text-sm">Sohbeti sil</span></button>
      </div>

      {confirm && (
        <div className="mt-4 rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm">
          <p className="mb-3">{({ clear: 'Bu cihazdaki tüm mesajlar silinsin mi?', delete: 'Sohbet ve tüm mesajları bu cihazdan silinsin mi?', leave: 'Gruptan çıkmak istiyor musunuz?', block: 'Engellenen kişi size mesaj gönderemez ve çevrimiçi durumunuzu göremez.' } as const)[confirm]}</p>
          <div className="flex gap-2">
            <button className="btn-danger flex-1" onClick={() => void run(async () => {
              if (confirm === 'clear') await e.clearConv(convId);
              if (confirm === 'delete') { onDeleted(); await e.deleteConv(convId); return; }
              if (confirm === 'leave') await e.updateGroup(convId, { leave: true });
              if (confirm === 'block') await e.setBlocked(c.peer!, true);
              setConfirm(null);
            })}>Onayla</button>
            <button className="btn-ghost flex-1" onClick={() => setConfirm(null)}>Vazgeç</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
