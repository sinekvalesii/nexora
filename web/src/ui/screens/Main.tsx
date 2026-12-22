import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useEngine } from '../useEngine';
import type { Conversation, ConvId, Message } from '../../core/types';
import { Avatar } from '../components/Avatar';
import { Logo } from '../components/Logo';
import { listTime } from '../format';
import { IcArchive, IcBack, IcCheck, IcGroup, IcStatus, IcChat, IcLock, IcMore, IcMute, IcPin, IcSearch, IcSettings, IcEdit, IcClose } from '../components/icons';
import { ChatView } from '../components/ChatView';
import { NewChat, NewGroup } from '../components/NewChat';
import { notify } from '../notify';
import { StatusList } from '../components/Status';
import { CallScreen } from '../components/CallScreen';
import { callsFor } from '../../core/calls';
import { Toaster } from '../toast';
import { Ticks } from '../components/Ticks';

const Settings = lazy(() => import('./Settings'));
const isNarrow = () => window.matchMedia('(max-width: 767px)').matches;

type Filter = 'all' | 'unread' | 'groups';

export default function Main({ onLock, onLogout }: { onLock: () => void; onLogout: () => Promise<void> }) {
  const e = useEngine();
  const [active, setActive] = useState<ConvId | null>(null);
  const [panel, setPanel] = useState<null | 'settings' | 'new' | 'group'>(null);
  const [view, setView] = useState<'chats' | 'status' | 'archived'>('chats');
  const unseenStatus = useMemo(() => e.statusGroups().recent.length, [e.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [jump, setJump] = useState<string | undefined>();

  useEffect(() => {
    e.onNotify = (n) => notify(e, n, () => setActive(n.convId));
    callsFor(e).onIncoming = (c) => {
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        const nt = new Notification(e.settings.notificationPreview ? e.nameOf(c.peer) : 'Nexora', { body: c.video ? 'Gelen görüntülü arama' : 'Gelen sesli arama', tag: `call-${c.id}`, requireInteraction: true, icon: '/icon-192.png' });
        nt.onclick = () => { window.focus(); nt.close(); };
      }
    };
    const vis = () => e.onVisible();
    document.addEventListener('visibilitychange', vis); window.addEventListener('focus', vis);
    return () => { e.onNotify = undefined; document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', vis); };
  }, [e]);
  useEffect(() => { void e.openConv(active); }, [e, active]);
  // Mobilde donanım/jest "geri" sohbeti kapatsın; masaüstünde geçmişe dokunma
  useEffect(() => {
    if (!active || !isNarrow()) return;
    history.pushState({ nx: 1 }, '');
    const onPop = () => setActive(null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [active]);
  const back = () => (isNarrow() && history.state?.nx ? history.back() : setActive(null));
  const open = (id: ConvId, msgId?: string) => { setJump(msgId); setActive(id); };

  return (
    <div className="app-h flex overflow-hidden bg-night">
      <aside className={`${active ? "hidden md:flex" : "flex"} relative safe-top w-full flex-col border-r border-line bg-panel md:w-[380px] lg:w-[420px]`}>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {view === 'archived' ? <ArchiveList active={active} onOpen={open} onBack={() => setView('chats')} />
            : view === 'status' ? <StatusList onBack={() => setView('chats')} />
            : <Sidebar active={active} onOpen={open} onSettings={() => setPanel('settings')} onNew={() => setPanel('new')} onGroup={() => setPanel('group')} onLock={onLock} onArchived={() => setView('archived')} onStatus={() => setView('status')} statusDot={unseenStatus > 0} />}
        </div>
        <nav className="safe-bottom flex shrink-0 border-t border-line bg-panel md:hidden" aria-label="Bölümler">
          {([['chats', 'Sohbetler', IcChat], ['status', 'Durum', IcStatus]] as const).map(([k, l, Icon]) => {
            const on = view === k || (k === 'chats' && view === 'archived');
            const badge = k === 'chats' ? [...e.convs.values()].filter((c) => c.unread > 0 && !c.archived).length : 0;
            return (
              <button key={k} className="focus-ring flex flex-1 flex-col items-center gap-1 pb-2 pt-2.5 text-[12px]" onClick={() => setView(k)} aria-current={on ? 'page' : undefined}>
                <span className={`relative flex h-8 w-16 items-center justify-center rounded-full transition-colors ${on ? 'bg-accent/20 text-ink' : 'text-muted'}`}>
                  <Icon size={21} />
                  {badge > 0 && <span className="absolute -top-1 right-2.5 min-w-[18px] rounded-full bg-accent px-1 text-center text-[11px] font-semibold leading-[18px] text-night">{badge}</span>}
                  {k === 'status' && unseenStatus > 0 && <span className="absolute right-4 top-1 h-2 w-2 rounded-full bg-accent" />}
                </span>
                <span className={on ? 'font-medium text-ink' : 'text-muted'}>{l}</span>
              </button>
            );
          })}
        </nav>
      </aside>
      <main className={`${active ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {active && e.convs.has(active) ? <ChatView key={active} convId={active} jumpTo={jump} onBack={back} onOpen={open} onClosed={() => setActive(null)} /> : <Empty />}
      </main>
      <Toaster />
      <CallScreen />
      {panel === 'new' && <NewChat onClose={() => setPanel(null)} onOpen={(id) => { setPanel(null); open(id); }} onGroup={() => setPanel('group')} />}
      {panel === 'group' && <NewGroup onClose={() => setPanel(null)} onOpen={(id) => { setPanel(null); open(id); }} />}
      {panel === 'settings' && <Suspense fallback={null}><Settings onClose={() => setPanel(null)} onLogout={onLogout} onLock={onLock} /></Suspense>}
    </div>
  );
}

function Empty() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center border-b-[6px] border-accent/70 bg-panel/60 p-8 text-center">
      <Logo size={72} />
      <h1 className="mt-6 text-[28px] font-light text-ink/90">Nexora</h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-muted">Mesajlarınızı bilgisayarınızdan gönderip alın. Bağlı cihazlarınızın tümü aynı sohbetleri gösterir; her biri kendi şifreleme anahtarını kullanır.</p>
      <p className="mt-auto flex items-center gap-1.5 pt-10 text-xs text-faint"><IcLock size={13} /> Kişisel mesajlarınız uçtan uca şifrelidir</p>
    </div>
  );
}

function useTitle() {
  const e = useEngine();
  return (c: Conversation) => (c.type === 'group' ? c.name ?? 'Grup' : e.contacts.get(c.peer!)?.displayName ?? (c.peer ? 'Kişi' : ''));
}

function Sidebar({ active, onOpen, onSettings, onNew, onGroup, onLock, onArchived, onStatus, statusDot }: { active: ConvId | null; onOpen: (id: ConvId, msg?: string) => void; onSettings: () => void; onNew: () => void; onGroup: () => void; onLock: () => void; onArchived: () => void; onStatus: () => void; statusDot: boolean }) {
  const e = useEngine();
  const titleOf = useTitle();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Message[]>([]);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => { void e.search(q).then(setHits); }, 220);
    return () => clearTimeout(t);
  }, [q, e]);

  const all = useMemo(() => [...e.convs.values()], [e.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const archivedList = all.filter((c) => c.archived);
  const archivedUnread = archivedList.filter((c) => c.unread > 0).length;
  const list = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('tr');
    return all
      .filter((c) => !c.archived)
      .filter((c) => (filter === 'unread' ? c.unread > 0 : filter === 'groups' ? c.type === 'group' : true))
      .filter((c) => !needle || titleOf(c).toLocaleLowerCase('tr').includes(needle) || (c.type === 'direct' && !!e.contacts.get(c.peer!)?.username.includes(needle)))
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.lastTs - a.lastTs);
  }, [all, filter, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const parent = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: list.length, getScrollElement: () => parent.current, estimateSize: () => 72, overscan: 10 });
  const showArchiveRow = !q && filter === 'all' && archivedList.length > 0;

  return (
    <>
      <header className="flex h-[60px] shrink-0 items-center justify-between gap-2 pl-5 pr-2.5">
        <h1 className="text-[22px] font-semibold tracking-[-0.01em]">Sohbetler</h1>
        <div className="flex items-center">
          <button className="icon-btn relative hidden md:inline-flex" onClick={onStatus} aria-label="Durum" title="Durum"><IcStatus />{statusDot && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-accent" />}</button>
          <button className="icon-btn hidden md:inline-flex" onClick={onNew} aria-label="Yeni sohbet" title="Yeni sohbet"><IcEdit /></button>
          <div className="relative">
            <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="Menü" aria-expanded={menu}><IcMore /></button>
            {menu && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setMenu(false)} />
                <div className="anim-pop absolute right-0 top-11 z-30 w-56 overflow-hidden rounded-xl bg-card py-1.5 shadow-[0_10px_40px_rgba(0,0,0,0.5)]" onClick={() => setMenu(false)} role="menu">
                  <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={onGroup}><IcGroup size={19} className="text-muted" /> Yeni grup</button>
                  <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={onArchived}><IcArchive size={19} className="text-muted" /> Arşivlenmiş</button>
                  <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={onSettings}><IcSettings size={19} className="text-muted" /> Ayarlar</button>
                  <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={onLock}><IcLock size={19} className="text-muted" /> Kilitle</button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>
      {e.connection !== 'online' && <ConnectionBar state={e.connection} />}
      <div className="px-3 pb-2">
        <label className="relative block">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint"><IcSearch size={17} /></span>
          <input className="input h-[38px] rounded-full py-0 pl-11 pr-9" placeholder="Ara" value={q} onChange={(x) => setQ(x.target.value)} aria-label="Sohbetlerde ve mesajlarda ara" enterKeyHint="search" />
          {q && <button className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-faint hover:text-ink" onClick={() => setQ('')} aria-label="Aramayı temizle"><IcClose size={15} /></button>}
        </label>
        {!q && (
          <div className="mt-2.5 flex gap-2 text-[13px]" role="tablist">
            {([['all', 'Tümü'], ['unread', 'Okunmamış'], ['groups', 'Gruplar']] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
                className={`focus-ring rounded-full px-3.5 py-1.5 font-medium transition-colors ${filter === k ? 'bg-accent/15 text-accent' : 'bg-card/70 text-muted hover:bg-card hover:text-ink'}`}>{l}</button>
            ))}
          </div>
        )}
      </div>
      <div ref={parent} className="relative flex-1 overflow-y-auto overscroll-contain">
        {showArchiveRow && (
          <button className="row-btn gap-4 py-3" onClick={onArchived}>
            <span className="flex w-[49px] justify-center text-accent"><IcArchive size={20} /></span>
            <span className="flex-1 text-[16px]">Arşivlenmiş</span>
            {archivedUnread > 0 ? <span className="text-xs font-semibold text-accent tabular">{archivedUnread}</span> : <span className="text-xs text-faint tabular">{archivedList.length}</span>}
          </button>
        )}
        {list.length === 0 && !hits.length && (
          <div className="px-8 py-14 text-center text-[14px] leading-relaxed text-muted">
            {q ? 'Sohbet bulunamadı.' : filter === 'unread' ? 'Okunmamış sohbet yok.' : filter === 'groups' ? 'Henüz bir gruba katılmadınız.' : <>Henüz sohbetiniz yok.<br /><button onClick={onNew} className="mt-4 btn-primary">Sohbet başlat</button></>}
          </div>
        )}
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((it) => {
            const c = list[it.index];
            return <div key={c.id} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${it.start}px)` }}><ConvRow c={c} title={titleOf(c)} active={active === c.id} onClick={() => onOpen(c.id)} /></div>;
          })}
        </div>
        {hits.length > 0 && (
          <div className="pb-6">
            <p className="px-5 pb-1 pt-4 text-[13px] font-medium text-accent">Mesajlar</p>
            {hits.map((m) => { const c = e.convs.get(m.convId); if (!c) return null; return (
              <button key={m.id} className="row-btn gap-0 py-2.5" onClick={() => onOpen(m.convId, m.id)}>
                <div className="min-w-0 flex-1"><div className="flex justify-between gap-3"><span className="truncate text-[15px]">{titleOf(c)}</span><span className="shrink-0 text-xs text-faint tabular">{listTime(m.ts)}</span></div>
                  <p className="truncate text-[14px] text-muted"><Highlight text={e.previewOf(m)} q={q} /></p></div>
              </button>); })}
          </div>
        )}
      </div>
      <button onClick={onNew} aria-label="Yeni sohbet" className="focus-ring absolute bottom-5 right-5 z-10 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-night shadow-[0_6px_20px_rgba(0,0,0,0.45)] transition-transform active:scale-95 md:hidden"><IcEdit size={22} /></button>
    </>
  );
}

function ArchiveList({ active, onOpen, onBack }: { active: ConvId | null; onOpen: (id: ConvId) => void; onBack: () => void }) {
  const e = useEngine();
  const titleOf = useTitle();
  const list = [...e.convs.values()].filter((c) => c.archived).sort((a, b) => b.lastTs - a.lastTs);
  return (
    <>
      <header className="flex h-[60px] shrink-0 items-center gap-3 px-2.5">
        <button className="icon-btn" onClick={onBack} aria-label="Geri"><IcBack /></button>
        <h1 className="text-[19px] font-medium">Arşivlenmiş</h1>
      </header>
      <p className="px-6 pb-3 text-center text-xs leading-relaxed text-faint">Arşivlenen sohbetler yeni mesaj geldiğinde sohbet listesine geri döner.</p>
      <div className="flex-1 overflow-y-auto">
        {list.map((c) => <ConvRow key={c.id} c={c} title={titleOf(c)} active={active === c.id} onClick={() => onOpen(c.id)} />)}
        {!list.length && <p className="px-6 py-10 text-center text-sm text-muted">Arşivlenmiş sohbet yok.</p>}
      </div>
    </>
  );
}

function ConnectionBar({ state }: { state: 'offline' | 'connecting' }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 4000); return () => clearTimeout(t); }, []);
  return (
    <div className="mx-3 mb-2 flex items-center gap-3 rounded-lg bg-warn/10 px-3.5 py-2.5 text-[13px] text-warn" role="status">
      <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-warn" />
      {state === 'connecting' ? (slow ? 'Sunucu uyanıyor, bu bir dakika kadar sürebilir…' : 'Bağlanıyor…') : 'Bağlantı yok. Mesajlar bağlantı gelince gönderilecek.'}
    </div>
  );
}

function Highlight({ text, q }: { text: string; q: string }) {
  const n = q.trim();
  const i = text.toLocaleLowerCase('tr').indexOf(n.toLocaleLowerCase('tr'));
  if (i < 0) return <>{text}</>;
  const s = Math.max(0, i - 24);
  return <>{s > 0 && '…'}{text.slice(s, i)}<span className="font-medium text-accent">{text.slice(i, i + n.length)}</span>{text.slice(i + n.length)}</>;
}

function ConvRow({ c, title, active, onClick }: { c: Conversation; title: string; active: boolean; onClick: () => void }) {
  const e = useEngine();
  const ct = c.peer ? e.contacts.get(c.peer) : undefined;
  const typingSet = e.typing.get(c.id);
  const typing = (typingSet?.size ?? 0) > 0;
  const online = c.peer ? e.presence.get(c.peer)?.online : false;
  const mine = c.lastAuthor === e.account.userId;
  const lastMsg = mine ? e.messages.get(c.id)?.at(-1) : undefined;
  const preview = c.lastPreview || (c.type === 'group' ? 'Grup oluşturuldu' : '');
  return (
    <button onClick={onClick} className={`focus-ring group flex w-full items-center gap-3.5 pl-3.5 text-left transition-colors duration-100 ${active ? 'bg-card' : 'hover:bg-white/[0.035] active:bg-white/[0.06]'}`}>
      <div className="relative py-2.5">
        <Avatar name={title} userId={c.peer} hasAvatar={ct?.hasAvatar} group={c.type === 'group'} size={49} version={ct?.avatarV} />
        {online && <span className="absolute bottom-3 right-0 h-3.5 w-3.5 rounded-full border-[2.5px] border-panel bg-accent" aria-label="çevrimiçi" />}
      </div>
      <div className={`min-w-0 flex-1 border-b py-3 pr-4 ${active ? 'border-transparent' : 'border-line/70 group-last:border-transparent'}`}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[16.5px] leading-6">{title}</span>
          <span className={`shrink-0 text-xs tabular ${c.unread ? 'font-medium text-accent' : 'text-faint'}`}>{c.lastTs && c.lastPreview ? listTime(c.lastTs) : ''}</span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <span className={`flex min-w-0 items-center gap-1 text-[14px] leading-5 ${typing ? 'text-accent' : 'text-muted'}`}>
            {typing ? (c.type === 'group' ? `${e.nameOf([...typingSet!.keys()][0])} yazıyor…` : 'yazıyor…')
              : c.draft ? <><span className="text-danger/90">Taslak:</span> <span className="truncate">{c.draft}</span></>
              : <>
                  {mine && <span className="shrink-0 text-faint">{lastMsg ? <Ticks status={lastMsg.status} size={17} /> : <IcCheck size={15} />}</span>}
                  {!mine && c.type === 'group' && c.lastAuthor && c.lastAuthor !== 'system' && <span className="shrink-0">{e.nameOf(c.lastAuthor)}:</span>}
                  <span className="truncate">{preview}</span>
                </>}
          </span>
          <span className="flex shrink-0 items-center gap-1.5 text-faint">
            {c.muted && <IcMute size={15} />}
            {c.pinned && !c.unread && <IcPin size={15} />}
            {c.unread > 0 && <span className={`min-w-[20px] rounded-full px-1.5 text-center text-[12px] font-semibold leading-5 tabular ${c.muted ? 'bg-faint text-night' : 'bg-accent text-night'}`}>{c.unread > 999 ? '999+' : c.unread}</span>}
          </span>
        </div>
      </div>
    </button>
  );
}
