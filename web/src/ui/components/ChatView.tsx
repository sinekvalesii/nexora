import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useEngine } from '../useEngine';
import type { ConvId, Message } from '../../core/types';
import { Avatar } from './Avatar';
import { Bubble } from './Bubble';
import { Composer } from './Composer';
import { ConvInfo } from './ConvInfo';
import { Modal } from './Modal';
import { dayLabel, lastSeen, sameDay, listTime } from '../format';
import { IcAlert, IcBack, IcCopy, IcEdit, IcForward, IcLock, IcReply, IcSearch, IcShield, IcTimer, IcTrash, IcClose } from './icons';
import { toast, toastError } from '../toast';
import { SafetyNumber } from './SafetyNumber';

const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
type Row = { k: 'day'; ts: number } | { k: 'msg'; m: Message; showAuthor: boolean } | { k: 'notice' };

export function ChatView({ convId, jumpTo, onBack, onOpen }: { convId: ConvId; jumpTo?: string; onBack: () => void; onOpen: (id: ConvId) => void }) {
  const e = useEngine();
  const conv = e.convs.get(convId)!;
  const msgs = e.messages.get(convId) ?? [];
  const contact = conv.peer ? e.contacts.get(conv.peer) : undefined;
  const title = conv.type === 'group' ? conv.name ?? 'Grup' : contact?.displayName ?? '…';
  const typingUsers = [...(e.typing.get(convId)?.keys() ?? [])];
  const [reply, setReply] = useState<Message>();
  const [editing, setEditing] = useState<Message>();
  const [menu, setMenu] = useState<{ m: Message; rect: DOMRect } | null>(null);
  const [view, setView] = useState<string>();
  const [info, setInfo] = useState(false);
  const [safety, setSafety] = useState(false);
  const [forward, setForward] = useState<Message>();
  const [search, setSearch] = useState<string | null>(null);
  const [hl, setHl] = useState<string | undefined>(jumpTo);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [{ k: 'notice' }];
    let prev: Message | undefined;
    for (const m of msgs) {
      if (!prev || !sameDay(prev.ts, m.ts)) out.push({ k: 'day', ts: m.ts });
      out.push({ k: 'msg', m, showAuthor: conv.type === 'group' && (!prev || prev.author !== m.author || !sameDay(prev.ts, m.ts) || !!prev.system) });
      prev = m;
    }
    return out;
  }, [msgs, e.version, conv.type]); // eslint-disable-line react-hooks/exhaustive-deps

  const parent = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => parent.current, estimateSize: (i) => (rows[i].k === 'msg' ? 64 : 40), overscan: 12 });
  const atBottom = useRef(true);
  const lastCount = useRef(0);

  useLayoutEffect(() => {
    const grew = rows.length > lastCount.current;
    const mineLast = msgs[msgs.length - 1]?.author === e.account.userId;
    if (lastCount.current === 0 || (grew && (atBottom.current || mineLast))) v.scrollToIndex(rows.length - 1, { align: 'end' });
    lastCount.current = rows.length;
  }, [rows.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!hl) return;
    const i = rows.findIndex((r) => r.k === 'msg' && r.m.id === hl);
    if (i >= 0) v.scrollToIndex(i, { align: 'center' });
    const t = setTimeout(() => setHl(undefined), 2500);
    return () => clearTimeout(t);
  }, [hl]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = conv.type === 'group'
    ? typingUsers.length ? `${typingUsers.map((u) => e.nameOf(u)).join(', ')} yazıyor…` : (conv.members ?? []).map((m) => e.nameOf(m)).join(', ')
    : typingUsers.length ? 'yazıyor…' : lastSeen(e.presence.get(conv.peer!));

  const act = async (fn: () => Promise<unknown>) => { setMenu(null); try { await fn(); } catch (x) { toastError(x); } };
  const onBubbleClick = (m: Message) => { if (m.status === 'failed') { if (m.failReason === 'identity') setSafety(true); else void act(() => e.retry(m)); } };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-line bg-panel px-2 py-2">
        <button className="icon-btn md:hidden" onClick={onBack} aria-label="Geri"><IcBack /></button>
        <button className="focus-ring flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1 py-0.5 text-left" onClick={() => setInfo(true)}>
          <Avatar name={title} userId={conv.peer} hasAvatar={contact?.hasAvatar} group={conv.type === 'group'} size={40} version={contact?.updated} />
          <div className="min-w-0"><div className="truncate font-semibold">{title}</div><div className={`truncate text-xs ${typingUsers.length ? 'text-accent' : 'text-muted'}`}>{status || (conv.type === 'direct' ? `@${contact?.username ?? ''}` : '')}</div></div>
        </button>
        {conv.timer ? <span className="hidden items-center gap-1 text-xs text-muted sm:flex" title="Kaybolan mesajlar açık"><IcTimer size={16} /></span> : null}
        <button className="icon-btn" onClick={() => setSearch(search === null ? '' : null)} aria-label="Sohbette ara"><IcSearch /></button>
      </header>
      {search !== null && <InChatSearch convId={convId} q={search} setQ={setSearch} onJump={setHl} />}
      {conv.identityAlert && (
        <button className="flex items-center gap-2 bg-warn/10 px-4 py-2 text-left text-sm text-warn" onClick={() => setSafety(true)}>
          <IcAlert size={18} className="shrink-0" /> Güvenlik numarası değişti. Doğrulamak için dokunun.
        </button>
      )}
      <div ref={parent} className="chat-bg min-h-0 flex-1 overflow-y-auto py-2" onScroll={(ev) => { const el = ev.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120; }}>
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((it) => {
            const r = rows[it.index];
            return (
              <div key={it.key} data-index={it.index} ref={v.measureElement} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${it.start}px)` }}>
                {r.k === 'notice' ? (
                  <div className="mx-auto my-3 flex max-w-sm items-start gap-2 rounded-lg bg-warn/5 px-3 py-2 text-xs text-warn/90"><IcLock size={14} className="mt-0.5 shrink-0" /> Mesajlar uçtan uca şifrelidir. Nexora dahil sohbet dışındaki hiç kimse bunları okuyamaz.</div>
                ) : r.k === 'day' ? (
                  <div className="my-2 flex justify-center"><span className="rounded-lg bg-card px-3 py-1 text-xs text-muted shadow-sm">{dayLabel(r.ts)}</span></div>
                ) : (
                  <div onClick={() => onBubbleClick(r.m)}>
                    <Bubble m={r.m} mine={r.m.author === e.account.userId} author={e.nameOf(r.m.author)} showAuthor={r.showAuthor} highlight={hl === r.m.id}
                      onMenu={(m, el) => setMenu({ m, rect: el.getBoundingClientRect() })} onView={setView} onJump={setHl} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <Composer key={editing?.id ?? 'c'} convId={convId} reply={reply} editing={editing} onDone={() => { setReply(undefined); setEditing(undefined); }} />

      {menu && <MessageMenu m={menu.m} rect={menu.rect} onClose={() => setMenu(null)}
        onReply={() => { setReply(menu.m); setEditing(undefined); setMenu(null); }}
        onEdit={() => { setEditing(menu.m); setReply(undefined); setMenu(null); }}
        onForward={() => { setForward(menu.m); setMenu(null); }}
        onReact={(em) => act(() => e.react(menu.m, menu.m.reactions?.[e.account.userId] === em ? '' : em))}
        onCopy={() => act(async () => { await navigator.clipboard.writeText(menu.m.text ?? ''); toast('Kopyalandı'); })}
        onDeleteAll={() => act(() => e.deleteForEveryone(menu.m))}
        onDeleteMe={() => act(() => e.deleteForMe(menu.m))} />}
      {view && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-4" onClick={() => setView(undefined)} role="dialog" aria-label="Fotoğraf">
        <button className="icon-btn absolute right-3 top-3 text-ink" aria-label="Kapat"><IcClose /></button>
        <img src={view} alt="" className="max-h-full max-w-full object-contain" /></div>}
      {info && <ConvInfo convId={convId} onClose={() => setInfo(false)} onSafety={() => { setInfo(false); setSafety(true); }} onOpen={onOpen} />}
      {safety && conv.peer && <SafetyNumber userId={conv.peer} onClose={() => setSafety(false)} />}
      {safety && conv.type === 'group' && <Modal title="Güvenlik" onClose={() => setSafety(false)}><p className="text-sm text-muted">Bir üyenin güvenlik numarası değişti. Grup bilgisinden üyeyle birebir sohbet açıp güvenlik numarasını doğrulayabilirsiniz.</p></Modal>}
      {forward && <ForwardPicker onClose={() => setForward(undefined)} onPick={(id) => act(async () => { await e.forward(forward, id); setForward(undefined); toast('İletildi'); })} />}
    </div>
  );
}

function InChatSearch({ convId, q, setQ, onJump }: { convId: ConvId; q: string; setQ: (s: string | null) => void; onJump: (id: string) => void }) {
  const e = useEngine();
  const [hits, setHits] = useState<Message[]>([]);
  useEffect(() => { const t = setTimeout(() => void e.search(q, convId).then(setHits), 200); return () => clearTimeout(t); }, [q, convId, e]);
  return (
    <div className="border-b border-line bg-panel">
      <div className="flex items-center gap-2 px-3 py-2">
        <input autoFocus className="input" placeholder="Bu sohbette ara" value={q} onChange={(x) => setQ(x.target.value)} aria-label="Sohbette ara" />
        <button className="icon-btn" aria-label="Aramayı kapat" onClick={() => setQ(null)}><IcClose /></button>
      </div>
      {q.length >= 2 && <div className="max-h-56 overflow-y-auto">
        {hits.length === 0 ? <p className="px-4 pb-3 text-sm text-muted">Sonuç yok</p> : hits.map((m) => (
          <button key={m.id} className="row-btn py-2" onClick={() => onJump(m.id)}><span className="w-16 shrink-0 text-xs text-muted">{listTime(m.ts)}</span><span className="truncate text-sm">{e.previewOf(m)}</span></button>
        ))}
      </div>}
    </div>
  );
}

function MessageMenu({ m, rect, onClose, onReply, onEdit, onForward, onReact, onCopy, onDeleteAll, onDeleteMe }: {
  m: Message; rect: DOMRect; onClose: () => void; onReply: () => void; onEdit: () => void; onForward: () => void; onReact: (e: string) => void; onCopy: () => void; onDeleteAll: () => void; onDeleteMe: () => void;
}) {
  const e = useEngine();
  const mine = m.author === e.account.userId;
  const [confirm, setConfirm] = useState(false);
  const canEdit = mine && !!m.text && !m.attachments?.length && Date.now() - m.ts < 15 * 60_000 && m.status !== 'failed';
  const canDeleteAll = mine && Date.now() - m.ts < 48 * 3600_000;
  const top = Math.min(window.innerHeight - 380, Math.max(8, rect.top));
  const left = Math.min(window.innerWidth - 248, Math.max(8, mine ? rect.right - 240 : rect.left));
  const item = 'row-btn py-2.5 text-sm';
  return (
    <div className="fixed inset-0 z-40" onMouseDown={onClose}>
      <div className="absolute w-60 overflow-hidden rounded-xl border border-line bg-card shadow-2xl" style={{ top, left }} onMouseDown={(x) => x.stopPropagation()} role="menu">
        {!confirm ? (<>
          <div className="flex justify-between border-b border-line px-2 py-2">
            {QUICK.map((q) => <button key={q} className={`focus-ring rounded-full p-1.5 text-xl hover:bg-panel ${m.reactions?.[e.account.userId] === q ? 'bg-accent/20' : ''}`} onClick={() => onReact(q)} aria-label={`${q} tepkisi`}>{q}</button>)}
          </div>
          <button className={item} onClick={onReply}><IcReply size={18} /> Yanıtla</button>
          <button className={item} onClick={onForward}><IcForward size={18} /> İlet</button>
          {m.text && <button className={item} onClick={onCopy}><IcCopy size={18} /> Kopyala</button>}
          {canEdit && <button className={item} onClick={onEdit}><IcEdit size={18} /> Düzenle</button>}
          <button className={`${item} text-danger`} onClick={() => setConfirm(true)}><IcTrash size={18} /> Sil</button>
        </>) : (<>
          <p className="px-4 pb-1 pt-3 text-sm font-medium">Mesaj silinsin mi?</p>
          {canDeleteAll && <button className={`${item} text-danger`} onClick={onDeleteAll}>Herkesten sil</button>}
          <button className={`${item} text-danger`} onClick={onDeleteMe}>Benden sil</button>
          <button className={item} onClick={onClose}>Vazgeç</button>
        </>)}
      </div>
    </div>
  );
}

function ForwardPicker({ onClose, onPick }: { onClose: () => void; onPick: (id: ConvId) => void }) {
  const e = useEngine();
  const convs = [...e.convs.values()].filter((c) => !c.left).sort((a, b) => b.lastTs - a.lastTs);
  return (
    <Modal title="Mesajı ilet" onClose={onClose}>
      <div className="-mx-5 -my-2">
        {convs.map((c) => { const ct = c.peer ? e.contacts.get(c.peer) : undefined; const t = c.type === 'group' ? c.name ?? 'Grup' : ct?.displayName ?? '…'; return (
          <Fragment key={c.id}><button className="row-btn" onClick={() => onPick(c.id)}><Avatar name={t} userId={c.peer} hasAvatar={ct?.hasAvatar} group={c.type === 'group'} size={40} version={ct?.updated} /><span className="truncate text-sm font-medium">{t}</span></button></Fragment>); })}
        {!convs.length && <p className="px-5 py-4 text-sm text-muted">Sohbet yok.</p>}
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-xs text-muted"><IcShield size={14} /> İletilen mesaj yeni alıcı için ayrıca şifrelenir.</p>
    </Modal>
  );
}
