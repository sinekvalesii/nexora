import { FormEvent, useState } from 'react';
import { useEngine } from '../useEngine';
import type { ConvId } from '../../core/types';
import { ErrorText, Modal } from './Modal';
import { Avatar } from './Avatar';
import { IcClose, IcGroup } from './icons';

export function NewChat({ onClose, onOpen, onGroup }: { onClose: () => void; onOpen: (id: ConvId) => void; onGroup?: () => void }) {
  const e = useEngine();
  const [u, setU] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); setErr(''); setBusy(true);
    try { onOpen(await e.startDirect(u)); } catch (x: any) { setErr(x.status === 404 ? 'Bu kullanıcı adıyla kimse bulunamadı' : x.message); } finally { setBusy(false); }
  };
  const recent = [...e.contacts.values()].filter((c) => !c.blocked && c.username && !e.convs.get(`d:${c.userId}`)?.request).sort((a, b) => a.displayName.localeCompare(b.displayName, 'tr')).slice(0, 50);
  return (
    <Modal title="Yeni sohbet" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <label className="label" htmlFor="nc-u">Kullanıcı adı</label>
        <div className="flex gap-2"><input id="nc-u" className="input" placeholder="@kullanici" value={u} onChange={(x) => setU(x.target.value)} required autoCapitalize="none" autoCorrect="off" />
          <button className="btn-primary" disabled={busy}>Başlat</button></div>
        <p className="text-xs text-muted">Gizliliğiniz için kullanıcı dizini yoktur; kişiyi tam kullanıcı adıyla bulursunuz.</p>
        <ErrorText>{err}</ErrorText>
      </form>
      {onGroup && <button className="row-btn -mx-5 mt-4 w-[calc(100%+2.5rem)] gap-4" onClick={onGroup}><span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-night"><IcGroup size={20} /></span><span className="text-[15.5px]">Yeni grup veya kanal</span></button>}
      {recent.length > 0 && <div className="-mx-5 mt-3 border-t border-line pt-3">
        <p className="label px-5">Kişiler</p>
        {recent.map((c) => <button key={c.userId} className="row-btn" onClick={() => void e.startDirect(c.username).then(onOpen)}>
          <Avatar name={c.displayName} userId={c.userId} hasAvatar={c.hasAvatar} size={40} version={c.avatarV} />
          <div className="min-w-0"><div className="truncate text-sm font-medium">{c.userId === e.account.userId ? 'Kendime notlar' : c.displayName}</div><div className="truncate text-xs text-muted">@{c.username}</div></div></button>)}
      </div>}
    </Modal>
  );
}

export function NewGroup({ onClose, onOpen }: { onClose: () => void; onOpen: (id: ConvId) => void }) {
  const e = useEngine();
  const [name, setName] = useState(''); const [member, setMember] = useState(''); const [members, setMembers] = useState<string[]>([]);
  const [channel, setChannel] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const add = async () => {
    const m = member.trim().replace(/^@/, '').toLowerCase(); if (!m || members.includes(m)) return;
    setErr('');
    try { await e.api.get(`/v1/users/by-username/${encodeURIComponent(m)}`); setMembers([...members, m]); setMember(''); } catch { setErr(`@${m} bulunamadı`); }
  };
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); if (!members.length && !channel) return setErr('En az bir üye ekleyin');
    setBusy(true); setErr('');
    try { onOpen(await e.createGroup(name, members, channel)); } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <Modal title={channel ? 'Yeni kanal' : 'Yeni grup'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="flex gap-2 rounded-full bg-card p-1 text-[14px]" role="tablist">{([[false, 'Grup'], [true, 'Kanal']] as const).map(([k, l]) => <button key={l} type="button" role="tab" aria-selected={channel === k} className={`flex-1 rounded-full py-1.5 ${channel === k ? 'bg-accent font-medium text-night' : 'text-muted'}`} onClick={() => setChannel(k)}>{l}</button>)}</div>
        <div><label className="label" htmlFor="g-n">{channel ? 'Kanal adı' : 'Grup adı'}</label><input id="g-n" className="input" required maxLength={64} value={name} onChange={(x) => setName(x.target.value)} /></div>
        <div><label className="label" htmlFor="g-m">{channel ? 'Abone ekle (isteğe bağlı)' : 'Üye ekle'}</label>
          <div className="flex gap-2"><input id="g-m" className="input" placeholder="@kullanici" value={member} onChange={(x) => setMember(x.target.value)} onKeyDown={(x) => { if (x.key === 'Enter') { x.preventDefault(); void add(); } }} autoCapitalize="none" />
            <button type="button" className="btn-ghost border border-line" onClick={() => void add()}>Ekle</button></div></div>
        {members.length > 0 && <div className="flex flex-wrap gap-2">{members.map((m) => <span key={m} className="inline-flex items-center gap-1 rounded-full bg-card py-1 pl-3 pr-1 text-sm">@{m}<button type="button" className="rounded-full p-1 text-muted hover:text-ink" aria-label={`${m} kaldır`} onClick={() => setMembers(members.filter((x) => x !== m))}><IcClose size={14} /></button></span>)}</div>}
        {channel && <p className="text-xs text-muted">Kanala yalnızca yöneticiler yazar. Aboneler birbirini görmez ve davet bağlantısıyla katılır. En fazla 256 kişi.</p>}
        <p className="text-xs text-muted">Grup bilgileri (ad, üyeler) yalnızca üyelerin cihazlarında tutulur ve uçtan uca şifreli iletilir; sunucu grubu bilmez.</p>
        <ErrorText>{err}</ErrorText>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Oluşturuluyor…' : channel ? 'Kanalı oluştur' : 'Grubu oluştur'}</button>
      </form>
    </Modal>
  );
}
