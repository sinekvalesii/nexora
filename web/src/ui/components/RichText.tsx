import { useMemo, useState } from 'react';
import { parseRich, type Node } from '../../core/richtext';

function Spoiler({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return <span role={open ? undefined : 'button'} aria-label={open ? undefined : 'Gizli metin, göstermek için dokunun'} onClick={(ev) => { if (!open) { ev.stopPropagation(); setOpen(true); } }} className={open ? 'rounded bg-ink/10' : 'spoiler'}><span className={open ? '' : 'invisible'}>{children}</span></span>;
}
const render = (ns: Node[]): React.ReactNode => ns.map((n, i) => {
  if (n.t === 'text') return <span key={i}>{n.v}</span>;
  if (n.t === 'link') return <a key={i} href={n.v} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-read hover:underline" onClick={(e) => e.stopPropagation()}>{n.v}</a>;
  if (n.t === 'mention') return <span key={i} className="font-medium text-read">{n.v}</span>;
  if (n.t === 'code') return n.block ? <code key={i} className="my-1 block overflow-x-auto whitespace-pre rounded-md bg-black/30 px-2 py-1.5 font-mono text-[0.88em]">{n.v}</code> : <code key={i} className="rounded bg-black/25 px-1 font-mono text-[0.9em]">{n.v}</code>;
  const c = render(n.c);
  return n.m === 'b' ? <strong key={i} className="font-semibold">{c}</strong> : n.m === 'i' ? <em key={i}>{c}</em> : n.m === 's' ? <s key={i}>{c}</s> : <Spoiler key={i}>{c}</Spoiler>;
});
/** Metin hiçbir zaman HTML olarak yorumlanmaz; yalnızca bilinen biçimler React öğesine dönüşür. */
export function RichText({ text, mentions }: { text: string; mentions?: string[] }) {
  return <>{useMemo(() => render(parseRich(text, mentions?.length ? new Set(mentions) : undefined)), [text, mentions])}</>;
}
