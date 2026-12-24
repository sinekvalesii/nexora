import { useEffect, useState } from 'react';
import type { Attachment, Message } from '../../core/types';
import { MuteDialog } from './ConvActions';
import { ReportDialog } from './ReportDialog';
import { toastError as tErr } from '../toast';
import { bytes, listTime } from '../format';
import { IcFile } from './icons';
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
  const [add, setAdd] = useState('');
  const [muteDlg, setMuteDlg] = useState(false);
  const [shared, setShared] = useState<Awaited<ReturnType<typeof e.sharedMedia>> | null>(null);
  const [tab, setTab] = useState<'media' | 'docs' | 'links' | null>(null);
  useEffect(() => { void e.sharedMedia(convId).then(setShared); }, [convId, e.version]); // eslint-disable-line
  const [rename, setRename] = useState(c.name ?? '');
  const title = e.titleOf(c);
  const self = e.isSelf(c);
  const [report, setReport] = useState(false);
  const blocked = c.peer ? e.blocked.has(c.peer) : false;
  const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) toast(ok); } catch (x) { toastError(x); } };

  return (
    <Modal title={c.channel ? 'Kanal bilgisi' : c.type === 'group' ? 'Grup bilgisi' : 'Kişi bilgisi'} onClose={onClose}>
      <div className="flex flex-col items-center gap-2 text-center">
        <Avatar name={title} userId={c.peer} hasAvatar={ct?.hasAvatar} group={c.type === 'group'} size={96} version={ct?.avatarV} />
        <h3 className="text-xl font-semibold">{title}</h3>
        {ct && <p className="text-sm text-muted">@{ct.username}</p>}
        {ct?.about && <p className="max-w-xs text-sm">{ct.about}</p>}
        {c.type === 'group' && <p className="text-sm text-muted">{c.channel ? `${c.count ?? c.members?.length ?? 0} abone` : `${c.members?.length ?? 0} üye`}</p>}
      </div>

      {shared && (shared.media.length + shared.docs.length + shared.links.length > 0) && (
        <div className="mt-5">
          <button className="flex w-full items-center justify-between py-1 text-[14px]" onClick={() => setTab(tab ? null : 'media')}><span className="text-muted">Medya, bağlantılar ve belgeler</span><span className="text-faint tabular">{shared.media.length + shared.docs.length + shared.links.length} ›</span></button>
          {!tab && shared.media.length > 0 && <div className="mt-2 grid grid-cols-4 gap-1">{shared.media.slice(0, 4).map((m) => <Thumb key={m.id} m={m} />)}</div>}
          {tab && (
            <div className="mt-2">
              <div className="mb-2 flex gap-2 text-[13px]">{([['media', `Medya ${shared.media.length}`], ['docs', `Belgeler ${shared.docs.length}`], ['links', `Bağlantılar ${shared.links.length}`]] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`rounded-full px-3 py-1 ${tab === k ? 'bg-accent/15 text-accent' : 'bg-card text-muted'}`}>{l}</button>)}</div>
              {tab === 'media' && <div className="grid max-h-72 grid-cols-4 gap-1 overflow-y-auto">{shared.media.map((m) => <Thumb key={m.id} m={m} />)}</div>}
              {tab === 'docs' && <div className="max-h-72 overflow-y-auto">{shared.docs.flatMap((m) => m.attachments!.filter((a) => a.kind === 'file').map((a) => <DocRow key={a.mediaId} a={a} ts={m.ts} />))}</div>}
              {tab === 'links' && <div className="max-h-72 space-y-1 overflow-y-auto">{shared.links.flatMap((m) => (m.text!.match(/https?:\/\/[^\s<]+/g) ?? []).map((u, i) => <a key={m.id + i} href={u} target="_blank" rel="noopener noreferrer nofollow" className="block truncate rounded-md bg-card px-3 py-2 text-[13.5px] text-read hover:underline">{u}</a>))}</div>}
            </div>
          )}
        </div>
      )}
      <div className="-mx-5 mt-5 divide-y divide-line border-y border-line">
        {c.type === 'direct' && !self && <button className="row-btn" onClick={onSafety}><IcShield className="text-accent" /> <span className="flex-1 text-sm">Güvenlik numarasını doğrula</span></button>}
        <div className="flex items-center gap-3 px-4 py-3">
          <IcTimer className="text-muted" /><span className="flex-1 text-sm">Kaybolan mesajlar</span>
          <select className="input w-auto py-1.5" value={c.timer ?? 0} disabled={c.left} onChange={(x) => void run(() => e.setTimer(convId, Number(x.target.value)))} aria-label="Kaybolan mesaj süresi">
            {TIMERS.map(([s, l]) => <option key={s} value={s}>{l}</option>)}
          </select>
        </div>
        <div className="px-4">
          <Toggle label="Bildirimleri sessize al" hint={e.isMuted(c) && c.mutedUntil ? `${new Date(c.mutedUntil).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} tarihine kadar` : undefined} checked={e.isMuted(c)} onChange={(v) => (v ? setMuteDlg(true) : void e.setConvFlags(convId, { muted: false }))} />
          <Toggle label="Sohbeti sabitle" checked={!!c.pinned} onChange={(v) => void e.setConvFlags(convId, { pinned: v })} />
          <Toggle label="Arşivle" checked={!!c.archived} onChange={(v) => void e.setConvFlags(convId, { archived: v })} />
          <Toggle label="Sohbeti kilitle" hint="Listede görünmez, parolanızla açılır; bildirimde ad ve içerik gösterilmez." checked={!!c.locked} onChange={(v) => void e.setConvFlags(convId, { locked: v }).catch(tErr)} />
        </div>
      </div>

      {c.type === 'group' && (
        <div className="mt-5 space-y-3">
          {isAdmin && !c.left && (<>
            <div className="flex gap-2"><input className="input" value={rename} maxLength={64} onChange={(x) => setRename(x.target.value)} aria-label={c.channel ? "Kanal adı" : "Grup adı"} />
              <button className="btn-ghost border border-line" disabled={!rename.trim() || rename === c.name} onClick={() => void run(() => e.updateGroup(convId, { name: rename }), 'Ad güncellendi')}>Kaydet</button></div>
            <div className="flex gap-2"><input className="input" placeholder="@kullanici ekle" value={add} onChange={(x) => setAdd(x.target.value)} autoCapitalize="none" aria-label="Üye ekle" />
              <button className="btn-ghost border border-line" disabled={!add.trim()} onClick={() => void run(async () => { await e.updateGroup(convId, { add: [add] }); setAdd(''); }, 'Üye eklendi')}><IcPlus size={18} /></button></div>
          </>)}
          {isAdmin && !c.left && <InviteBox convId={convId} />}
          {c.channel && !isAdmin && <p className="text-xs leading-relaxed text-muted">Aboneler birbirini göremez. Yöneticiler abone listesini, tepkinizi ve ankette verdiğiniz oyu görür.</p>}
          <p className="label">{c.channel ? (isAdmin ? 'Aboneler' : 'Yöneticiler') : 'Üyeler'}</p>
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
        {c.type === 'direct' && c.peer && !self && <>
          <button className="row-btn text-danger" onClick={() => blocked ? void run(() => e.setBlocked(c.peer!, false), 'Engel kaldırıldı') : setConfirm('block')}><IcBlock /> <span className="text-sm">{blocked ? 'Engeli kaldır' : `${title} adlı kişiyi engelle`}</span></button>
          <button className="row-btn text-danger" onClick={() => setReport(true)}><IcFlag /> <span className="text-sm">Bildir</span></button>
        </>}
        {c.type === 'group' && !c.left && <button className="row-btn text-danger" onClick={() => setConfirm('leave')}><IcLogout /> <span className="text-sm">{c.channel ? 'Kanaldan ayrıl' : 'Gruptan çık'}</span></button>}
        <button className="row-btn text-danger" onClick={() => setConfirm('clear')}><IcTrash /> <span className="text-sm">Sohbeti temizle</span></button>
        <button className="row-btn text-danger" onClick={() => setConfirm('delete')}><IcTrash /> <span className="text-sm">Sohbeti sil</span></button>
      </div>

      {confirm && (
        <div className="mt-4 rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm">
          <p className="mb-3">{({ clear: 'Bu cihazdaki tüm mesajlar silinsin mi?', delete: 'Sohbet ve tüm mesajları bu cihazdan silinsin mi?', leave: c.channel ? 'Kanaldan ayrılmak istiyor musunuz?' : 'Gruptan çıkmak istiyor musunuz?', block: 'Engellenen kişi size mesaj gönderemez ve çevrimiçi durumunuzu göremez.' } as const)[confirm]}</p>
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
      {report && c.peer && <ReportDialog userId={c.peer} onClose={() => setReport(false)} />}
      {muteDlg && <MuteDialog count={1} onPick={(ms) => void e.setConvFlags(convId, { muted: true, mutedUntil: ms ? Date.now() + ms : undefined })} onClose={() => setMuteDlg(false)} />}
    </Modal>
  );
}

/** Davet bağlantısı: sır adresin # kısmındadır, sunucuya gitmez. Katılma isteğini yöneticinin cihazı otomatik onaylar. */
function InviteBox({ convId }: { convId: ConvId }) {
  const e = useEngine(); const url = e.inviteLink(convId, location.origin); const [qr, setQr] = useState('');
  useEffect(() => { setQr(''); }, [url]);
  const share = async () => { try { if (navigator.share) await navigator.share({ title: e.titleOf(e.convs.get(convId)!), url: url! }); else { await navigator.clipboard.writeText(url!); toast('Bağlantı kopyalandı'); } } catch (x: any) { if (x?.name !== 'AbortError') toastError(x); } };
  if (!url) return <button className="btn-ghost w-full border border-line" onClick={() => void e.setInvite(convId).catch(toastError)}>Davet bağlantısı oluştur</button>;
  return (
    <div className="rounded-xl bg-card/60 p-3.5"><p className="label">Davet bağlantısı</p><p className="line-clamp-2 break-all text-[13px] text-muted" data-invite>{url}</p>
      <div className="mt-2.5 flex flex-wrap gap-2 text-[13.5px]"><button className="btn-primary px-3 py-1.5" onClick={() => void share()}>Paylaş</button>
        <button className="btn-ghost border border-line px-3 py-1.5" onClick={() => void (qr ? setQr('') : import('qrcode').then(({ default: Q }) => Q.toDataURL(url, { margin: 1, width: 220 })).then(setQr))}>QR</button>
        <button className="btn-ghost border border-line px-3 py-1.5" onClick={() => void e.setInvite(convId).then(() => toast('Yenilendi. Eski bağlantı artık çalışmaz.')).catch(toastError)}>Yenile</button>
        <button className="btn-ghost px-3 py-1.5 text-danger" onClick={() => void e.setInvite(convId, null).then(() => toast('Bağlantı kapatıldı')).catch(toastError)}>Kapat</button></div>
      {qr && <div className="mt-3 flex justify-center rounded-xl bg-white p-3"><img src={qr} alt="Davet QR kodu" width={220} height={220} /></div>}
      <p className="mt-2.5 text-xs leading-relaxed text-muted">Bağlantıyı bilen herkes katılabilir. Kişiler, siz uygulamayı açtığınızda eklenir.</p></div>
  );
}

function Thumb({ m }: { m: Message }) {
  const e = useEngine();
  const a = m.attachments!.find((x) => x.kind === 'image' || x.kind === 'video')!;
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let u: string | undefined; let alive = true;
    if (a.kind === 'image') e.fetchAttachment(a).then((b) => { if (alive) { u = URL.createObjectURL(b); setUrl(u); } }).catch(() => {});
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [a.mediaId]); // eslint-disable-line
  return (
    <button className="relative aspect-square overflow-hidden rounded-md bg-card" onClick={() => url && window.open(url, '_blank', 'noopener')} aria-label={a.kind === 'video' ? 'Video' : 'Fotoğraf'}>
      {(url || a.thumb) && <img src={url ?? a.thumb} alt="" className={`h-full w-full object-cover ${url ? '' : 'blur-sm'}`} />}
      {a.kind === 'video' && <span className="absolute inset-0 flex items-center justify-center text-white/90">▶</span>}
    </button>
  );
}
function DocRow({ a, ts }: { a: Attachment; ts: number }) {
  const e = useEngine();
  const dl = async () => { const b = await e.fetchAttachment(a); const u = URL.createObjectURL(new Blob([b], { type: 'application/octet-stream' })); const l = document.createElement('a'); l.href = u; l.download = a.name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
  return <button className="flex w-full items-center gap-3 rounded-md px-1 py-2 text-left hover:bg-white/5" onClick={() => void dl()}><IcFile size={20} className="shrink-0 text-muted" /><span className="min-w-0 flex-1"><span className="block truncate text-[14px]">{a.name}</span><span className="text-[12px] text-faint">{bytes(a.size)} · {listTime(ts)}</span></span></button>;
}
