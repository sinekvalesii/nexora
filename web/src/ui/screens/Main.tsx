import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useEngine } from '../useEngine';
import type { Conversation, ConvId, Message } from '../../core/types';
import { Avatar } from '../components/Avatar';
import { Wordmark } from '../components/Logo';
import { listTime } from '../format';
import { IcArchive, IcChat, IcGroup, IcLock, IcMore, IcMute, IcPin, IcSearch, IcSettings, IcShield } from '../components/icons';
import { ChatView } from '../components/ChatView';
import { NewChat, NewGroup } from '../components/NewChat';
import { notify } from '../notify';
import { Toaster } from '../toast';

const Settings = lazy(() => import('./Settings'));

type Filter = 'all' | 'unread' | 'groups' | 'archived';

export default function Main({ onLock, onLogout }: { onLock: () => void; onLogout: () => Promise<void> }) {
  const e = useEngine();
  const [active, setActive] = useState<ConvId | null>(null);
  const [panel, setPanel] = useState<null | 'settings' | 'new' | 'group'>(null);
  const [jump, setJump] = useState<string | undefined>();

  useEffect(() => {
    e.onNotify = (n) => notify(e, n, () => setActive(n.convId));
    return () => { e.onNotify = undefined; };
  }, [e]);
  useEffect(() => { void e.openConv(active); }, [e, active]);
  useEffect(() => {
    const onPop = () => setActive(null);
    if (active) { history.pushState({ c: 1 }, ''); window.addEventListener('popstate', onPop); }
    return () => window.removeEventListener('popstate', onPop);
  }, [active]);

  const open = (id: ConvId, msgId?: string) => { setJump(msgId); setActive(id); };

  return (
    <div className="flex h-dvh overflow-hidden bg-night">
      <aside className={`${active ? 'hidden md:flex' : 'flex'} w-full flex-col border-r border-line bg-panel md:w-[380px] lg:w-[420px]`}>
        <Sidebar active={active} onOpen={open} onSettings={() => setPanel('settings')} onNew={() => setPanel('new')} onGroup={() => setPanel('group')} onLock={onLock} />
      </aside>
      <main className={`${active ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {active && e.convs.has(active) ? <ChatView key={active} convId={active} jumpTo={jump} onBack={() => history.back()} onOpen={open} /> : <Empty />}
      </main>
      {panel === 'new' && <NewChat onClose={() => setPanel(null)} onOpen={(id) => { setPanel(null); open(id); }} />}
      {panel === 'group' && <NewGroup onClose={() => setPanel(null)} onOpen={(id) => { setPanel(null); open(id); }} />}
      <Toaster />
      {panel === 'settings' && <Suspense fallback={null}><Settings onClose={() => setPanel(null)} onLogout={onLogout} onLock={onLock} /></Suspense>}
    </div>
  );
}

function Empty() {
  return (
    <div className="chat-bg flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <Wordmark />
      <p className="max-w-sm text-sm text-muted">Bir sohbet seçin veya yeni bir sohbet başlatın.</p>
      <p className="flex items-center gap-1.5 text-xs text-muted"><IcLock size={14} /> Kişisel mesajlarınız uçtan uca şifrelidir.</p>
    </div>
  );
}

function Sidebar({ active, onOpen, onSettings, onNew, onGroup, onLock }: { active: ConvId | null; onOpen: (id: ConvId, msg?: string) => void; onSettings: () => void; onNew: () => void; onGroup: () => void; onLock: () => void }) {
  const e = useEngine();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Message[]>([]);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => { void e.search(q).then(setHits); }, 250);
    return () => clearTimeout(t);
  }, [q, e]);

  const titleOf = (c: Conversation) => (c.type === 'group' ? c.name ?? 'Grup' : e.contacts.get(c.peer!)?.displayName ?? '…');
  const list = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('tr');
    return [...e.convs.values()]
      .filter((c) => (filter === 'archived' ? c.archived : !c.archived))
      .filter((c) => (filter === 'unread' ? c.unread > 0 : filter === 'groups' ? c.type === 'group' : true))
      .filter((c) => !needle || titleOf(c).toLocaleLowerCase('tr').includes(needle) || (c.type === 'direct' && e.contacts.get(c.peer!)?.username.includes(needle)))
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.lastTs - a.lastTs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.version, filter, q]);
  const archivedCount = useMemo(() => [...e.convs.values()].filter((c) => c.archived).length, [e.version]);

  const parent = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: list.length, getScrollElement: () => parent.current, estimateSize: () => 72, overscan: 8 });

  return (
    <>
      <header className="flex items-center justify-between gap-2 px-4 py-3">
        <Wordmark />
        <div className="flex items-center">
          <button className="icon-btn" onClick={onNew} aria-label="Yeni sohbet" title="Yeni sohbet"><IcChat /></button>
          <div className="relative">
            <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="Menü" aria-expanded={menu}><IcMore /></button>
            {menu && (
              <div className="absolute right-0 top-11 z-30 w-52 overflow-hidden rounded-xl border border-line bg-card py-1 shadow-2xl" onClick={() => setMenu(false)}>
                <button className="row-btn py-2.5 text-sm" onClick={onGroup}><IcGroup size={18} /> Yeni grup</button>
                <button className="row-btn py-2.5 text-sm" onClick={() => setFilter('archived')}><IcArchive size={18} /> Arşiv</button>
                <button className="row-btn py-2.5 text-sm" onClick={onSettings}><IcSettings size={18} /> Ayarlar</button>
                <button className="row-btn py-2.5 text-sm" onClick={onLock}><IcLock size={18} /> Şimdi kilitle</button>
              </div>
            )}
          </div>
        </div>
      </header>
      {e.connection !== 'online' && (
        <div className="mx-3 mb-2 rounded-lg bg-warn/10 px-3 py-2 text-xs text-warn" role="status">{e.connection === 'connecting' ? 'Bağlanıyor…' : 'Çevrimdışı — mesajlar bağlantı gelince gönderilecek'}</div>
      )}
      <div className="px-3 pb-2">
        <label className="relative block">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"><IcSearch size={18} /></span>
          <input className="input rounded-full border-transparent bg-card pl-10" placeholder="Sohbetlerde ve mesajlarda ara" value={q} onChange={(x) => setQ(x.target.value)} aria-label="Ara" />
        </label>
        <div className="mt-2.5 flex gap-2 overflow-x-auto text-xs">
          {([['all', 'Tümü'], ['unread', 'Okunmamış'], ['groups', 'Gruplar'], ['archived', `Arşiv${archivedCount ? ` (${archivedCount})` : ''}`]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={`focus-ring whitespace-nowrap rounded-full px-3 py-1.5 font-medium transition-colors ${filter === k ? 'bg-accent/20 text-accent' : 'bg-card text-muted hover:text-ink'}`}>{l}</button>
          ))}
        </div>
      </div>
      <div ref={parent} className="flex-1 overflow-y-auto" role="list">
        {list.length === 0 && !hits.length && (
          <div className="px-6 py-12 text-center text-sm text-muted">
            {filter === 'archived' ? 'Arşivlenmiş sohbet yok.' : q ? 'Sonuç bulunamadı.' : <>Henüz sohbet yok.<br /><button onClick={onNew} className="mt-3 font-semibold text-accent hover:underline">Kullanıcı adıyla sohbet başlat</button></>}
          </div>
        )}
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((it) => {
            const c = list[it.index];
            return <div key={c.id} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${it.start}px)` }}><ConvRow c={c} title={titleOf(c)} active={active === c.id} onClick={() => onOpen(c.id)} /></div>;
          })}
        </div>
        {hits.length > 0 && (
          <div className="border-t border-line pb-4">
            <p className="label px-4 pt-4">Mesajlar</p>
            {hits.map((m) => { const c = e.convs.get(m.convId); if (!c) return null; return (
              <button key={m.id} className="row-btn" onClick={() => onOpen(m.convId, m.id)}>
                <div className="min-w-0 flex-1"><div className="flex justify-between text-sm"><span className="truncate font-medium">{titleOf(c)}</span><span className="text-xs text-muted">{listTime(m.ts)}</span></div>
                  <p className="truncate text-sm text-muted"><Highlight text={e.previewOf(m)} q={q} /></p></div>
              </button>); })}
          </div>
        )}
      </div>
      <footer className="flex items-center justify-center gap-1.5 border-t border-line py-2 text-[11px] text-muted"><IcShield size={12} /> Uçtan uca şifreli</footer>
    </>
  );
}

function Highlight({ text, q }: { text: string; q: string }) {
  const i = text.toLocaleLowerCase('tr').indexOf(q.trim().toLocaleLowerCase('tr'));
  if (i < 0) return <>{text}</>;
  const s = Math.max(0, i - 20);
  return <>{s > 0 && '…'}{text.slice(s, i)}<mark className="rounded bg-accent/30 text-ink">{text.slice(i, i + q.trim().length)}</mark>{text.slice(i + q.trim().length)}</>;
}

function ConvRow({ c, title, active, onClick }: { c: Conversation; title: string; active: boolean; onClick: () => void }) {
  const e = useEngine();
  const ct = c.peer ? e.contacts.get(c.peer) : undefined;
  const typing = (e.typing.get(c.id)?.size ?? 0) > 0;
  const online = c.peer ? e.presence.get(c.peer)?.online : false;
  return (
    <button role="listitem" onClick={onClick} className={`focus-ring flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors ${active ? 'bg-card' : 'hover:bg-card/50'}`}>
      <div className="relative">
        <Avatar name={title} userId={c.peer} hasAvatar={ct?.hasAvatar} group={c.type === 'group'} size={48} version={ct?.updated} />
        {online && <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-panel bg-accent" aria-label="çevrimiçi" />}
      </div>
      <div className="min-w-0 flex-1 border-b border-line/60 pb-2.5 pt-0.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate font-medium">{title}</span>
          <span className={`shrink-0 text-xs ${c.unread ? 'font-semibold text-accent' : 'text-muted'}`}>{c.lastTs ? listTime(c.lastTs) : ''}</span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <span className={`truncate text-sm ${typing ? 'text-accent' : 'text-muted'}`}>
            {typing ? 'yazıyor…' : c.draft ? <><span className="text-accent">Taslak: </span>{c.draft}</> : <>{c.type === 'group' && c.lastAuthor && c.lastAuthor !== 'system' ? `${e.nameOf(c.lastAuthor)}: ` : ''}{c.lastPreview || (c.type === 'group' ? 'Grup oluşturuldu' : 'Mesaj yok')}</>}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-muted">
            {c.muted && <IcMute size={14} />}{c.pinned && <IcPin size={14} />}
            {c.unread > 0 && <span className="min-w-5 rounded-full bg-accent px-1.5 text-center text-xs font-bold leading-5 text-night">{c.unread > 99 ? '99+' : c.unread}</span>}
          </span>
        </div>
      </div>
    </button>
  );
}
