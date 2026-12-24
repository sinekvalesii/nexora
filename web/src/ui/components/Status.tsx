import { useBack } from '../back';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEngine } from '../useEngine';
import type { Status } from '../../core/types';
import { STATUS_BG } from '../../core/types';
import { Avatar } from './Avatar';
import { IcBack, IcCamera, IcClose, IcEye, IcSend, IcText, IcTrash, IcSmile } from './icons';
import { listTime, time } from '../format';
import { toast, toastError } from '../toast';
import { prepareImage } from './Composer';

/** Avatar çevresinde durum sayısı kadar parçalı halka (görülmemiş: yeşil, görülmüş: gri) */
export function StatusRing({ count, unseen, size = 56, children }: { count: number; unseen: number; size?: number; children: React.ReactNode }) {
  const r = size / 2 - 1.5, c = 2 * Math.PI * r, n = Math.max(1, count), gap = n > 1 ? Math.min(8, c / n / 4) : 0, seg = c / n - gap;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden="true">
        {Array.from({ length: n }, (_, i) => (
          <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth="2.4" strokeLinecap="round"
            stroke={i >= n - unseen ? '#22C55E' : '#4B5563'} strokeDasharray={`${seg} ${c - seg}`} strokeDashoffset={-i * (seg + gap) - gap / 2} />
        ))}
      </svg>
      <span className="rounded-full p-[3px]">{children}</span>
    </span>
  );
}

export function StatusList({ onBack }: { onBack?: () => void }) {
  const e = useEngine();
  const groups = useMemo(() => e.statusGroups(), [e.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [viewing, setViewing] = useState<{ author: string; index: number } | null>(null);
  const [compose, setCompose] = useState<null | 'text' | { file: File }>(null);
  const file = useRef<HTMLInputElement>(null);
  const me = e.account;
  const myList = groups.mine?.list ?? [];
  const order = [...groups.recent, ...groups.seen].map((g) => g.author);

  const Row = ({ author, list, unseen }: { author: string; list: Status[]; unseen: number }) => {
    const ct = e.contacts.get(author);
    const name = ct?.displayName ?? 'Kişi';
    return (
      <button className="row-btn gap-3.5 py-2.5" onClick={() => setViewing({ author, index: Math.max(0, list.findIndex((s) => !s.seen)) })}>
        <StatusRing count={list.length} unseen={unseen}><Avatar name={name} userId={author} hasAvatar={ct?.hasAvatar} size={46} version={ct?.avatarV} /></StatusRing>
        <span className="min-w-0"><span className="block truncate text-[16px]">{name}</span><span className="text-[13px] text-faint">{listTime(list[list.length - 1].ts)}</span></span>
      </button>
    );
  };

  return (
    <>
      <header className="flex h-[60px] shrink-0 items-center justify-between gap-2 pl-2.5 pr-2.5">
        <div className="flex items-center gap-1">
          {onBack && <button className="icon-btn hidden md:inline-flex" onClick={onBack} aria-label="Sohbetlere dön"><IcBack /></button>}
          <h1 className="pl-2.5 text-[22px] font-semibold tracking-[-0.01em]">Durum</h1>
        </div>
        <div className="flex">
          <button className="icon-btn" onClick={() => setCompose('text')} aria-label="Yazılı durum"><IcText /></button>
          <button className="icon-btn" onClick={() => file.current?.click()} aria-label="Fotoğraf veya video durumu"><IcCamera /></button>
        </div>
      </header>
      <input ref={file} type="file" accept="image/*,video/*" hidden onChange={(x) => { const f = x.target.files?.[0]; if (f) setCompose({ file: f }); x.target.value = ''; }} />
      <div className="flex-1 overflow-y-auto pb-24">
        <button className="row-btn gap-3.5 py-3" onClick={() => (myList.length ? setViewing({ author: me.userId, index: 0 }) : file.current?.click())}>
          {myList.length
            ? <StatusRing count={myList.length} unseen={0}><Avatar name={me.displayName} userId={me.userId} hasAvatar={!!e.contacts.get(me.userId)?.hasAvatar} size={46} /></StatusRing>
            : <span className="relative"><Avatar name={me.displayName} userId={me.userId} size={52} /><span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-panel bg-accent text-[15px] font-bold leading-none text-night">+</span></span>}
          <span className="min-w-0">
            <span className="block text-[16px]">Durumum</span>
            <span className="text-[13px] text-faint">{myList.length ? `${listTime(myList[myList.length - 1].ts)} · ${Object.keys(myList.reduce((a, s) => ({ ...a, ...s.viewers }), {})).length} görüntüleme` : 'Durum eklemek için dokunun'}</span>
          </span>
        </button>
        {groups.recent.length > 0 && <p className="px-5 pb-1 pt-4 text-[13px] font-medium text-faint">Son güncellemeler</p>}
        {groups.recent.map((g) => <Row key={g.author} {...g} />)}
        {groups.seen.length > 0 && <p className="px-5 pb-1 pt-4 text-[13px] font-medium text-faint">Görülen güncellemeler</p>}
        {groups.seen.map((g) => <Row key={g.author} {...g} />)}
        {!groups.recent.length && !groups.seen.length && (
          <p className="px-8 py-10 text-center text-[13.5px] leading-relaxed text-muted">Kişilerinizin paylaştığı durumlar burada görünür. Durumlar 24 saat sonra kaybolur ve uçtan uca şifrelidir.</p>
        )}
        <p className="flex items-center justify-center gap-1.5 px-6 pt-6 text-center text-[12px] text-faint">Durum güncellemeleriniz uçtan uca şifrelidir.</p>
      </div>
      <div className="absolute bottom-5 right-5 z-10 flex flex-col items-center gap-3 md:hidden">
        <button onClick={() => setCompose('text')} aria-label="Yazılı durum" className="flex h-11 w-11 items-center justify-center rounded-xl bg-card text-ink shadow-[0_4px_14px_rgba(0,0,0,0.45)] active:scale-95"><IcText size={20} /></button>
        <button onClick={() => file.current?.click()} aria-label="Fotoğraf veya video durumu" className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-night shadow-[0_6px_20px_rgba(0,0,0,0.45)] active:scale-95"><IcCamera size={22} /></button>
      </div>
      {compose === 'text' && <TextComposer onClose={() => setCompose(null)} />}
      {compose && typeof compose === 'object' && <MediaComposer file={compose.file} onClose={() => setCompose(null)} />}
      {viewing && <StatusViewer start={viewing} order={viewing.author === me.userId ? [me.userId] : order} onClose={() => setViewing(null)} />}
    </>
  );
}

function Audience() {
  const e = useEngine();
  const p = e.settings.statusPrivacy;
  const n = e.statusAudience().length;
  return <span>{p.mode === 'contacts' ? 'Kişilerim' : p.mode === 'except' ? 'Kişilerim, hariç tutulanlar dışında' : 'Yalnızca seçilenler'} · {n} kişi</span>;
}

function TextComposer({ onClose }: { onClose: () => void }) {
  useBack(true, onClose);
  const e = useEngine();
  const [text, setText] = useState(''); const [bg, setBg] = useState(() => Math.floor(Math.random() * STATUS_BG.length)); const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try { await e.postStatus({ text, bg }); toast('Durum paylaşıldı'); onClose(); } catch (x) { toastError(x); setBusy(false); }
  };
  const size = text.length < 40 ? 'text-[34px]' : text.length < 120 ? 'text-[26px]' : 'text-[20px]';
  return (
    <div className="anim-fade fixed inset-0 z-50 flex flex-col transition-colors duration-300" style={{ background: STATUS_BG[bg] }} role="dialog" aria-label="Yazılı durum">
      <div className="safe-top flex items-center justify-between p-2">
        <button className="icon-btn text-white hover:bg-white/10" onClick={onClose} aria-label="Kapat"><IcClose /></button>
        <div className="flex">
          <button className="icon-btn text-white hover:bg-white/10" onClick={() => setText((t) => t + '😊')} aria-label="Emoji ekle"><IcSmile /></button>
          <button className="icon-btn text-white hover:bg-white/10" onClick={() => setBg((b) => (b + 1) % STATUS_BG.length)} aria-label="Arka plan rengini değiştir"><span className="h-6 w-6 rounded-full border-2 border-white" style={{ background: STATUS_BG[(bg + 1) % STATUS_BG.length] }} /></button>
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center px-6">
        <textarea autoFocus value={text} maxLength={700} onChange={(x) => setText(x.target.value)} placeholder="Bir durum yazın"
          className={`max-h-full w-full resize-none bg-transparent text-center font-medium leading-tight text-white outline-none placeholder:text-white/60 ${size}`} rows={4} aria-label="Durum metni" />
      </div>
      <div className="safe-bottom flex items-center justify-between gap-3 bg-black/20 px-4 py-3">
        <span className="truncate text-[13px] text-white/80"><Audience /></span>
        <button className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-night disabled:opacity-50" onClick={() => void send()} disabled={!text.trim() || busy} aria-label="Paylaş"><IcSend size={20} /></button>
      </div>
    </div>
  );
}

function MediaComposer({ file, onClose }: { file: File; onClose: () => void }) {
  useBack(true, onClose);
  const e = useEngine();
  const [caption, setCaption] = useState(''); const [busy, setBusy] = useState(false);
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const video = file.type.startsWith('video/');
  const send = async () => {
    setBusy(true);
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error('Durum videoları en fazla 16 MB olabilir');
      let att;
      if (!video) {
        const p = await prepareImage(file);
        att = await e.uploadStatusMedia(p.blob, { mime: 'image/jpeg', name: 'durum.jpg', kind: 'image', width: p.width, height: p.height, thumb: p.thumb });
      } else att = await e.uploadStatusMedia(file, { mime: file.type, name: file.name, kind: 'video' });
      await e.postStatus({ attachment: att, caption });
      toast('Durum paylaşıldı'); onClose();
    } catch (x) { toastError(x); setBusy(false); }
  };
  return (
    <div className="anim-fade fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-label="Medya durumu">
      <div className="safe-top flex p-2"><button className="icon-btn text-white" onClick={onClose} aria-label="Kapat"><IcClose /></button></div>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        {video ? <video src={url} className="max-h-full max-w-full" autoPlay muted loop playsInline /> : <img src={url} alt="" className="max-h-full max-w-full object-contain" />}
      </div>
      <div className="safe-bottom flex items-end gap-2 bg-black/70 px-3 py-3">
        <input className="input min-h-11 flex-1 rounded-full bg-white/10" placeholder="Açıklama ekleyin" value={caption} maxLength={700} onChange={(x) => setCaption(x.target.value)} aria-label="Açıklama" />
        <button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-night disabled:opacity-50" onClick={() => void send()} disabled={busy} aria-label="Paylaş">{busy ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-night/30 border-t-night" /> : <IcSend size={20} />}</button>
      </div>
    </div>
  );
}

const STEP_MS = 6000;

export function StatusViewer({ start, order, onClose }: { start: { author: string; index: number }; order: string[]; onClose: () => void }) {
  useBack(true, onClose);
  const e = useEngine();
  const [author, setAuthor] = useState(start.author);
  const [idx, setIdx] = useState(start.index);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [reply, setReply] = useState('');
  const [viewers, setViewers] = useState(false);
  const [media, setMedia] = useState<string>();
  const [mediaDur, setMediaDur] = useState(STEP_MS);
  const list = useMemo(() => [...e.statuses.values()].filter((s) => s.author === author && s.expiresAt > Date.now()).sort((a, b) => a.ts - b.ts), [e.version, author]); // eslint-disable-line react-hooks/exhaustive-deps
  const st = list[Math.min(idx, list.length - 1)];
  const mine = author === e.account.userId;
  const ct = e.contacts.get(author);
  const name = mine ? 'Durumum' : ct?.displayName ?? 'Kişi';
  const holdRef = useRef(false);

  const next = useCallback(() => {
    if (idx < list.length - 1) { setIdx(idx + 1); return; }
    const i = order.indexOf(author);
    if (i >= 0 && i < order.length - 1) {
      const na = order[i + 1];
      const nl = [...e.statuses.values()].filter((s) => s.author === na).sort((a, b) => a.ts - b.ts);
      setAuthor(na); setIdx(Math.max(0, nl.findIndex((s) => !s.seen)));
    } else onClose();
  }, [idx, list.length, order, author, e, onClose]);
  const prev = () => {
    if (idx > 0) { setIdx(idx - 1); return; }
    const i = order.indexOf(author);
    if (i > 0) { const pa = order[i - 1]; setAuthor(pa); setIdx(0); }
  };

  useEffect(() => { if (!st) onClose(); }, [st, onClose]);
  useEffect(() => { if (st && !mine) void e.markStatusSeen(st.id); }, [st?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Medyayı yükle
  useEffect(() => {
    setMedia(undefined); setProgress(0); setMediaDur(STEP_MS);
    if (!st?.attachment) return;
    let u: string | undefined; let alive = true;
    e.fetchAttachment(st.attachment).then((b) => { if (alive) { u = URL.createObjectURL(b); setMedia(u); } }).catch((x) => toastError(x));
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [st?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // İlerleme çubuğu
  const ready = !st?.attachment || !!media;
  const stop = paused || viewers || !!reply || !ready;
  useEffect(() => {
    if (stop || !st) return;
    let last = performance.now(); let raf = 0;
    const loop = (t: number) => {
      setProgress((p) => { const np = p + (t - last) / mediaDur; if (np >= 1) { queueMicrotask(next); return 1; } return np; });
      last = t; raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [stop, st?.id, mediaDur, next]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setProgress(0); }, [st?.id]);
  useEffect(() => {
    const k = (x: KeyboardEvent) => { if (x.key === 'Escape') onClose(); else if (x.key === 'ArrowRight') next(); else if (x.key === 'ArrowLeft') prev(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });

  if (!st) return null;
  const sendReply = async () => {
    const t = reply.trim(); if (!t) return;
    try { await e.replyToStatus(st, t); setReply(''); toast('Yanıt gönderildi'); } catch (x) { toastError(x); }
  };
  const viewerList = Object.entries(st.viewers ?? {}).sort((a, b) => b[1] - a[1]);

  return (
    <div className="anim-fade fixed inset-0 z-50 flex justify-center bg-black" role="dialog" aria-label={`${name} durumu`}>
      <div className="relative flex h-full w-full max-w-[520px] flex-col">
        <div className="safe-top absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/60 to-transparent px-2 pb-6 pt-2">
          <div className="flex gap-1 px-1">
            {list.map((s, i) => <span key={s.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30"><span className="block h-full bg-white" style={{ width: `${i < idx ? 100 : i === idx ? progress * 100 : 0}%` }} /></span>)}
          </div>
          <div className="mt-2.5 flex items-center gap-3 px-1">
            <Avatar name={mine ? e.account.displayName : name} userId={author} hasAvatar={ct?.hasAvatar} size={38} version={ct?.avatarV} />
            <div className="min-w-0 flex-1 text-white"><div className="truncate text-[15px] font-medium">{name}</div><div className="text-[12.5px] text-white/70">{listTime(st.ts) === time(st.ts) ? `bugün ${time(st.ts)}` : `${listTime(st.ts)} ${time(st.ts)}`}</div></div>
            {mine && <button className="icon-btn text-white hover:bg-white/10" onClick={() => void e.deleteStatus(st.id).then(() => toast('Durum silindi')).catch(toastError)} aria-label="Durumu sil"><IcTrash /></button>}
            <button className="icon-btn text-white hover:bg-white/10" onClick={onClose} aria-label="Kapat"><IcClose /></button>
          </div>
        </div>

        <div className="relative flex flex-1 items-center justify-center overflow-hidden select-none"
          onPointerDown={() => { holdRef.current = false; const t = setTimeout(() => { holdRef.current = true; setPaused(true); }, 220); (window as any).__nxHold = t; }}
          onPointerUp={(ev) => {
            clearTimeout((window as any).__nxHold);
            if (holdRef.current) { setPaused(false); return; }
            const r = ev.currentTarget.getBoundingClientRect();
            if (ev.clientX - r.left < r.width / 3) prev(); else next();
          }}
          onPointerLeave={() => { clearTimeout((window as any).__nxHold); if (holdRef.current) setPaused(false); }}
          style={!st.attachment ? { background: STATUS_BG[st.bg ?? 0] } : undefined}>
          {!st.attachment ? (
            <p className={`whitespace-pre-wrap break-words px-8 text-center font-medium leading-tight text-white ${(st.text?.length ?? 0) < 40 ? 'text-[34px]' : (st.text?.length ?? 0) < 120 ? 'text-[26px]' : 'text-[20px]'}`}>{st.text}</p>
          ) : !media ? (
            <span className="h-10 w-10 animate-spin rounded-full border-2 border-white/25 border-t-white" />
          ) : st.attachment.kind === 'video' ? (
            <video src={media} autoPlay playsInline className="max-h-full max-w-full" onLoadedMetadata={(x) => setMediaDur(Math.min(60_000, (x.currentTarget.duration || 6) * 1000))} ref={(el) => { if (el) { if (stop) el.pause(); else void el.play().catch(() => {}); } }} />
          ) : <img src={media} alt="" className="max-h-full max-w-full object-contain" draggable={false} />}
          {st.caption && <p className="absolute inset-x-0 bottom-24 bg-black/45 px-5 py-3 text-center text-[15px] text-white">{st.caption}</p>}
        </div>

        <div className="safe-bottom absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/70 to-transparent px-3 pb-3 pt-8">
          {mine ? (
            <button className="mx-auto flex items-center gap-2 rounded-full px-4 py-2 text-[14px] text-white" onClick={() => setViewers(true)}><IcEye size={18} /> {viewerList.length} görüntüleme</button>
          ) : !e.convs.has(`d:${author}`) ? null : (
            <div className="flex items-center gap-2">
              <input className="input min-h-11 flex-1 rounded-full border border-white/20 bg-black/30 text-white placeholder:text-white/60" placeholder="Yanıtla…" value={reply} onChange={(x) => setReply(x.target.value)}
                onKeyDown={(x) => { if (x.key === 'Enter') void sendReply(); }} aria-label="Duruma yanıt" />
              {reply.trim() && <button className="flex h-11 w-11 items-center justify-center rounded-full bg-accent text-night" onClick={() => void sendReply()} aria-label="Gönder"><IcSend size={19} /></button>}
            </div>
          )}
        </div>

        {viewers && (
          <div className="absolute inset-0 z-30 flex items-end bg-black/40" onClick={() => setViewers(false)}>
            <div className="anim-sheet safe-bottom max-h-[60%] w-full overflow-y-auto rounded-t-2xl bg-panel" onClick={(x) => x.stopPropagation()}>
              <p className="px-5 pb-2 pt-4 text-[15px] font-medium">Görüntüleyenler · {viewerList.length}</p>
              {viewerList.length === 0 && <p className="px-5 pb-6 text-sm text-muted">Henüz kimse görüntülemedi. Okundu bilgisini kapatan kişiler listede görünmez.</p>}
              {viewerList.map(([u, t]) => { const c = e.contacts.get(u); return (
                <div key={u} className="flex items-center gap-3 px-5 py-2.5"><Avatar name={c?.displayName ?? 'Kişi'} userId={u} hasAvatar={c?.hasAvatar} size={40} version={c?.avatarV} /><div><div className="text-[15px]">{c?.displayName ?? 'Kişi'}</div><div className="text-[12.5px] text-faint">{listTime(t)} {time(t)}</div></div></div>); })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
