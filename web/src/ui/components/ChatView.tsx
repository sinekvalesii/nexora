import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useEngine } from '../useEngine';
import type { ConvId, Message } from '../../core/types';
import { Avatar } from './Avatar';
import { Bubble } from './Bubble';
import { Composer } from './Composer';
import { ConvInfo, TIMERS } from './ConvInfo';
import { Modal } from './Modal';
import { dayLabel, lastSeen, sameDay, listTime } from '../format';
import { IcAlert, IcBack, IcCopy, IcEdit, IcForward, IcLock, IcReply, IcSearch, IcTrash, IcClose, IcMore, IcTimer, IcMute, IcUser, IcShield, IcStar, IcPin, IcInfo, IcExport } from './icons';
import { MuteDialog } from './ConvActions';
import { time as fmtTime, dayLabel as fmtDay } from '../format';
import { toast, toastError } from '../toast';
import { SafetyNumber } from './SafetyNumber';
import { IcPhone, IcVideo, useCalls } from './CallScreen';
import { ReportDialog } from './ReportDialog';
import { useBack } from '../back';
import { JoinBar, useGroupCalls } from './GroupCall';
import { IcFlag, IcCheck } from './icons';

const QUICK = ['❤️', '👍', '😂', '😮', '😢', '🙏'];
const MORE_EMOJI = '🔥 👏 🎉 🤔 😍 😡 💯 ✅ 👀 🙌 🤝 😅 🥲 😎 🤩 💔 😴 🤯'.split(' ');
type Row = { k: 'day'; ts: number } | { k: 'msg'; m: Message; showAuthor: boolean; first: boolean; last: boolean } | { k: 'notice' } | { k: 'unread'; n: number };

export function ChatView({ convId, jumpTo, onBack, onOpen, onClosed }: { convId: ConvId; jumpTo?: string; onBack: () => void; onOpen: (id: ConvId) => void; onClosed: () => void }) {
  const e = useEngine();
  const conv = e.convs.get(convId)!;
  const msgs = e.messages.get(convId) ?? [];
  const contact = conv.peer ? e.contacts.get(conv.peer) : undefined;
  const title = e.titleOf(conv);
  const self = e.isSelf(conv);
  const typingUsers = [...(e.typing.get(convId)?.keys() ?? [])];
  const [reply, setReply] = useState<Message>();
  const [editing, setEditing] = useState<Message>();
  const [menu, setMenu] = useState<{ m: Message; rect: DOMRect } | null>(null);
  const [view, setView] = useState<string>();
  const [once, setOnce] = useState<{ m: Message; url: string } | null>(null);
  const [info, setInfo] = useState(false);
  const [safety, setSafety] = useState(false);
  const [forward, setForward] = useState<Message[]>();
  const [report, setReport] = useState<Message>();
  const [sel, setSel] = useState<Set<string> | null>(null);
  const [delSel, setDelSel] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  const [hl, setHl] = useState<string | undefined>(jumpTo);
  const [headMenu, setHeadMenu] = useState(false);
  const [infoMsg, setInfoMsg] = useState<Message>();
  const [muteDlg, setMuteDlg] = useState(false);
  const [pinnedM, setPinnedM] = useState<Message>();
  useEffect(() => { if (conv.pinnedMsg) void e.getMessage(conv.pinnedMsg).then((m) => setPinnedM(m && !m.deleted ? m : undefined)); else setPinnedM(undefined); }, [conv.pinnedMsg, e.version]); // eslint-disable-line
  useBack(!!sel, () => setSel(null));
  useBack(!!menu, () => setMenu(null));
  const toggleSel = useCallback((m: Message) => setSel((x) => { const n = new Set(x); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n.size ? n : null; }), []);
  const picked = sel ? msgs.filter((m) => sel.has(m.id)) : [];
  // Sesli mesaj bitince, aynı kişiden hemen sonra gelen sesli mesajı çal
  useEffect(() => {
    const h = (x: Event) => {
      const id = (x as CustomEvent).detail, i = msgs.findIndex((m) => m.attachments?.some((a) => a.mediaId === id));
      const nx = msgs[i + 1]; if (i >= 0 && nx?.author === msgs[i].author && nx.attachments?.[0]?.kind === 'audio') window.dispatchEvent(new CustomEvent('nx-audio-play', { detail: nx.attachments[0].mediaId }));
    };
    window.addEventListener('nx-audio-ended', h); return () => window.removeEventListener('nx-audio-ended', h);
  }, [msgs]);
  const calls = useCalls();
  const gcalls = useGroupCalls();
  const groupCall = (video: boolean) => void gcalls.start(convId, video).catch(toastError);
  const call = (video: boolean) => { if (conv.peer) void calls.start(conv.peer, video).catch(toastError); };
  const [unreadFrom] = useState(() => e.unreadFrom.get(convId));

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [{ k: 'notice' }];
    let unreadShown = false;
    msgs.forEach((m, i) => {
      const prev = msgs[i - 1], next = msgs[i + 1];
      if (!prev || !sameDay(prev.ts, m.ts)) out.push({ k: 'day', ts: m.ts });
      if (!unreadShown && unreadFrom && m.ts >= unreadFrom && m.author !== e.account.userId && !m.system) {
        out.push({ k: 'unread', n: msgs.slice(i).filter((x) => x.author !== e.account.userId && !x.system).length }); unreadShown = true;
      }
      const joins = (a?: Message, b?: Message) => !!a && !!b && a.author === b.author && !a.system && !b.system && sameDay(a.ts, b.ts) && b.ts - a.ts < 5 * 60_000;
      out.push({ k: 'msg', m, first: !joins(prev, m), last: !joins(m, next), showAuthor: !joins(prev, m) });
    });
    return out;
  }, [msgs, e.version, unreadFrom]); // eslint-disable-line react-hooks/exhaustive-deps

  const parent = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => parent.current, estimateSize: (i) => (rows[i].k === 'msg' ? 54 : 44), overscan: 14, getItemKey: (i) => { const r = rows[i]; return r.k === 'msg' ? r.m.id : r.k === 'day' ? `d${r.ts}` : r.k; } });
  const atBottom = useRef(true);
  const [showDown, setShowDown] = useState(false);
  const [newBelow, setNewBelow] = useState(0);
  const [floatDate, setFloatDate] = useState<{ ts: number; on: boolean } | null>(null);
  const hideDate = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastCount = useRef(0);

  const toBottom = useCallback((smooth = false) => { v.scrollToIndex(rows.length - 1, { align: 'end', behavior: smooth ? 'smooth' : 'auto' }); setNewBelow(0); }, [v, rows.length]);

  useLayoutEffect(() => {
    const grew = rows.length > lastCount.current;
    const mineLast = msgs[msgs.length - 1]?.author === e.account.userId;
    if (lastCount.current === 0) {
      const ui = rows.findIndex((r) => r.k === 'unread');
      if (ui > 0 && !jumpTo) v.scrollToIndex(ui, { align: 'start' }); else v.scrollToIndex(rows.length - 1, { align: 'end' });
      requestAnimationFrame(() => { if (ui <= 0) v.scrollToIndex(rows.length - 1, { align: 'end' }); });
    } else if (grew && (atBottom.current || mineLast)) requestAnimationFrame(() => v.scrollToIndex(rows.length - 1, { align: 'end' }));
    else if (grew) setNewBelow((n) => n + (rows.length - lastCount.current));
    lastCount.current = rows.length;
  }, [rows.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!hl) return;
    const i = rows.findIndex((r) => r.k === 'msg' && r.m.id === hl);
    if (i >= 0) v.scrollToIndex(i, { align: 'center', behavior: 'smooth' });
    const t = setTimeout(() => setHl(undefined), 2200);
    return () => clearTimeout(t);
  }, [hl]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = (el: HTMLDivElement) => {
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottom.current = dist < 80;
    setShowDown(dist > 400);
    if (atBottom.current) setNewBelow(0);
    // Kaydırırken üstte yüzen tarih (Telegram tarzı)
    const top = v.getVirtualItems().find((it) => it.end > el.scrollTop + 8);
    if (top) {
      let i = top.index; while (i < rows.length - 1 && rows[i].k !== 'msg') i++;
      const r = rows[Math.min(i, rows.length - 1)];
      if (r?.k === 'msg') setFloatDate({ ts: r.m.ts, on: true });
    }
    clearTimeout(hideDate.current);
    hideDate.current = setTimeout(() => setFloatDate((d) => (d ? { ...d, on: false } : d)), 1200);
  };

  const status = self ? 'Yalnızca sizin cihazlarınızda' : conv.type === 'group'
    ? typingUsers.length ? `${typingUsers.map((u) => e.nameOf(u)).join(', ')} yazıyor…` : conv.channel ? `Kanal · ${conv.count ?? conv.members?.length ?? 0} abone` : (conv.members ?? []).map((m) => (m === e.account.userId ? 'Siz' : e.nameOf(m))).join(', ')
    : typingUsers.length ? 'yazıyor…' : lastSeen(e.presence.get(conv.peer!)) || (contact ? `@${contact.username}` : '');

  const act = async (fn: () => Promise<unknown>) => { setMenu(null); try { await fn(); } catch (x) { toastError(x); } };
  const quickReact = useCallback((m: Message) => { void e.react(m, m.reactions?.[e.account.userId] === '❤️' ? '' : '❤️').catch(toastError); }, [e]);
  const retry = useCallback((m: Message) => { if (m.failReason === 'identity') setSafety(true); else void e.retry(m).catch(toastError); }, [e]);
  const onMenu = useCallback((m: Message, rect: DOMRect) => setMenu({ m, rect }), []);
  const onViewOnce = useCallback((m: Message) => { void e.openViewOnce(m).then((b) => setOnce({ m, url: URL.createObjectURL(b) })).catch(toastError); }, [e]);
  const closeOnce = () => { if (!once) return; URL.revokeObjectURL(once.url); void e.finishViewOnce(once.m); setOnce(null); };
  const doReply = useCallback((m: Message) => { setReply(m); setEditing(undefined); }, []);

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {sel && (
        <header className="anim-fade safe-top absolute inset-x-0 top-0 z-30 bg-panel"><div className="flex h-[60px] items-center gap-0.5 px-1.5">
          <button className="icon-btn" onClick={() => setSel(null)} aria-label="Seçimi kapat"><IcClose /></button>
          <span className="flex-1 pl-1 text-[19px] font-medium tabular">{sel.size}</span>
          <button className="icon-btn" aria-label="Seçilenleri yıldızla" onClick={() => { const on = !picked.every((m) => m.starred); void Promise.all(picked.map((m) => e.star(m, on))).then(() => toast(on ? 'Yıldızlandı' : 'Yıldız kaldırıldı')); setSel(null); }}><IcStar /></button>
          {picked.some((m) => m.text) && <button className="icon-btn" aria-label="Seçilenleri kopyala" onClick={() => { void navigator.clipboard.writeText(picked.filter((m) => m.text).map((m) => m.text).join('\n')).then(() => toast('Kopyalandı')).catch(toastError); setSel(null); }}><IcCopy /></button>}
          <button className="icon-btn" aria-label="Seçilenleri sil" onClick={() => setDelSel(true)}><IcTrash /></button>
          <button className="icon-btn disabled:opacity-40" aria-label="Seçilenleri ilet" disabled={picked.some((m) => m.viewOnce)} onClick={() => setForward(picked)}><IcForward /></button>
        </div></header>
      )}
      <header className="safe-top z-10 flex shrink-0 items-center gap-1 bg-panel pr-1.5">
        <div className="flex h-[60px] w-full items-center gap-1">
          <button className="icon-btn ml-1 md:hidden" onClick={onBack} aria-label="Geri"><IcBack /></button>
          <button className="focus-ring flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 pl-1 text-left md:pl-3" onClick={() => setInfo(true)}>
            <Avatar name={title} userId={conv.peer} hasAvatar={contact?.hasAvatar} group={conv.type === 'group'} size={40} version={contact?.avatarV} />
            <div className="min-w-0">
              <div className="truncate text-[16.5px] leading-tight">{title}</div>
              <div className={`truncate text-[13px] leading-tight ${typingUsers.length ? 'text-accent' : 'text-muted'}`}>{status}</div>
            </div>
          </button>
          {conv.type === 'direct' && conv.peer && !self && !conv.request && !e.blocked.has(conv.peer) && <>
            <button className="icon-btn" onClick={() => call(true)} aria-label="Görüntülü arama" disabled={!!calls.call}><IcVideo size={22} /></button>
            <button className="icon-btn" onClick={() => call(false)} aria-label="Sesli arama" disabled={!!calls.call}><IcPhone size={20} /></button>
          </>}
          {conv.type === 'group' && !conv.channel && !conv.left && !conv.request && <>
            <button className="icon-btn" onClick={() => groupCall(true)} aria-label="Görüntülü grup araması" disabled={!!calls.call || !!gcalls.call}><IcVideo size={22} /></button>
            <button className="icon-btn" onClick={() => groupCall(false)} aria-label="Sesli grup araması" disabled={!!calls.call || !!gcalls.call}><IcPhone size={20} /></button>
          </>}
          <button className="icon-btn hidden sm:inline-flex" onClick={() => setSearch(search === null ? '' : null)} aria-label="Sohbette ara"><IcSearch /></button>
          <div className="relative">
            <button className="icon-btn" onClick={() => setHeadMenu(!headMenu)} aria-label="Sohbet menüsü" aria-expanded={headMenu}><IcMore /></button>
            {headMenu && (<>
              <div className="fixed inset-0 z-20" onClick={() => setHeadMenu(false)} />
              <div className="anim-pop absolute right-0 top-11 z-30 w-60 overflow-hidden rounded-xl bg-card py-1.5 shadow-[0_10px_40px_rgba(0,0,0,0.5)]" role="menu" onClick={() => setHeadMenu(false)}>
                <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={() => setInfo(true)}><IcUser size={19} className="text-muted" /> {conv.channel ? 'Kanal bilgisi' : conv.type === 'group' ? 'Grup bilgisi' : 'Kişi bilgisi'}</button>
                <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px] sm:hidden" onClick={() => setSearch('')}><IcSearch size={19} className="text-muted" /> Ara</button>
                {conv.peer && !self && <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={() => setSafety(true)}><IcShield size={19} className="text-muted" /> Güvenlik numarası</button>}
                <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={() => (e.isMuted(conv) ? void e.setConvFlags(convId, { muted: false }) : setMuteDlg(true))}><IcMute size={19} className="text-muted" /> {e.isMuted(conv) ? 'Bildirimleri aç' : 'Sessize al'}</button>
                <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={() => setInfo(true)}><IcTimer size={19} className="text-muted" /> Kaybolan mesajlar <span className="ml-auto text-xs text-faint">{TIMERS.find(([s]) => s === (conv.timer ?? 0))?.[1]}</span></button>
                <button role="menuitem" className="row-btn gap-3 py-2.5 text-[15px]" onClick={() => void e.exportChat(convId).then((t) => { const u = URL.createObjectURL(new Blob([t], { type: 'text/plain;charset=utf-8' })); const a = document.createElement('a'); a.href = u; a.download = `Nexora sohbeti - ${title.replace(/[\\/:*?"<>|]/g, '')}.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); })}><IcExport size={19} className="text-muted" /> Sohbeti dışa aktar</button>
              </div>
            </>)}
          </div>
        </div>
      </header>
      <JoinBar convId={convId} />
      {pinnedM && (
        <div className="z-10 flex items-center gap-3 border-t border-line bg-panel px-4 py-2">
          <IcPin size={16} className="shrink-0 text-accent" />
          <button className="min-w-0 flex-1 text-left" onClick={() => setHl(pinnedM.id)}>
            <span className="block text-[12.5px] font-medium text-accent">Sabitlenmiş mesaj</span>
            <span className="block truncate text-[13.5px] text-muted">{e.previewOf(pinnedM)}</span>
          </button>
          <button className="icon-btn h-8 w-8" aria-label="Sabitlemeyi kaldır" onClick={() => void e.pinMessage(pinnedM, false).catch(toastError)}><IcClose size={16} /></button>
        </div>
      )}
      {search !== null && <InChatSearch convId={convId} q={search} setQ={setSearch} onJump={setHl} />}
      {conv.identityAlert && (
        <button className="flex items-center gap-2.5 bg-[#2A2410] px-4 py-2.5 text-left text-[13px] text-warn" onClick={() => setSafety(true)}>
          <IcAlert size={17} className="shrink-0" /> <span className="flex-1">Güvenlik numarası değişti.</span> <span className="font-medium">Görüntüle</span>
        </button>
      )}
      <div className="chat-bg relative min-h-0 flex-1">
        {floatDate && <div className={`pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center transition-opacity duration-300 ${floatDate.on ? 'opacity-100' : 'opacity-0'}`}><span className="rounded-lg bg-panel/95 px-3 py-1 text-[12.5px] text-muted shadow">{dayLabel(floatDate.ts)}</span></div>}
        <div ref={parent} className="h-full overflow-y-auto overscroll-contain py-2" onScroll={(ev) => onScroll(ev.currentTarget)}>
          <div style={{ height: v.getTotalSize(), position: 'relative' }}>
            {v.getVirtualItems().map((it) => {
              const r = rows[it.index];
              return (
                <div key={it.key} data-index={it.index} ref={v.measureElement} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${it.start}px)` }}>
                  {r.k === 'notice' ? (
                    <div className="mx-auto mb-2 mt-3 flex max-w-[min(420px,86%)] items-start gap-2 rounded-lg bg-[#2A2410]/90 px-3 py-2 text-center text-[12.5px] leading-snug text-[#F1D67E]">
                      <IcLock size={13} className="mt-[2px] shrink-0" /> <span>Mesajlar uçtan uca şifrelidir. Bu sohbetin dışında kimse, Nexora bile, mesajlarınızı okuyamaz.</span>
                    </div>
                  ) : r.k === 'day' ? (
                    <div className="my-2.5 flex justify-center"><span className="rounded-lg bg-panel/95 px-3 py-1 text-[12.5px] text-muted shadow-sm">{dayLabel(r.ts)}</span></div>
                  ) : r.k === 'unread' ? (
                    <div className="my-2.5 bg-panel/70 py-1.5 text-center text-[12.5px] font-medium text-accent">{r.n} okunmamış mesaj</div>
                  ) : (
                    <Bubble hold={conv.request} selecting={!!sel} selected={sel?.has(r.m.id)} onSelect={toggleSel} m={r.m} mine={r.m.author === e.account.userId} author={e.nameOf(r.m.author)} showAuthor={r.showAuthor} first={r.first} last={r.last} isGroup={conv.type === 'group'}
                      highlight={hl === r.m.id} onMenu={onMenu} onView={setView} onViewOnce={onViewOnce} onJump={setHl} onReply={doReply} onQuickReact={quickReact} onRetry={retry} />
                  )}
                </div>
              );
            })}
          </div>
        </div>
        {showDown && (
          <button className="anim-fade absolute bottom-3 right-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-panel text-muted shadow-[0_2px_10px_rgba(0,0,0,0.5)] hover:text-ink" onClick={() => toBottom(true)} aria-label="En alta git">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>
            {newBelow > 0 && <span className="absolute -top-1.5 -right-1 min-w-5 rounded-full bg-accent px-1.5 text-center text-[11px] font-semibold leading-5 text-night tabular">{newBelow}</span>}
          </button>
        )}
      </div>
      {conv.request ? <RequestBar convId={convId} onClosed={onClosed} onReport={() => setReport(msgs.find((m) => m.author !== 'system' && m.author !== e.account.userId))} /> : <Composer key={editing?.id ?? 'c'} convId={convId} reply={reply} editing={editing} onDone={() => { setReply(undefined); setEditing(undefined); }} />}
      {report && <ReportDialog userId={report.author} message={report} onClose={() => setReport(undefined)} />}
      {delSel && <Modal title={`${picked.length} mesaj silinsin mi?`} onClose={() => setDelSel(false)}>
        <div className="flex flex-col gap-2">
          {picked.every((m) => m.author === e.account.userId && !m.deleted && Date.now() - m.ts < 48 * 3600_000) && !self && <button className="btn-danger" onClick={() => { setDelSel(false); setSel(null); void Promise.all(picked.map((m) => e.deleteForEveryone(m))).catch(toastError); }}>Herkesten sil</button>}
          <button className="btn-danger" onClick={() => { setDelSel(false); setSel(null); void (async () => { for (const m of picked) await e.deleteForMe(m); })().catch(toastError); }}>Benden sil</button>
          <button className="btn-ghost" onClick={() => setDelSel(false)}>Vazgeç</button>
        </div>
      </Modal>}

      {menu && <MessageMenu m={menu.m} rect={menu.rect} onClose={() => setMenu(null)}
        onReply={() => { doReply(menu.m); setMenu(null); }}
        onEdit={() => { setEditing(menu.m); setReply(undefined); setMenu(null); }}
        onForward={() => { setForward([menu.m]); setMenu(null); }}
        onSticker={menu.m.sticker?.data && !e.settings.stickers.includes(menu.m.sticker.data) ? () => act(async () => { await e.setStickers([menu.m.sticker!.data!, ...e.settings.stickers]); toast('Çıkartmalarınıza eklendi'); }) : undefined}
        onSelect={() => { setSel(new Set([menu.m.id])); setMenu(null); }}
        onReport={menu.m.author !== e.account.userId ? () => { setReport(menu.m); setMenu(null); } : undefined}
        onReact={(em) => act(() => e.react(menu.m, menu.m.reactions?.[e.account.userId] === em ? '' : em))}
        onCopy={() => act(async () => { await navigator.clipboard.writeText(menu.m.text ?? ''); toast('Kopyalandı'); })}
        onDeleteAll={() => act(() => e.deleteForEveryone(menu.m))}
        onDeleteMe={() => act(() => e.deleteForMe(menu.m))}
        onStar={() => act(async () => { await e.star(menu.m, !menu.m.starred); toast(menu.m.starred ? 'Yıldızlandı' : 'Yıldız kaldırıldı'); })}
        pinned={conv.pinnedMsg === menu.m.id}
        onPin={() => act(() => e.pinMessage(menu.m, conv.pinnedMsg !== menu.m.id))}
        onInfo={() => { setInfoMsg(menu.m); setMenu(null); }} />}
      {infoMsg && <MessageInfo m={infoMsg} onClose={() => setInfoMsg(undefined)} />}
      {muteDlg && <MuteDialog count={1} onPick={(ms) => void e.setConvFlags(convId, { muted: true, mutedUntil: ms ? Date.now() + ms : undefined }).then(() => toast('Bildirimler sessize alındı'))} onClose={() => setMuteDlg(false)} />}
      {view && <ImageViewer url={view} onClose={() => setView(undefined)} />}
      {once && (
        <div className="anim-fade fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-label="Tek görüntülemelik medya" onContextMenu={(x) => x.preventDefault()}>
          <div className="safe-top flex items-center justify-between p-2 text-white">
            <span className="flex items-center gap-2 px-2 text-[14px]"><span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold">1</span> Tek görüntülemelik</span>
            <button className="icon-btn text-white" onClick={closeOnce} aria-label="Kapat"><IcClose /></button>
          </div>
          <div className="flex min-h-0 flex-1 select-none items-center justify-center p-2 pb-10">
            {once.m.attachments?.[0]?.kind === 'video'
              ? <video src={once.url} autoPlay playsInline controls controlsList="nodownload noremoteplayback" disablePictureInPicture className="max-h-full max-w-full" onEnded={closeOnce} />
              : <img src={once.url} alt="" draggable={false} className="pointer-events-none max-h-full max-w-full object-contain" />}
          </div>
          <p className="safe-bottom pb-4 text-center text-[12px] text-white/60">Kapattığınızda bu medya cihazınızdan silinir ve tekrar açılamaz.</p>
        </div>
      )}
      {info && <ConvInfo convId={convId} onClose={() => setInfo(false)} onSafety={() => { setInfo(false); setSafety(true); }} onOpen={onOpen} onDeleted={() => { setInfo(false); onClosed(); }} />}
      {safety && conv.peer && <SafetyNumber userId={conv.peer} onClose={() => setSafety(false)} />}
      {safety && conv.type === 'group' && <Modal title="Güvenlik" onClose={() => setSafety(false)}><p className="text-sm text-muted">Bir üyenin güvenlik numarası değişti. Üyeyle birebir sohbet açarak güvenlik numarasını doğrulayabilirsiniz.</p></Modal>}
      {forward && <ForwardPicker onClose={() => setForward(undefined)} onPick={(id) => act(async () => { for (const m of forward) if (!m.deleted) await e.forward(m, id); setForward(undefined); setSel(null); toast('İletildi'); })} />}
    </div>
  );
}

/** Tanımadığınız birinden gelen istek: kabul edilene kadar karşı taraf iletildi/okundu bilgisi almaz */
function RequestBar({ convId, onClosed, onReport }: { convId: ConvId; onClosed: () => void; onReport: () => void }) {
  const e = useEngine();
  const c = e.convs.get(convId)!, group = c.type === 'group';
  const drop = async (block: boolean) => { onClosed(); if (block && c.peer) await e.setBlocked(c.peer, true); if (group) await e.updateGroup(convId, { leave: true }); await e.deleteConv(convId); };
  return (
    <div className="safe-bottom border-t border-line bg-panel text-center"><div className="px-4 pb-4 pt-4">
      <p className="text-[14px] leading-relaxed text-muted">{group ? <>Tanımadığınız biri sizi <b className="font-medium text-ink">{e.titleOf(c)}</b> {c.channel ? 'kanalına' : 'grubuna'} ekledi.</> : <><b className="font-medium text-ink">{e.titleOf(c)}</b> size mesaj göndermek istiyor.</>} Kabul edene kadar mesajı gördüğünüzü bilmez.</p>
      <div className="mt-3 flex gap-2">
        {!group && <button className="btn-danger flex-1 px-2" onClick={() => void drop(true).catch(toastError)}>Engelle</button>}
        <button className="btn-danger flex-1 px-2" onClick={() => void drop(false).catch(toastError)}>{group ? 'Ayrıl' : 'Sil'}</button>
        <button className="btn-primary flex-1 px-2" onClick={() => void e.acceptRequest(convId).catch(toastError)}>Kabul et</button>
      </div>
      {!group && <button className="mt-2 text-[13px] text-muted hover:text-ink" onClick={onReport}>Bildir</button>}
    </div></div>
  );
}

function ImageViewer({ url, onClose }: { url: string; onClose: () => void }) {
  useBack(true, onClose);
  useEffect(() => { const k = (ev: KeyboardEvent) => ev.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="anim-fade fixed inset-0 z-50 flex flex-col bg-black/95" role="dialog" aria-label="Fotoğraf" onClick={onClose}>
      <div className="safe-top flex justify-end gap-1 p-2">
        <a className="icon-btn text-white/80" href={url} download="nexora-foto.jpg" onClick={(ev) => ev.stopPropagation()} aria-label="İndir"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></svg></a>
        <button className="icon-btn text-white/80" aria-label="Kapat"><IcClose /></button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-3 pb-10"><img src={url} alt="" className="max-h-full max-w-full object-contain" onClick={(ev) => ev.stopPropagation()} /></div>
    </div>
  );
}

function InChatSearch({ convId, q, setQ, onJump }: { convId: ConvId; q: string; setQ: (s: string | null) => void; onJump: (id: string) => void }) {
  const e = useEngine();
  const [hits, setHits] = useState<Message[]>([]);
  useEffect(() => { const t = setTimeout(() => void e.search(q, convId).then(setHits), 180); return () => clearTimeout(t); }, [q, convId, e]);
  return (
    <div className="z-10 border-b border-line bg-panel">
      <div className="flex items-center gap-2 px-3 py-2">
        <input autoFocus className="input h-10 rounded-full py-0" placeholder="Bu sohbette ara" value={q} onChange={(x) => setQ(x.target.value)} aria-label="Sohbette ara" enterKeyHint="search" />
        <button className="icon-btn" aria-label="Aramayı kapat" onClick={() => setQ(null)}><IcClose /></button>
      </div>
      {q.length >= 2 && <div className="max-h-60 overflow-y-auto pb-1">
        {hits.length === 0 ? <p className="px-5 pb-3 text-sm text-muted">Sonuç yok</p> : hits.map((m) => (
          <button key={m.id} className="row-btn gap-3 py-2" onClick={() => onJump(m.id)}><span className="w-14 shrink-0 text-xs text-faint tabular">{listTime(m.ts)}</span><span className="truncate text-[14px]">{e.previewOf(m)}</span></button>
        ))}
      </div>}
    </div>
  );
}

function MessageMenu({ m, rect, onClose, onReply, onEdit, onForward, onReact, onCopy, onDeleteAll, onDeleteMe, onStar, onPin, onInfo, onSelect, onReport, onSticker, pinned }: {
  onSticker?: () => void;
  onSelect: () => void; onReport?: () => void;
  m: Message; rect: DOMRect; onClose: () => void; onReply: () => void; onEdit: () => void; onForward: () => void; onReact: (e: string) => void; onCopy: () => void; onDeleteAll: () => void; onDeleteMe: () => void;
  onStar: () => void; onPin: () => void; onInfo: () => void; pinned: boolean;
}) {
  const e = useEngine();
  const mine = m.author === e.account.userId;
  const [confirm, setConfirm] = useState(false);
  const [more, setMore] = useState(false);
  const canEdit = mine && !!m.text && !m.attachments?.length && Date.now() - m.ts < 15 * 60_000 && m.status !== 'failed' && !m.deleted;
  const canDeleteAll = mine && Date.now() - m.ts < 48 * 3600_000 && !m.deleted;
  const W = 252, H = 500;
  const below = rect.bottom + 8 + H < window.innerHeight;
  const top = below ? rect.bottom + 6 : Math.max(8, rect.top - H - 6);
  const left = Math.min(window.innerWidth - W - 8, Math.max(8, mine ? rect.right - W : rect.left));
  const item = 'row-btn gap-3.5 px-4 py-2.5 text-[15px]';
  const mineR = m.reactions?.[e.account.userId];
  return (
    <div className="fixed inset-0 z-40 bg-black/25" onMouseDown={onClose} onTouchStart={(ev) => { if (ev.target === ev.currentTarget) onClose(); }}>
      <div className="absolute flex flex-col gap-2" style={{ top, left, width: W }} onMouseDown={(x) => x.stopPropagation()} onTouchStart={(x) => x.stopPropagation()}>
        {!m.deleted && (
          <div className="anim-pop flex items-center justify-between rounded-full bg-card px-1.5 py-1 shadow-[0_8px_30px_rgba(0,0,0,0.5)]">
            {(more ? MORE_EMOJI.slice(0, 6) : QUICK).map((q) => <button key={q} className={`focus-ring flex h-9 w-9 items-center justify-center rounded-full text-[22px] transition-transform hover:scale-110 active:scale-95 ${mineR === q ? 'bg-accent/25' : ''}`} onClick={() => onReact(q)} aria-label={`${q} tepkisi`}>{q}</button>)}
            <button className="flex h-9 w-9 items-center justify-center rounded-full bg-white/8 text-lg text-muted" onClick={() => setMore(!more)} aria-label="Diğer tepkiler">{more ? '‹' : '+'}</button>
          </div>
        )}
        {more && <div className="anim-pop grid grid-cols-6 rounded-2xl bg-card p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.5)]">{MORE_EMOJI.slice(6).map((q) => <button key={q} className="flex h-9 items-center justify-center rounded-full text-[22px] hover:bg-white/8" onClick={() => onReact(q)} aria-label={`${q} tepkisi`}>{q}</button>)}</div>}
        <div className="anim-pop overflow-hidden rounded-xl bg-card py-1 shadow-[0_8px_30px_rgba(0,0,0,0.5)]" role="menu">
          {!confirm ? (<>
            {!m.deleted && <button className={item} onClick={onReply}><IcReply size={19} className="text-muted" /> Yanıtla</button>}
            {!m.deleted && !m.viewOnce && <button className={item} onClick={onForward}><IcForward size={19} className="text-muted" /> İlet</button>}
            {m.text && !m.deleted && <button className={item} onClick={onCopy}><IcCopy size={19} className="text-muted" /> Kopyala</button>}
            {canEdit && <button className={item} onClick={onEdit}><IcEdit size={19} className="text-muted" /> Düzenle</button>}
            {!m.deleted && <button className={item} onClick={onStar}><IcStar size={19} className="text-muted" /> {m.starred ? 'Yıldızı kaldır' : 'Yıldızla'}</button>}
            {!m.deleted && !m.viewOnce && <button className={item} onClick={onPin}><IcPin size={19} className="text-muted" /> {pinned ? 'Sabitlemeyi kaldır' : 'Sabitle'}</button>}
            {mine && !m.deleted && <button className={item} onClick={onInfo}><IcInfo size={19} className="text-muted" /> Bilgi</button>}
            {onSticker && !m.deleted && <button className={item} onClick={onSticker}><IcStar size={19} className="text-muted" /> Çıkartmalarıma ekle</button>}
            <button className={item} onClick={onSelect}><IcCheck size={19} className="text-muted" /> Seç</button>
            {onReport && !m.deleted && <button className={item} onClick={onReport}><IcFlag size={19} className="text-muted" /> Bildir</button>}
            <button className={`${item} text-danger`} onClick={() => setConfirm(true)}><IcTrash size={19} /> Sil</button>
          </>) : (<>
            <p className="px-4 pb-1.5 pt-3 text-[15px]">Mesaj silinsin mi?</p>
            {canDeleteAll && <button className={`${item} text-danger`} onClick={onDeleteAll}>Herkesten sil</button>}
            <button className={`${item} text-danger`} onClick={onDeleteMe}>Benden sil</button>
            <button className={item} onClick={onClose}>Vazgeç</button>
          </>)}
        </div>
      </div>
    </div>
  );
}

function ForwardPicker({ onClose, onPick }: { onClose: () => void; onPick: (id: ConvId) => void }) {
  const e = useEngine();
  const [q, setQ] = useState('');
  const convs = [...e.convs.values()].filter((c) => !c.left && !c.request && !c.locked && e.canPost(c)).sort((a, b) => b.lastTs - a.lastTs)
    .map((c) => ({ c, ct: c.peer ? e.contacts.get(c.peer) : undefined, t: e.titleOf(c) }))
    .filter((x) => !q || x.t.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr')));
  return (
    <Modal title="İlet" onClose={onClose}>
      <input className="input mb-3 rounded-full" placeholder="Ara" value={q} onChange={(x) => setQ(x.target.value)} aria-label="Sohbet ara" />
      <div className="-mx-5 -mb-2">
        {convs.map(({ c, ct, t }) => (
          <button key={c.id} className="row-btn gap-3.5 py-2.5" onClick={() => onPick(c.id)}><Avatar name={t} userId={c.peer} hasAvatar={ct?.hasAvatar} group={c.type === 'group'} size={42} version={ct?.avatarV} /><span className="truncate text-[15.5px]">{t}</span></button>
        ))}
        {!convs.length && <p className="px-5 py-4 text-sm text-muted">Sohbet bulunamadı.</p>}
      </div>
    </Modal>
  );
}

/** İleti bilgisi: iletilme ve okunma zamanları (gruplarda üye bazında) */
function MessageInfo({ m, onClose }: { m: Message; onClose: () => void }) {
  const e = useEngine();
  const conv = e.convs.get(m.convId)!;
  const when = (t?: number) => (t ? `${fmtDay(t)} ${fmtTime(t)}` : '—');
  const people = conv.type === 'group' ? (conv.members ?? []).filter((u) => u !== e.account.userId) : [conv.peer!];
  return (
    <Modal title="İleti bilgisi" onClose={onClose}>
      <div className="mb-4 rounded-lg bg-own px-3 py-2 text-[14.5px]"><span className="line-clamp-4 whitespace-pre-wrap break-words">{e.previewOf(m)}</span><span className="mt-1 block text-right text-[11px] text-ink/55">{fmtTime(m.ts)}</span></div>
      {conv.type === 'direct' ? (
        <div className="space-y-3 text-[14.5px]">
          <div className="flex justify-between"><span className="text-read">✓✓ Okundu</span><span className="text-muted tabular">{when(m.receiptAt?.[conv.peer!]?.read)}</span></div>
          <div className="flex justify-between"><span className="text-muted">✓✓ İletildi</span><span className="text-muted tabular">{when(m.receiptAt?.[conv.peer!]?.delivered)}</span></div>
        </div>
      ) : (
        <div className="-mx-5">
          {(['read', 'delivered'] as const).map((k) => {
            const list = people.filter((u) => (k === 'read' ? m.receiptAt?.[u]?.read : m.receiptAt?.[u]?.delivered && !m.receiptAt?.[u]?.read));
            return (
              <div key={k} className="pb-2">
                <p className={`px-5 pb-1 pt-2 text-[13px] font-medium ${k === 'read' ? 'text-read' : 'text-muted'}`}>{k === 'read' ? 'Okuyanlar' : 'İletilenler'} · {list.length}</p>
                {list.map((u) => <div key={u} className="flex justify-between px-5 py-1.5 text-[14.5px]"><span>{e.nameOf(u)}</span><span className="text-faint tabular">{when(m.receiptAt?.[u]?.[k])}</span></div>)}
              </div>
            );
          })}
          <p className="px-5 pt-1 text-xs text-faint">Okundu bilgisini kapatan kişiler "okuyanlar" listesinde görünmez.</p>
        </div>
      )}
    </Modal>
  );
}
