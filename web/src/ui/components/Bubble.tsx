import { memo, useEffect, useState } from 'react';
import { useEngine } from '../useEngine';
import type { Attachment, Message } from '../../core/types';
import { bytes, duration, time } from '../format';
import { IcAlert, IcCheck, IcCheck2, IcClock, IcDownload, IcFile, IcForward, IcMore, IcPlay, IcTimer } from './icons';

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,:;"')\]])/g;
/** Metni güvenli şekilde işle: HTML asla yorumlanmaz, yalnızca bağlantılar <a> olur. */
function RichText({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return <>{parts.map((p, i) => (i % 2 === 1 ? <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline break-all">{p}</a> : <span key={i}>{p}</span>))}</>;
}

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

function ImageAtt({ a, onView }: { a: Attachment; onView: (url: string) => void }) {
  const { url, err } = useBlobUrl(a, true);
  const ratio = a.width && a.height ? a.height / a.width : 0.75;
  return (
    <button className="focus-ring relative block w-[min(320px,70vw)] overflow-hidden rounded-lg bg-card" style={{ aspectRatio: `1 / ${Math.min(1.6, Math.max(0.5, ratio))}` }} onClick={() => url && onView(url)} aria-label="Fotoğrafı büyüt">
      {a.thumb && !url && <img src={a.thumb} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover blur-md" />}
      {url && <img src={url} alt={a.name} className="absolute inset-0 h-full w-full object-cover" />}
      {err && <span className="absolute inset-0 flex items-center justify-center text-xs text-danger">{err}</span>}
    </button>
  );
}
function VideoAtt({ a }: { a: Attachment }) {
  const [go, setGo] = useState(false);
  const { url, err } = useBlobUrl(a, go);
  if (url) return <video src={url} controls autoPlay className="w-[min(320px,70vw)] rounded-lg bg-black" />;
  return (
    <button className="focus-ring relative flex aspect-video w-[min(320px,70vw)] items-center justify-center overflow-hidden rounded-lg bg-card" onClick={() => setGo(true)} aria-label="Videoyu oynat">
      {a.thumb && <img src={a.thumb} alt="" className="absolute inset-0 h-full w-full object-cover opacity-70" />}
      <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-black/60">{go ? <IcClock /> : <IcPlay />}</span>
      <span className="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 text-xs">{bytes(a.size)}</span>
      {err && <span className="absolute inset-x-0 top-2 text-center text-xs text-danger">{err}</span>}
    </button>
  );
}
function AudioAtt({ a }: { a: Attachment }) {
  const { url, err } = useBlobUrl(a, true);
  return (
    <div className="flex w-[min(300px,70vw)] items-center gap-2">
      {url ? <audio src={url} controls preload="metadata" className="h-10 w-full" /> : <span className="text-xs text-muted">{err ?? 'Sesli mesaj yükleniyor…'}</span>}
      {a.duration ? <span className="shrink-0 text-xs text-muted">{duration(a.duration)}</span> : null}
    </div>
  );
}
function FileAtt({ a }: { a: Attachment }) {
  const e = useEngine();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const download = async () => {
    setBusy(true); setErr('');
    try {
      const b = await e.fetchAttachment(a);
      const u = URL.createObjectURL(new Blob([b], { type: 'application/octet-stream' }));
      const link = document.createElement('a'); link.href = u; link.download = a.name.replace(/[\\/:*?"<>|]/g, '_'); link.click();
      setTimeout(() => URL.revokeObjectURL(u), 10_000);
    } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <button className="focus-ring flex w-[min(300px,70vw)] items-center gap-3 rounded-lg bg-black/20 p-3 text-left" onClick={download}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent"><IcFile /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{a.name}</span><span className="text-xs text-muted">{err || `${bytes(a.size)} · ${(a.name.includes('.') ? a.name.split('.').pop()! : 'dosya').toUpperCase().slice(0, 6)}`}</span></span>
      <IcDownload className={busy ? 'animate-pulse' : ''} />
    </button>
  );
}

function Status({ m }: { m: Message }) {
  if (m.status === 'sending') return <IcClock size={14} aria-label="gönderiliyor" />;
  if (m.status === 'failed') return <IcAlert size={14} className="text-danger" aria-label="gönderilemedi" />;
  if (m.status === 'read') return <IcCheck2 size={16} className="text-sky-400" aria-label="okundu" />;
  if (m.status === 'delivered') return <IcCheck2 size={16} aria-label="iletildi" />;
  return <IcCheck size={14} aria-label="gönderildi" />;
}

export const Bubble = memo(function Bubble({ m, mine, author, showAuthor, highlight, onMenu, onView, onJump }: {
  m: Message; mine: boolean; author: string; showAuthor: boolean; highlight?: boolean;
  onMenu: (m: Message, el: HTMLElement) => void; onView: (url: string) => void; onJump: (id: string) => void;
}) {
  const e = useEngine();
  if (m.system) {
    return <div className="my-2 flex justify-center px-4"><span className={`max-w-md rounded-lg px-3 py-1.5 text-center text-xs ${m.system.kind === 'identity-changed' ? 'bg-warn/10 text-warn' : 'bg-card/80 text-muted'}`}>{m.system.text}</span></div>;
  }
  const reactions = Object.entries(m.reactions ?? {});
  const counts = reactions.reduce<Record<string, number>>((acc, [, em]) => ({ ...acc, [em]: (acc[em] ?? 0) + 1 }), {});
  return (
    <div className={`group flex px-3 md:px-[6%] ${mine ? 'justify-end' : 'justify-start'} ${reactions.length ? 'mb-4' : 'mb-1'}`} data-mid={m.id}>
      <div className={`relative max-w-[85%] md:max-w-[65%] rounded-xl px-2.5 pb-1.5 pt-1.5 shadow-sm transition-shadow ${mine ? 'rounded-tr-sm bg-[#14532D]' : 'rounded-tl-sm bg-card'} ${highlight ? 'ring-2 ring-accent' : ''}`}
        onContextMenu={(ev) => { ev.preventDefault(); onMenu(m, ev.currentTarget); }}>
        {!m.deleted && <button className={`absolute top-1 ${mine ? '-left-9' : '-right-9'} icon-btn h-8 w-8 opacity-0 group-hover:opacity-100 focus:opacity-100 max-md:opacity-60`} aria-label="Mesaj seçenekleri" onClick={(ev) => onMenu(m, ev.currentTarget)}><IcMore size={16} /></button>}
        {showAuthor && !mine && <div className="mb-0.5 px-0.5 text-xs font-semibold text-accent">{author}</div>}
        {m.forwarded && !m.deleted && <div className="mb-1 flex items-center gap-1 px-0.5 text-xs italic text-muted"><IcForward size={12} /> İletildi</div>}
        {m.replyTo && !m.deleted && (
          <button className="mb-1 block w-full rounded-md border-l-4 border-accent bg-black/20 px-2 py-1 text-left" onClick={() => onJump(m.replyTo!.id)}>
            <span className="block text-xs font-semibold text-accent">{e.nameOf(m.replyTo.author)}</span>
            <span className="line-clamp-2 text-xs text-muted">{m.replyTo.preview}</span>
          </button>
        )}
        {m.deleted ? <p className="px-0.5 text-sm italic text-muted">🚫 Bu mesaj silindi</p> : (
          <>
            {m.attachments?.map((a) => (
              <div key={a.mediaId} className="mb-1">
                {a.kind === 'image' ? <ImageAtt a={a} onView={onView} /> : a.kind === 'video' ? <VideoAtt a={a} /> : a.kind === 'audio' ? <AudioAtt a={a} /> : <FileAtt a={a} />}
              </div>
            ))}
            {m.text && <p className="whitespace-pre-wrap break-words px-0.5 text-[15px] leading-snug"><RichText text={m.text} /><span className="inline-block w-16" /></p>}
          </>
        )}
        <div className={`flex items-center justify-end gap-1 text-[11px] text-ink/60 ${m.text && !m.deleted ? '-mt-4' : ''}`}>
          {m.expiresIn ? <IcTimer size={12} aria-label="kaybolan mesaj" /> : null}
          {m.edited && !m.deleted && <span>düzenlendi</span>}
          <span>{time(m.ts)}</span>
          {mine && !m.deleted && <Status m={m} />}
        </div>
        {m.status === 'failed' && <p className="mt-1 text-xs text-danger">{m.failReason === 'identity' ? 'Güvenlik numarası değişti — göndermek için onaylayın' : 'Gönderilemedi — yeniden denemek için dokunun'}</p>}
        {reactions.length > 0 && (
          <div className={`absolute -bottom-3.5 ${mine ? 'right-2' : 'left-2'} flex items-center gap-0.5 rounded-full border border-line bg-panel px-1.5 py-0.5 text-xs`}>
            {Object.entries(counts).map(([em, n]) => <span key={em}>{em}{n > 1 ? <span className="ml-0.5 text-muted">{n}</span> : null}</span>)}
          </div>
        )}
      </div>
    </div>
  );
});
