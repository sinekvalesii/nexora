import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useEngine } from '../useEngine';
import type { Conversation, ConvId, Message } from '../../core/types';
import { Avatar } from '../components/Avatar';
import { Logo } from '../components/Logo';
import { listTime } from '../format';
import { IcArchive, IcBack, IcCheck, IcCheck2, IcGroup, IcStatus, IcChat, IcPin, IcMute, IcTrash, IcBell, IcStar, IcLock, IcMore, IcSearch, IcSettings, IcEdit, IcClose } from '../components/icons';
import { ChatView } from '../components/ChatView';
import { NewChat, NewGroup } from '../components/NewChat';
import { notify } from '../notify';
import { StatusList } from '../components/Status';
import { CallScreen } from '../components/CallScreen';
import { callsFor } from '../../core/calls';
import { Toaster } from '../toast';
import { GroupCallScreen } from '../components/GroupCall';
import { groupCallsFor } from '../../core/groupcall';
import { Modal } from '../components/Modal';
import { Ticks } from '../components/Ticks';
import { ConvMenu, DeleteDialog, MuteDialog, useConvActions } from '../components/ConvActions';
import { StarredList } from '../components/Starred';
import { FolderDialog } from '../components/Folders';
import { PasscodeDialog } from '../components/PasscodeDialog';
import { useBack } from '../back';
import { showNotification } from '../notify';
import { clearNotifications, pushSupported, syncPush } from '../push';
import { toast, toastError } from '../toast';
import { IcPlus, IcShield } from '../components/icons';

const Settings = lazy(() => import('./Settings'));
const isNarrow = () => window.matchMedia('(max-width: 767px)').matches;

type Filter = string; // 'all' | 'unread' | 'groups' | 'f:<klasör>'

export default function Main({ onLock, onLogout }: { onLock: () => void; onLogout: () => Promise<void> }) {
  const e = useEngine();
  const [active, setActive] = useState<ConvId | null>(null);
  const [panel, setPanel] = useState<null | 'settings' | 'new' | 'group'>(null);
  const [view, setView] = useState<'chats' | 'status' | 'archived' | 'starred' | 'requests' | 'locked'>('chats');
  const [ask, setAsk] = useState<{ then: () => void } | null>(null);
  const [invite, setInvite] = useState<{ admin: string; groupId: string; secret: string } | null>(null);
  const unlockedRef = useRef(false);
  const join = async () => {
    const l = invite!; setInvite(null);
    try {
      const have = await e.requestJoin(l); if (have) return openRef.current(have);
      toast('İstek gönderildi. Yönetici çevrimiçi olunca eklenirsiniz.');
      const id = `g:${l.groupId}`, off = e.subscribe(() => { if (e.convs.has(id)) { off(); openRef.current(id); } }); setTimeout(off, 20_000);
    } catch (x) { toastError(x); }
  };
  const unseenStatus = useMemo(() => e.statusGroups().recent.length, [e.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [jump, setJump] = useState<string | undefined>();

  useEffect(() => {
    e.onNotify = (n) => notify(e, n, () => openRef.current(n.convId));
    callsFor(e).onIncoming = (c) => {
      if (document.hidden && e.settings.notifications) void showNotification(e.settings.notificationPreview ? e.nameOf(c.peer) : 'Nexora', { body: c.video ? 'Gelen görüntülü arama' : 'Gelen sesli arama', tag: 'nx-call', renotify: true, requireInteraction: true, vibrate: [300, 200, 300, 200, 300] });
    };
    groupCallsFor(e).onIncoming = (c) => {
      if (document.hidden && e.settings.notifications) void showNotification(e.settings.notificationPreview ? e.titleOf(e.convs.get(c.convId)!) : 'Nexora', { body: 'Gelen grup araması', tag: 'nx-call', renotify: true, requireInteraction: true, vibrate: [300, 200, 300, 200, 300] });
    };
    const vis = () => {
      e.onVisible();
      if (document.hidden) { if (unlockedRef.current) { unlockedRef.current = false; setView((v) => (v === 'locked' ? 'chats' : v)); setActive((a) => (a && e.convs.get(a)?.locked ? null : a)); } }
      else void clearNotifications();
    };
    // Bildirime dokununca ilgili sohbeti aç
    const sw = (m: MessageEvent) => { if (m.data?.t === 'open' && e.convs.has(m.data.convId)) openRef.current(m.data.convId); };
    navigator.serviceWorker?.addEventListener('message', sw);
    void clearNotifications(); void syncPush(e).catch(() => {});
    document.addEventListener('visibilitychange', vis); window.addEventListener('focus', vis);
    return () => { navigator.serviceWorker?.removeEventListener('message', sw); e.onNotify = undefined; document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', vis); };
  }, [e]);
  useEffect(() => { void e.openConv(active); }, [e, active]);
  useBack(view !== 'chats', () => setView('chats'));
  useBack(!!active, () => setActive(null));
  const back = () => setActive(null);
  useEffect(() => { if (view === 'requests' && active && e.convs.has(active) && !e.convs.get(active)!.request) setView('chats'); }, [e.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (id: ConvId, msgId?: string) => {
    if (e.convs.get(id)?.locked && !unlockedRef.current) return setAsk({ then: () => { setJump(msgId); setActive(id); } });
    setJump(msgId); setActive(id);
  };
  const openRef = useRef(open); openRef.current = open;
  const showLocked = () => (unlockedRef.current ? setView('locked') : setAsk({ then: () => setView('locked') }));
  // Profil (/u/kullanici) ve davet (#davet=) bağlantıları, uygulama kısayolları (?go=)
  useEffect(() => {
    const online = (fn: () => void) => { if (e.connection === 'online') return fn(); const off = e.subscribe(() => { if (e.connection === 'online') { off(); fn(); } }); };
    const route = (url: URL) => {
      const u = /^\/u\/([a-z0-9_.]{3,32})$/i.exec(url.pathname)?.[1], go = url.searchParams.get('go');
      const jn = /^#davet=([a-z0-9_.]{3,32})~([\w-]{8,64})~([\w-]{8,64})$/i.exec(url.hash);
      if (jn) setInvite({ admin: jn[1], groupId: jn[2], secret: jn[3] });
      if (go === 'new') setPanel('new'); if (go === 'status' && !e.settings.hideStatus) setView('status');
      if (u) online(() => void (u.toLowerCase() === e.account.username ? e.openSelfChat() : e.startDirect(u)).then((id) => openRef.current(id)).catch((x) => toast(x.status === 404 ? `@${u} bulunamadı` : x.message, 'error')));
    };
    const here = () => { const url = new URL(location.href); if (url.pathname !== '/' || url.search || url.hash) { history.replaceState(history.state, '', '/'); route(url); } };
    here();
    window.addEventListener('hashchange', here);
    // Uygulama açıkken bağlantıya dokunulursa yeniden yüklemeden yönlendir
    (window as any).launchQueue?.setConsumer((p: any) => { if (p.targetURL) { const url = new URL(p.targetURL); if (url.origin === location.origin) route(url); } });
    return () => window.removeEventListener('hashchange', here);
  }, [e]);

  return (
    <div className="app-h flex overflow-hidden bg-night">
      <aside className={`${active ? "hidden md:flex" : "flex"} relative safe-top w-full flex-col border-r border-line bg-panel md:w-[380px] lg:w-[420px]`}>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {view === 'requests' ? <SimpleList title="Mesaj istekleri" hint="Tanımadığınız kişilerden gelenler. Kabul edene kadar mesajlarını gördüğünüzü bilmezler ve sizi arayamazlar." empty="Bekleyen istek yok." pick={(c) => !!c.request} active={active} onOpen={open} onBack={() => setView('chats')} />
            : view === 'locked' ? <SimpleList title="Kilitli sohbetler" hint="Uygulamadan çıkınca yeniden kilitlenir." empty="Kilitli sohbet yok. Bir sohbeti menüsünden kilitleyebilirsiniz." pick={(c) => !!c.locked && !c.request} active={active} onOpen={open} onBack={() => setView('chats')} menu />
            : view === 'archived' ? <ArchiveList active={active} onOpen={open} onBack={() => setView('chats')} />
            : view === 'status' ? <StatusList onBack={() => setView('chats')} />
            : view === 'starred' ? <StarredList onBack={() => setView('chats')} onOpen={open} />
            : <Sidebar active={active} onOpen={open} onSettings={() => setPanel('settings')} onNew={() => setPanel('new')} onGroup={() => setPanel('group')} onLock={onLock} onArchived={() => setView('archived')} onStatus={() => setView('status')} statusDot={unseenStatus > 0} onStarred={() => setView('starred')} onRequests={() => setView('requests')} onLocked={showLocked} />}
        </div>
        <nav className="safe-bottom flex shrink-0 border-t border-line bg-panel md:hidden" aria-label="Bölümler" hidden={e.settings.hideStatus}>
          {([['chats', 'Sohbetler', IcChat], ['status', 'Durum', IcStatus]] as const).map(([k, l, Icon]) => {
            const on = view === k || (k === 'chats' && view !== 'status');
            const badge = k === 'chats' ? [...e.convs.values()].filter((c) => c.unread > 0 && !c.archived && !c.locked && !c.request).length : 0;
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
      {ask && <PasscodeDialog title="Kilitli sohbetler" hint="Devam etmek için Nexora parolanızı girin." onOk={() => { unlockedRef.current = true; const t = ask.then; setAsk(null); t(); }} onClose={() => setAsk(null)} />}
      <Toaster />
      <CallScreen />
      <GroupCallScreen />
      {invite && <Modal title="Davet bağlantısı" onClose={() => setInvite(null)}><p className="mb-4 text-[15px] leading-relaxed text-muted"><b className="font-medium text-ink">@{invite.admin}</b> sizi bir gruba veya kanala davet ediyor. Katılınca yönetici kullanıcı adınızı görür.</p><button className="btn-primary w-full" onClick={() => void join()}>Katıl</button></Modal>}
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
  return (c: Conversation) => e.titleOf(c);
}

function Sidebar({ active, onOpen, onSettings, onNew, onGroup, onLock, onArchived, onStatus, statusDot, onStarred, onRequests, onLocked }: { active: ConvId | null; onOpen: (id: ConvId, msg?: string) => void; onSettings: () => void; onNew: () => void; onGroup: () => void; onLock: () => void; onArchived: () => void; onStatus: () => void; statusDot: boolean; onStarred: () => void; onRequests: () => void; onLocked: () => void }) {
  const e = useEngine();
  const titleOf = useTitle();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Message[]>([]);
  const [menu, setMenu] = useState(false);
  const [folders, setFolders] = useState(false);
  const [sel, setSel] = useState<Set<ConvId>>(new Set());
  const [rowMenu, setRowMenu] = useState<{ id: ConvId; rect: DOMRect } | null>(null);
  const [dlg, setDlg] = useState<null | 'mute' | 'delete'>(null);
  const [more, setMore] = useState(false);
  const acts = useConvActions();
  const selecting = sel.size > 0;
  const toggleSel = (id: ConvId) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ids = [...sel];
  const done = () => { setSel(new Set()); setMore(false); };
  useEffect(() => { if (!selecting) return; const k = (x: KeyboardEvent) => x.key === 'Escape' && done(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [selecting]);
  useBack(selecting, done);

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => { void e.search(q).then(setHits); }, 220);
    return () => clearTimeout(t);
  }, [q, e]);

  const all = useMemo(() => [...e.convs.values()], [e.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const requests = all.filter((c) => c.request), lockedN = all.filter((c) => c.locked && !c.request).length;
  const archivedList = all.filter((c) => c.archived && !c.locked && !c.request);
  const archivedUnread = archivedList.filter((c) => c.unread > 0).length;
  const folder = filter.startsWith('f:') ? e.settings.folders.find((f) => f.id === filter.slice(2)) : undefined;
  const inFolder = filter.startsWith('f:') ? new Set(folder?.convs ?? []) : null;
  useEffect(() => { if (filter.startsWith('f:') && !folder) setFilter('all'); }, [filter, folder]);
  const list = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('tr');
    return all
      .filter((c) => !c.request && !c.locked && (!c.archived || (filter.startsWith('f:') && inFolder?.has(c.id))))
      .filter((c) => (filter === 'unread' ? c.unread > 0 || !!c.markedUnread : filter === 'groups' ? c.type === 'group' : inFolder ? inFolder.has(c.id) : true))
      .filter((c) => !needle || titleOf(c).toLocaleLowerCase('tr').includes(needle) || (c.type === 'direct' && !!e.contacts.get(c.peer!)?.username.includes(needle)))
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.lastTs - a.lastTs);
  }, [all, filter, q, folder]); // eslint-disable-line react-hooks/exhaustive-deps

  const parent = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: list.length, getScrollElement: () => parent.current, estimateSize: () => 72, overscan: 10 });
  const showArchiveRow = !q && filter === 'all' && archivedList.length > 0;

  return (
    <>
      {selecting && (() => {
        const cs = ids.map((id) => e.convs.get(id)!).filter(Boolean);
        const allPinned = cs.every((c) => c.pinned), allMuted = cs.every((c) => e.isMuted(c)), anyUnread = cs.some((c) => c.unread > 0 || c.markedUnread);
        return (
          <header className="anim-fade absolute inset-x-0 top-0 z-30 flex h-[60px] items-center gap-1 bg-panel px-2 safe-top">
            <button className="icon-btn" onClick={done} aria-label="Seçimi kapat"><IcClose /></button>
            <span className="flex-1 pl-1 text-[19px] font-medium tabular">{sel.size}</span>
            <button className="icon-btn" title={allPinned ? 'Sabitlemeyi kaldır' : 'Sabitle'} aria-label={allPinned ? 'Sabitlemeyi kaldır' : 'Sabitle'} onClick={() => { void acts.pin(ids, !allPinned); done(); }}><IcPin /></button>
            <button className="icon-btn" title={allMuted ? 'Sesi aç' : 'Sessize al'} aria-label={allMuted ? 'Bildirimleri aç' : 'Sessize al'} onClick={() => (allMuted ? (void acts.unmute(ids), done()) : setDlg('mute'))}>{allMuted ? <IcBell /> : <IcMute />}</button>
            <button className="icon-btn" title="Arşivle" aria-label="Arşivle" onClick={() => { void acts.archive(ids); done(); }}><IcArchive /></button>
            <button className="icon-btn" title="Sil" aria-label="Sil" onClick={() => setDlg('delete')}><IcTrash /></button>
            <div className="relative">
              <button className="icon-btn" aria-label="Diğer" onClick={() => setMore(!more)}><IcMore /></button>
              {more && (<>
                <div className="fixed inset-0 z-20" onClick={() => setMore(false)} />
                <div className="anim-pop absolute right-0 top-11 z-30 w-60 overflow-hidden rounded-xl bg-card py-1.5 shadow-[0_10px_40px_rgba(0,0,0,0.5)]" role="menu">
                  <button role="menuitem" className="row-btn py-2.5 text-[15px]" onClick={() => { void acts.toggleRead(ids); done(); }}>{anyUnread ? 'Okundu olarak işaretle' : 'Okunmadı olarak işaretle'}</button>
                  <button role="menuitem" className="row-btn py-2.5 text-[15px]" onClick={() => { setSel(new Set(list.map((c) => c.id))); setMore(false); }}>Tümünü seç</button>
                </div>
              </>)}
            </div>
          </header>
        );
      })()}
      {dlg === 'mute' && <MuteDialog count={ids.length} onPick={(ms) => { void acts.mute(ids, ms); done(); }} onClose={() => setDlg(null)} />}
      {dlg === 'delete' && <DeleteDialog count={ids.length} onConfirm={() => { void acts.remove(ids); done(); }} onClose={() => setDlg(null)} />}
      {rowMenu && <ConvMenu convId={rowMenu.id} rect={rowMenu.rect} onClose={() => setRowMenu(null)} onSelect={() => toggleSel(rowMenu.id)} />}
      <header className="flex h-[60px] shrink-0 items-center justify-between gap-2 pl-5 pr-2.5">
        <h1 className="text-[22px] font-semibold tracking-[-0.01em]">Sohbetler</h1>
        <div className="flex items-center">
          <button className={`icon-btn relative hidden ${e.settings.hideStatus ? '' : 'md:inline-flex'}`} onClick={onStatus} aria-label="Durum" title="Durum"><IcStatus />{statusDot && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-accent" />}</button>
          <button className="icon-btn hidden md:inline-flex" onClick={onNew} aria-label="Yeni sohbet" title="Yeni sohbet"><IcEdit /></button>
          <div className="relative">
            <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="Menü" aria-expanded={menu}><IcMore /></button>
            {menu && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setMenu(false)} />
                <div className="anim-pop absolute right-0 top-11 z-30 w-56 overflow-hidden rounded-xl bg-card py-1.5 shadow-[0_10px_40px_rgba(0,0,0,0.5)]" onClick={() => setMenu(false)} role="menu">
                  <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={onGroup}><IcGroup size={19} className="text-muted" /> Yeni grup</button>
                  <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={() => void e.openSelfChat().then((id) => onOpen(id)).catch(toastError)}><IcEdit size={19} className="text-muted" /> Kendime notlar</button>
                  <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={onLocked}><IcLock size={19} className="text-muted" /> Kilitli sohbetler{lockedN > 0 && <span className="ml-auto text-xs text-faint tabular">{lockedN}</span>}</button>
                  <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={onArchived}><IcArchive size={19} className="text-muted" /> Arşivlenmiş</button>
                  <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={onStarred}><IcStar size={19} className="text-muted" /> Yıldızlı mesajlar</button>
                  <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={() => void e.markAllRead()}><IcCheck2 size={19} className="text-muted" /> Tümünü okundu say</button>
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
          <input className="input h-[38px] rounded-full py-0 pl-11 pr-9" onFocus={() => e.warmSearch()} placeholder="Ara" value={q} onChange={(x) => setQ(x.target.value)} aria-label="Sohbetlerde ve mesajlarda ara" enterKeyHint="search" />
          {q && <button className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-faint hover:text-ink" onClick={() => setQ('')} aria-label="Aramayı temizle"><IcClose size={15} /></button>}
        </label>
        {!q && (
          <div className="no-bar mt-2.5 flex gap-2 overflow-x-auto text-[13px]" role="tablist">
            {[['all', 'Tümü'], ['unread', 'Okunmamış'], ['groups', 'Gruplar'], ...e.settings.folders.map((f) => [`f:${f.id}`, f.name])].map(([k, l]) => (
              <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
                className={`focus-ring shrink-0 rounded-full px-3.5 py-1.5 font-medium transition-colors ${filter === k ? 'bg-accent/15 text-accent' : 'bg-card/70 text-muted hover:bg-card hover:text-ink'}`}>{l}</button>
            ))}
            <button className="focus-ring flex shrink-0 items-center rounded-full bg-card/70 px-2.5 text-muted hover:text-ink" onClick={() => setFolders(true)} aria-label="Klasörleri düzenle"><IcPlus size={16} /></button>
          </div>
        )}
      </div>
      {folders && <FolderDialog onClose={() => setFolders(false)} />}
      <div ref={parent} className="relative flex-1 overflow-y-auto overscroll-contain">
        {!q && <PushPrompt />}
        {!q && requests.length > 0 && (
          <button className="row-btn gap-4 py-3" onClick={onRequests}>
            <span className="flex w-[49px] justify-center text-accent"><IcShield size={20} /></span>
            <span className="flex-1 text-[16px]">Mesaj istekleri</span>
            <span className="min-w-[20px] rounded-full bg-accent px-1.5 text-center text-[12px] font-semibold leading-5 text-night tabular">{requests.length}</span>
          </button>
        )}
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
            return <div key={c.id} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${it.start}px)` }}><ConvRow c={c} title={titleOf(c)} active={active === c.id} selecting={selecting} selected={sel.has(c.id)}
              onClick={() => (selecting ? toggleSel(c.id) : onOpen(c.id))} onLongPress={() => toggleSel(c.id)} onMenu={(rect) => setRowMenu({ id: c.id, rect })}
              onSwipe={(d) => (d === 'left' ? acts.archive([c.id]) : acts.toggleRead([c.id]))} /></div>;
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

/** Bildirim izni: kullanıcı dokunuşuyla istenir (tarayıcı kuralı) */
function PushPrompt() {
  const e = useEngine();
  const [perm, setPerm] = useState(pushSupported() ? Notification.permission : 'granted');
  if (perm !== 'default' || e.settings.pushPromptDismissed || !e.settings.notifications) return null;
  const allow = async () => { const p = await Notification.requestPermission(); setPerm(p); if (p === 'granted') { await syncPush(e); toast('Bildirimler açıldı'); } };
  return (
    <div className="mx-3 mb-2 rounded-xl bg-card/70 p-3.5">
      <p className="text-[14.5px] font-medium">Mesajları kaçırmayın</p>
      <p className="mt-0.5 text-[13px] leading-relaxed text-muted">Uygulama kapalıyken de haber verelim. Bildirim servisine mesajın içeriği veya kimden geldiği gönderilmez.</p>
      <div className="mt-2.5 flex gap-2"><button className="btn-primary px-4 py-2 text-[14px]" onClick={() => void allow().catch(toastError)}>Bildirimleri aç</button><button className="btn-ghost px-4 py-2 text-[14px] text-muted" onClick={() => void e.updateSettings({ pushPromptDismissed: true })}>Şimdi değil</button></div>
    </div>
  );
}

function SimpleList({ title, hint, empty, pick, active, onOpen, onBack, menu }: { title: string; hint: string; empty: string; pick: (c: Conversation) => boolean; active: ConvId | null; onOpen: (id: ConvId) => void; onBack: () => void; menu?: boolean }) {
  const e = useEngine();
  const [rowMenu, setRowMenu] = useState<{ id: ConvId; rect: DOMRect } | null>(null);
  const list = [...e.convs.values()].filter(pick).sort((a, b) => b.lastTs - a.lastTs);
  return (
    <>
      <header className="flex h-[60px] shrink-0 items-center gap-3 px-2.5"><button className="icon-btn" onClick={onBack} aria-label="Geri"><IcBack /></button><h1 className="text-[19px] font-medium">{title}</h1></header>
      <p className="px-6 pb-3 text-center text-xs leading-relaxed text-faint">{hint}</p>
      <div className="flex-1 overflow-y-auto">
        {list.map((c) => <ConvRow key={c.id} c={c} title={e.titleOf(c)} active={active === c.id} onClick={() => onOpen(c.id)} onMenu={menu ? (rect) => setRowMenu({ id: c.id, rect }) : undefined} onLongPress={menu ? () => {} : undefined} />)}
        {rowMenu && <ConvMenu convId={rowMenu.id} rect={rowMenu.rect} onClose={() => setRowMenu(null)} />}
        {!list.length && <p className="px-8 py-10 text-center text-sm text-muted">{empty}</p>}
      </div>
    </>
  );
}

function ArchiveList({ active, onOpen, onBack }: { active: ConvId | null; onOpen: (id: ConvId) => void; onBack: () => void }) {
  const e = useEngine();
  const titleOf = useTitle();
  const list = [...e.convs.values()].filter((c) => c.archived && !c.locked && !c.request).sort((a, b) => b.lastTs - a.lastTs);
  const [rowMenu, setRowMenu] = useState<{ id: ConvId; rect: DOMRect } | null>(null);
  const acts = useConvActions();
  return (
    <>
      <header className="flex h-[60px] shrink-0 items-center gap-3 px-2.5">
        <button className="icon-btn" onClick={onBack} aria-label="Geri"><IcBack /></button>
        <h1 className="text-[19px] font-medium">Arşivlenmiş</h1>
      </header>
      <p className="px-6 pb-3 text-center text-xs leading-relaxed text-faint">Arşivlenen sohbetler yeni mesaj geldiğinde sohbet listesine geri döner.</p>
      <div className="flex-1 overflow-y-auto">
        {list.map((c) => <ConvRow key={c.id} c={c} title={titleOf(c)} active={active === c.id} onClick={() => onOpen(c.id)} onMenu={(rect) => setRowMenu({ id: c.id, rect })} onSwipe={(d) => (d === 'left' ? acts.archive([c.id], false) : acts.toggleRead([c.id]))} />)}
        {rowMenu && <ConvMenu convId={rowMenu.id} rect={rowMenu.rect} onClose={() => setRowMenu(null)} />}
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

function ConvRow({ c, title, active, onClick, selected, selecting, onLongPress, onMenu, onSwipe }: {
  c: Conversation; title: string; active: boolean; onClick: () => void;
  selected?: boolean; selecting?: boolean; onLongPress?: () => void; onMenu?: (rect: DOMRect) => void; onSwipe?: (dir: 'left' | 'right') => void;
}) {
  const e = useEngine();
  const ct = c.peer ? e.contacts.get(c.peer) : undefined;
  const typingSet = e.typing.get(c.id);
  const typing = (typingSet?.size ?? 0) > 0;
  const online = c.peer ? e.presence.get(c.peer)?.online : false;
  const mine = c.lastAuthor === e.account.userId;
  const lastMsg = mine ? e.messages.get(c.id)?.at(-1) : undefined;
  const preview = c.lastPreview || (c.type === 'group' ? 'Grup oluşturuldu' : '');
  const muted = e.isMuted(c);
  const unread = c.unread > 0 || !!c.markedUnread;
  const ref = useRef<HTMLDivElement>(null);
  const [dx, setDx] = useState(0);
  const t = useRef<{ x: number; y: number; lp?: ReturnType<typeof setTimeout>; swipe?: boolean; moved?: boolean; fired?: boolean } | null>(null);

  // Dokunmatik: uzun bas = seçim modu; sola kaydır = arşivle; sağa kaydır = okundu/okunmadı
  const ts = (ev: React.TouchEvent) => { const p = ev.touches[0]; t.current = { x: p.clientX, y: p.clientY, lp: setTimeout(() => { if (t.current && !t.current.moved) { t.current.fired = true; navigator.vibrate?.(12); onLongPress?.(); } }, 450) }; };
  const tm = (ev: React.TouchEvent) => {
    const s = t.current; if (!s) return; const p = ev.touches[0]; const ddx = p.clientX - s.x, ddy = p.clientY - s.y;
    if (Math.abs(ddx) > 8 || Math.abs(ddy) > 8) { s.moved = true; clearTimeout(s.lp); }
    if (!s.swipe && !selecting && Math.abs(ddx) > 14 && Math.abs(ddx) > Math.abs(ddy) * 1.5) s.swipe = true;
    if (s.swipe) setDx(Math.max(-120, Math.min(120, ddx)));
  };
  const te = (ev: React.TouchEvent) => {
    const s = t.current; t.current = null; if (s) clearTimeout(s.lp);
    if (s?.fired) { ev.preventDefault(); return; }
    if (s?.swipe) { if (dx < -80) onSwipe?.('left'); else if (dx > 80) onSwipe?.('right'); setDx(0); ev.preventDefault(); }
  };

  return (
    <div ref={ref} className="relative overflow-hidden">
      {dx !== 0 && (
        <div className={`absolute inset-0 flex items-center px-6 text-[13px] font-medium text-white ${dx < 0 ? 'justify-end bg-[#2563EB]' : 'justify-start bg-accent-strong'}`}>
          {dx < 0 ? <span className="flex flex-col items-center gap-1"><IcArchive size={20} />{c.archived ? 'Çıkar' : 'Arşivle'}</span>
            : <span className="flex flex-col items-center gap-1"><IcCheck2 size={20} />{unread ? 'Okundu' : 'Okunmadı'}</span>}
        </div>
      )}
      <button onClick={(ev) => { if (t.current?.fired) { ev.preventDefault(); return; } onClick(); }}
        onContextMenu={(ev) => { if (!onMenu) return; ev.preventDefault(); onMenu(ref.current!.getBoundingClientRect()); }}
        onTouchStart={ts} onTouchMove={tm} onTouchEnd={te} onTouchCancel={te}
        style={dx ? { transform: `translateX(${dx}px)` } : { transition: 'transform 180ms ease-out' }}
        aria-pressed={selecting ? !!selected : undefined}
        className={`focus-ring group relative flex w-full select-none items-center gap-3.5 bg-panel pl-3.5 text-left transition-colors duration-100 ${selected ? '!bg-accent/12' : active ? '!bg-card' : 'hover:bg-[#151D2C] active:bg-[#182131]'}`}>
        <div className="relative py-2.5">
          <Avatar name={title} userId={c.peer} hasAvatar={ct?.hasAvatar} group={c.type === 'group'} size={49} version={ct?.avatarV} />
          {online && !selected && <span className="absolute bottom-3 right-0 h-3.5 w-3.5 rounded-full border-[2.5px] border-panel bg-accent" aria-label="çevrimiçi" />}
          {selected && <span className="anim-pop absolute bottom-2 right-[-2px] flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 border-panel bg-accent text-night"><IcCheck size={13} strokeWidth={3} /></span>}
        </div>
        <div className={`min-w-0 flex-1 border-b py-3 pr-4 ${active || selected ? 'border-transparent' : 'border-line/70'}`}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-[16.5px] leading-6">{title}</span>
            <span className={`shrink-0 text-xs tabular ${unread ? 'font-medium text-accent' : 'text-faint'}`}>{c.lastTs && c.lastPreview ? listTime(c.lastTs) : ''}</span>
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
              {muted && <IcMute size={15} />}
              {c.mentioned && c.unread > 0 && <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[12px] font-bold text-night" aria-label="sizden bahsedildi">@</span>}
              {c.pinned && !unread && <IcPin size={15} />}
              {c.unread > 0 ? <span className={`min-w-[20px] rounded-full px-1.5 text-center text-[12px] font-semibold leading-5 tabular ${muted ? 'bg-faint text-night' : 'bg-accent text-night'}`}>{c.unread > 999 ? '999+' : c.unread}</span>
                : c.markedUnread ? <span className={`h-[11px] w-[11px] rounded-full ${muted ? 'bg-faint' : 'bg-accent'}`} aria-label="okunmadı olarak işaretli" /> : null}
              {onMenu && !selecting && (
                <span role="button" tabIndex={-1} aria-label="Sohbet seçenekleri" className="-mr-2 hidden h-6 w-0 items-center justify-center overflow-hidden text-muted transition-all group-hover:w-6 md:flex"
                  onClick={(ev) => { ev.stopPropagation(); onMenu(ref.current!.getBoundingClientRect()); }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>
                </span>
              )}
            </span>
          </div>
        </div>
      </button>
    </div>
  );
}
