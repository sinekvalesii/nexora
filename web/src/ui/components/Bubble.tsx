import { memo, useEffect, useRef, useState } from 'react';
import { useEngine } from '../useEngine';
import type { Attachment, Message } from '../../core/types';
import { bytes, duration, time } from '../format';
import { Ticks } from './Ticks';
import { RichText } from './RichText';
import { PollView } from './Poll';
import { StickerView } from './Stickers';
import { IcBlock, IcDownload, IcFile, IcForward, IcPause, IcPlay, IcReply, IcTimer, IcClock } from './icons';

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*\s*){1,3}$/u;
const AUTHOR_COLORS = ['#34D399', '#60A5FA', '#F472B6', '#FBBF24', '#A78BFA', '#F87171', '#2DD4BF', '#FB923C'];
export const authorColor = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0; return AUTHOR_COLORS[Math.abs(h) % AUTHOR_COLORS.length]; };

function useBlobUrl(a: Attachment | undefined, enabled: boolean) {
  const e = useEngine();
  const [url, setUrl] = useState<string>(); const [err, setErr] = useState<string>();
  useEffect(() => {
    if (!a || !enabled) return;
    let u: string | undefined; let alive = true;
    e.fetchAttachment(a).then((b) => { if (!alive) return; u = URL.createObjectURL(b); setUrl(u); }).catch((x) => alive && setErr(x.message));
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [a?.mediaId, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return { url, err };
}

function Meta({ m, mine, overlay }: { m: Message; mine: boolean; overlay?: boolean }) {
  return (
    <span className={`flex items-center gap-1 whitespace-nowrap text-[11px] leading-none tabular ${overlay ? 'rounded-full bg-black/45 px-1.5 py-1 text-white/90' : 'text-ink/55'}`}>
      {m.silent && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-label="sessiz"><path d="M18 9a6 6 0 0 0-9-5M6 9c0 6-2 7-2 7h12M4 3l17 17" /></svg>}
      {m.expiresIn ? <IcTimer size={11} aria-label="kaybolan mesaj" /> : null}
      {m.starred && <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-label="yıldızlı"><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9Z" /></svg>}
      {m.edited && !m.deleted && <span>düzenlendi</span>}
      <span>{time(m.ts)}</span>
      {mine && !m.deleted && <span className={m.status === 'read' ? '' : overlay ? '' : 'text-ink/55'}><Ticks status={m.status} size={16} /></span>}
    </span>
  );
}

function ImageAtt({ a, onView, single, hold }: { a: Attachment; onView: (url: string) => void; single: boolean; hold?: boolean }) {
  const [go, setGo] = useState(!hold);
  const { url, err } = useBlobUrl(a, go);
  const ratio = a.width && a.height ? a.height / a.width : 0.75;
  return (
    <button className="focus-ring relative block w-[min(330px,68vw)] overflow-hidden rounded-[6px] bg-black/30" style={{ aspectRatio: `1 / ${Math.min(1.35, Math.max(0.45, ratio))}` }}
      onClick={(ev) => { ev.stopPropagation(); if (url) onView(url); else setGo(true); }} aria-label="Fotoğrafı aç">
      {a.thumb && <img src={a.thumb} alt="" className={`absolute inset-0 h-full w-full scale-110 object-cover blur-lg transition-opacity duration-300 ${url ? 'opacity-0' : 'opacity-100'}`} />}
      {url && <img src={url} alt="" decoding="async" className="anim-fade absolute inset-0 h-full w-full object-cover" />}
      {!go && <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-[13px]">Göstermek için dokunun</span>}
      {go && !url && !err && <span className="absolute inset-0 m-auto h-9 w-9 animate-spin rounded-full border-2 border-white/25 border-t-white/80" />}
      {err && <span className="absolute inset-0 flex items-center justify-center p-3 text-xs text-danger">{err}</span>}
      {single && <span className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/45 to-transparent" />}
    </button>
  );
}

function VideoAtt({ a }: { a: Attachment }) {
  const [go, setGo] = useState(false);
  const { url, err } = useBlobUrl(a, go);
  if (url) return <video src={url} controls autoPlay playsInline className="w-[min(330px,68vw)] rounded-[6px] bg-black" />;
  return (
    <button className="focus-ring relative flex aspect-video w-[min(330px,68vw)] items-center justify-center overflow-hidden rounded-[6px] bg-black/40" onClick={(ev) => { ev.stopPropagation(); setGo(true); }} aria-label="Videoyu oynat">
      {a.thumb && <img src={a.thumb} alt="" className="absolute inset-0 h-full w-full object-cover blur-sm" />}
      <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white">{go ? <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/30 border-t-white" /> : <IcPlay size={20} />}</span>
      <span className="absolute left-2 top-2 rounded bg-black/55 px-1.5 py-0.5 text-[11px] text-white/90">{bytes(a.size)}</span>
      {err && <span className="absolute inset-x-0 bottom-2 text-center text-xs text-danger">{err}</span>}
    </button>
  );
}

/** Sesli mesaj: kayıt sırasında ölçülen gerçek dalga formu, ilerleme, hız seçimi */
function AudioAtt({ a, mine }: { a: Attachment; mine: boolean }) {
  const { url, err } = useBlobUrl(a, true);
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [rate, setRate] = useState(1);
  const total = a.duration || audio.current?.duration || 0;
  const bars = a.waveform?.length ? a.waveform : Array.from({ length: 40 }, (_, i) => 6 + ((a.mediaId.charCodeAt(i % a.mediaId.length) * (i + 3)) % 18));
  const max = Math.max(...bars, 1);
  const progress = total ? Math.min(1, pos / total) : 0;
  // Art arda gelen sesli mesajlar sırayla çalar; biri başlayınca diğerleri durur
  useEffect(() => {
    const h = (x: Event) => { const id = (x as CustomEvent).detail; const el = audio.current; if (!el) return; if (id === a.mediaId) void el.play().catch(() => {}); };
    const p = (x: Event) => { if ((x as CustomEvent).detail !== a.mediaId) audio.current?.pause(); };
    window.addEventListener('nx-audio-play', h); window.addEventListener('nx-audio-started', p);
    return () => { window.removeEventListener('nx-audio-play', h); window.removeEventListener('nx-audio-started', p); };
  }, [a.mediaId]);
  const toggle = (ev: React.MouseEvent) => { ev.stopPropagation(); const el = audio.current; if (!el) return; if (el.paused) void el.play(); else el.pause(); };
  const seek = (ev: React.MouseEvent<HTMLDivElement>) => {
    ev.stopPropagation(); const el = audio.current; if (!el || !total) return;
    const r = ev.currentTarget.getBoundingClientRect(); el.currentTime = ((ev.clientX - r.left) / r.width) * total;
  };
  return (
    <div className="flex w-[min(290px,66vw)] items-center gap-3 py-1 pl-1 pr-1">
      <button className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${mine ? 'bg-white/12' : 'bg-accent/15'} text-ink disabled:opacity-50`} onClick={toggle} disabled={!url} aria-label={playing ? 'Duraklat' : 'Oynat'}>
        {!url && !err ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/25 border-t-white/80" /> : playing ? <IcPause size={16} /> : <IcPlay size={16} />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex h-8 cursor-pointer items-center gap-[2px]" onClick={seek} role="slider" aria-label="Sesli mesaj konumu" aria-valuenow={Math.round(pos)} aria-valuemin={0} aria-valuemax={Math.round(total)}>
          {bars.map((b, i) => <span key={i} className={`w-[3px] shrink-0 rounded-full transition-colors ${i / bars.length < progress ? 'bg-accent' : 'bg-ink/30'}`} style={{ height: `${Math.max(12, (b / max) * 100)}%` }} />)}
        </div>
        <div className="mt-0.5 flex justify-between text-[11px] text-ink/55 tabular">
          <span>{err ? 'Yüklenemedi' : duration(playing || pos ? pos : total)}</span>
          {playing && <button className="rounded-full bg-white/12 px-1.5 font-semibold" onClick={(ev) => { ev.stopPropagation(); const n = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; setRate(n); if (audio.current) audio.current.playbackRate = n; }}>{rate}×</button>}
        </div>
      </div>
      {url && <audio ref={audio} src={url} preload="metadata" onPlay={() => { setPlaying(true); window.dispatchEvent(new CustomEvent('nx-audio-started', { detail: a.mediaId })); }} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setPos(0); window.dispatchEvent(new CustomEvent('nx-audio-ended', { detail: a.mediaId })); }} onTimeUpdate={(ev) => setPos(ev.currentTarget.currentTime)} />}
    </div>
  );
}

function FileAtt({ a }: { a: Attachment }) {
  const e = useEngine();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const ext = (a.name.includes('.') ? a.name.split('.').pop()! : 'dosya').toUpperCase().slice(0, 5);
  const download = async (ev: React.MouseEvent) => {
    ev.stopPropagation(); setBusy(true); setErr('');
    try {
      const b = await e.fetchAttachment(a);
      const u = URL.createObjectURL(new Blob([b], { type: 'application/octet-stream' }));
      const link = document.createElement('a'); link.href = u; link.download = a.name.replace(/[\\/:*?"<>|]/g, '_'); link.click();
      setTimeout(() => URL.revokeObjectURL(u), 10_000);
    } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <button className="focus-ring flex w-[min(300px,66vw)] items-center gap-3 rounded-[6px] bg-black/20 p-2.5 text-left" onClick={download}>
      <span className="relative flex h-11 w-9 shrink-0 items-end justify-center rounded-[4px] bg-ink/90 pb-1 text-[8px] font-bold text-night"><IcFile size={14} className="absolute top-1.5 text-night/60" />{ext}</span>
      <span className="min-w-0 flex-1"><span className="block truncate text-[14px]">{a.name}</span><span className="text-[12px] text-ink/55">{err || `${bytes(a.size)} · ${ext}`}</span></span>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-ink/25 text-ink/70">{busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/25 border-t-white/80" /> : <IcDownload size={16} />}</span>
    </button>
  );
}

export interface BubbleProps {
  m: Message; mine: boolean; author: string; showAuthor: boolean; first: boolean; last: boolean; highlight?: boolean; isGroup: boolean; hold?: boolean; selecting?: boolean; selected?: boolean; onSelect?: (m: Message) => void;
  onMenu: (m: Message, rect: DOMRect) => void; onView: (url: string) => void; onViewOnce?: (m: Message) => void; onJump: (id: string) => void; onReply: (m: Message) => void; onQuickReact: (m: Message) => void; onRetry: (m: Message) => void;
}

export const Bubble = memo(function Bubble({ m, mine, author, showAuthor, first, last, highlight, isGroup, hold, selecting, selected, onSelect, onMenu, onView, onViewOnce, onJump, onReply, onQuickReact, onRetry }: BubbleProps) {
  const e = useEngine();
  const ref = useRef<HTMLDivElement>(null);
  const [dx, setDx] = useState(0);
  const touch = useRef<{ x: number; y: number; t: number; lp?: ReturnType<typeof setTimeout>; swiping?: boolean; moved?: boolean } | null>(null);
  const lastTap = useRef(0);

  if (m.system) {
    return <div className="my-2 flex justify-center px-6"><span className={`flex max-w-md items-center gap-1.5 rounded-lg px-3 py-1.5 text-center text-[12.5px] leading-snug shadow-sm ${m.system.kind === 'identity-changed' ? 'bg-[#2A2410] text-warn' : m.system.missed ? 'bg-panel/95 text-danger' : 'bg-panel/95 text-muted'}`}>{m.system.kind === 'call' && <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1Z" /></svg>}{m.system.kind === 'call' ? `${m.system.text} · ${time(m.ts)}` : m.system.text}</span></div>;
  }

  const atts = m.viewOnce ? [] : m.attachments ?? [];
  const media = atts.filter((a) => a.kind === 'image' || a.kind === 'video');
  const emojiOnly = !m.deleted && !!m.sticker || !m.deleted && !m.poll && !atts.length && !m.replyTo && !!m.text && EMOJI_ONLY.test(m.text.trim());
  const mediaOnly = !m.deleted && media.length > 0 && media.length === atts.length && !m.text;
  const reactions = Object.entries(m.reactions ?? {});
  const counts = reactions.reduce<Record<string, number>>((acc, [, em]) => ({ ...acc, [em]: (acc[em] ?? 0) + 1 }), {});
  const myReaction = m.reactions?.[e.account.userId];

  const open = () => ref.current && onMenu(m, ref.current.getBoundingClientRect());
  // Dokunmatik: uzun bas = menü, sağa kaydır = yanıtla, çift dokun = ❤️
  const onTouchStart = (ev: React.TouchEvent) => {
    const t = ev.touches[0];
    touch.current = { x: t.clientX, y: t.clientY, t: Date.now(), lp: setTimeout(() => { touch.current && !touch.current.moved && (navigator.vibrate?.(12), open()); touch.current = null; }, 430) };
  };
  const onTouchMove = (ev: React.TouchEvent) => {
    const s = touch.current; if (!s) return;
    const t = ev.touches[0]; const ddx = t.clientX - s.x, ddy = t.clientY - s.y;
    if (Math.abs(ddx) > 8 || Math.abs(ddy) > 8) { s.moved = true; clearTimeout(s.lp); }
    if (!s.swiping && ddx > 12 && Math.abs(ddx) > Math.abs(ddy) * 1.4 && !m.deleted) s.swiping = true;
    if (s.swiping) setDx(Math.max(0, Math.min(80, ddx * 0.7)));
  };
  const onTouchEnd = () => {
    const s = touch.current; touch.current = null;
    if (s) clearTimeout(s.lp);
    if (s?.swiping) { if (dx > 52) { navigator.vibrate?.(8); onReply(m); } setDx(0); return; }
    if (s && !s.moved && Date.now() - s.t < 250) {
      const now = Date.now();
      if (now - lastTap.current < 300 && !m.deleted) { onQuickReact(m); lastTap.current = 0; } else lastTap.current = now;
    }
  };

  const bg = emojiOnly ? '' : mine ? 'bg-own' : 'bg-card';
  const radius = mine ? `rounded-[10px] ${first ? 'rounded-tr-none' : ''}` : `rounded-[10px] ${first ? 'rounded-tl-none' : ''}`;
  const tail = first && !emojiOnly ? (mine ? 'tail-out' : 'tail-in') : '';

  return (
    <div className={`group relative flex px-[4.5%] md:px-[7%] ${mine ? 'justify-end' : 'justify-start'} ${last ? (reactions.length ? 'mb-5' : 'mb-2') : reactions.length ? 'mb-4' : 'mb-[2px]'} ${first ? 'mt-1' : ''}`}
      data-mid={m.id}>
      {selecting && <button className={`absolute inset-0 z-20 flex items-center pl-1 ${selected ? 'bg-accent/15' : ''}`} onClick={() => onSelect?.(m)} aria-pressed={!!selected} aria-label="Mesajı seç"><span className={`flex h-[20px] w-[20px] items-center justify-center rounded-full border-2 ${selected ? 'border-accent bg-accent text-night' : 'border-ink/50 bg-night/50'}`}>{selected && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4"><path d="m5 12 4.5 4.5L19 7" /></svg>}</span></button>}
      {dx > 0 && <span className="absolute left-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-ink" style={{ opacity: Math.min(1, dx / 52), transform: `translateY(-50%) scale(${0.6 + Math.min(0.4, dx / 130)})` }}><IcReply size={16} /></span>}
      <div ref={ref}
        className={`relative max-w-[86%] select-text md:max-w-[65%] ${bg} ${radius} ${tail} ${emojiOnly ? '' : 'shadow-[0_1px_0.5px_rgba(0,0,0,0.25)]'} ${highlight ? 'outline outline-2 outline-accent/80 outline-offset-2' : ''} ${mediaOnly ? 'p-[3px]' : emojiOnly ? 'px-1' : 'px-2 pb-[5px] pt-[5px]'}`}
        style={dx ? { transform: `translateX(${dx}px)` } : { transition: 'transform 160ms ease-out' }}
        onContextMenu={(ev) => { ev.preventDefault(); open(); }}
        onDoubleClick={(ev) => { if ((ev.target as HTMLElement).closest('button,a,audio,video')) return; window.getSelection()?.removeAllRanges(); if (!m.deleted) onQuickReact(m); }}
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}
        onClick={() => { if (m.status === 'failed') onRetry(m); }}>
        {!m.deleted && !emojiOnly && (
          <button className={`absolute right-1 top-1 z-10 hidden h-6 w-6 items-center justify-center rounded-full text-ink/70 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 md:flex ${mediaOnly ? 'bg-black/40' : mine ? 'bg-own' : 'bg-card'} shadow-[-6px_0_8px_-2px] ${mine ? 'shadow-own' : 'shadow-card'}`}
            aria-label="Mesaj seçenekleri" onClick={(ev) => { ev.stopPropagation(); open(); }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>
          </button>
        )}
        {showAuthor && !mine && isGroup && <div className={`truncate text-[13px] font-medium ${mediaOnly ? 'px-1.5 pb-1 pt-0.5' : 'px-0.5'}`} style={{ color: authorColor(m.author) }}>{author}</div>}
        {m.forwarded && !m.deleted && <div className={`flex items-center gap-1 text-[12.5px] italic text-ink/55 ${mediaOnly ? 'px-1.5 pb-1' : 'px-0.5'}`}><IcForward size={13} /> İletildi</div>}
        {m.replyTo && !m.deleted && (
          <button className="mb-1 flex w-full overflow-hidden rounded-[6px] bg-black/20 text-left" onClick={(ev) => { ev.stopPropagation(); onJump(m.replyTo!.id); }}>
            <span className="w-1 shrink-0" style={{ background: authorColor(m.replyTo.author) }} />
            <span className="min-w-0 px-2 py-1.5">
              <span className="block truncate text-[13px] font-medium" style={{ color: authorColor(m.replyTo.author) }}>{m.replyTo.author === e.account.userId ? 'Siz' : e.nameOf(m.replyTo.author)}</span>
              <span className="line-clamp-2 text-[13px] text-ink/60">{m.replyTo.preview}</span>
            </span>
          </button>
        )}
        {m.viewOnce && !m.deleted ? (
          <button className="flex min-w-[190px] items-center gap-3 px-1 py-1.5 pr-16 text-left disabled:cursor-default" disabled={mine || !!m.opened}
            onClick={(ev) => { ev.stopPropagation(); onViewOnce?.(m); }}>
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-[14px] font-bold ${m.opened ? 'border-dashed border-ink/35 text-ink/45' : 'border-accent text-accent'}`}>1</span>
            <span className={`text-[15px] ${m.opened ? 'italic text-ink/55' : ''}`}>{m.opened ? 'Açıldı' : m.attachments?.[0]?.kind === 'video' ? 'Video' : 'Fotoğraf'}{!m.opened && !mine && <span className="block text-[12px] text-ink/55">Görüntülemek için dokunun</span>}</span>
          </button>
        ) : m.deleted ? (
          <p className="flex items-center gap-1.5 px-0.5 pr-14 text-[14px] italic text-ink/50"><IcBlock size={15} /> {mine ? 'Bu mesajı sildiniz' : 'Bu mesaj silindi'}</p>
        ) : (
          <>
            {media.length > 0 && (
              <div className={`relative grid gap-[3px] ${media.length > 1 ? 'grid-cols-2' : ''}`}>
                {media.map((a) => (a.kind === 'image' ? <ImageAtt key={`${a.mediaId}${hold}`} hold={hold} a={a} onView={onView} single={media.length === 1 && !m.text} /> : <VideoAtt key={a.mediaId} a={a} />))}
                {mediaOnly && <span className="absolute bottom-1.5 right-1.5"><Meta m={m} mine={mine} overlay /></span>}
              </div>
            )}
            {atts.filter((a) => a.kind === 'audio').map((a) => <AudioAtt key={a.mediaId} a={a} mine={mine} />)}
            {atts.filter((a) => a.kind === 'file').map((a) => <div key={a.mediaId} className="mb-0.5"><FileAtt a={a} /></div>)}
            {m.sticker ? <StickerView s={m.sticker} size={m.sticker.id ? 150 : 170} /> : m.poll ? <PollView m={m} /> : emojiOnly ? <p className="text-[42px] leading-[1.15]">{m.text}</p>
              : m.text ? <p className={`whitespace-pre-wrap break-words msg-text px-0.5 leading-[1.35] ${media.length ? 'pt-1' : ''}`}><RichText text={m.text} mentions={m.mentions} /><span className={`inline-block ${mine ? 'w-[74px]' : 'w-[52px]'} ${m.edited ? 'md:w-[132px]' : ''}`} /></p> : null}
          </>
        )}
        {!mediaOnly && (
          <span className={`float-right -mb-[1px] ${emojiOnly ? 'rounded-full bg-black/35 px-1.5 py-0.5' : '-mt-[15px]'} ml-2 flex justify-end`}><Meta m={m} mine={mine} /></span>
        )}
        {m.status === 'failed' && <p className="clear-both mt-1 text-[12px] text-danger">{m.failReason === 'identity' ? 'Güvenlik numarası değişti. Göndermek için onaylayın.' : 'Gönderilemedi. Tekrar denemek için dokunun.'}</p>}
        {reactions.length > 0 && (
          <button className={`absolute -bottom-[15px] ${mine ? 'right-2' : 'left-2'} flex items-center gap-0.5 rounded-full border-2 border-night bg-card px-1.5 py-[1px] text-[13px] leading-5 ${myReaction ? 'bg-[#22352C]' : ''}`}
            onClick={(ev) => { ev.stopPropagation(); open(); }} aria-label="Tepkiler">
            {Object.entries(counts).slice(0, 3).map(([em]) => <span key={em}>{em}</span>)}
            {reactions.length > 1 && <span className="pl-0.5 text-[12px] text-muted tabular">{reactions.length}</span>}
          </button>
        )}
        {m.status === 'sending' && media.length > 0 && <span className="absolute inset-0 flex items-center justify-center rounded-[10px] bg-black/30"><IcClock /></span>}
      </div>
    </div>
  );
});
