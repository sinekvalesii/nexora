import { useEffect, useState } from 'react';
type T = { id: number; text: string; kind: 'info' | 'error'; action?: { label: string; run: () => void } };
let items: T[] = []; let seq = 0; const subs = new Set<() => void>();
export function toast(text: string, kind: T['kind'] = 'info', action?: T['action']) {
  const t = { id: ++seq, text, kind, action }; items = [...items.filter((x) => x.action), t].slice(-2); subs.forEach((s) => s());
  setTimeout(() => { items = items.filter((x) => x.id !== t.id); subs.forEach((s) => s()); }, action ? 6000 : 4000);
}
export const toastError = (e: unknown) => { console.warn('[nexora]', (e as any)?.message); toast((e as any)?.message ?? 'Bir hata oluştu', 'error'); };
import { applyUpdate, onUpdate, updateReady } from '../version';
export function UpdateBar() {
  const [ready, setReady] = useState(updateReady);
  useEffect(() => onUpdate(() => setReady(true)) as () => void, []);
  if (!ready) return null;
  return (
    <div className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+8px)] z-[65] flex justify-center px-4">
      <button onClick={() => void applyUpdate()} className="anim-pop flex items-center gap-3 rounded-full bg-accent px-5 py-2.5 text-[14px] font-medium text-night shadow-[0_8px_30px_rgba(0,0,0,0.5)]">Yeni sürüm hazır · <span className="underline">Yenile</span></button>
    </div>
  );
}

export function Toaster() {
  const [, f] = useState(0);
  useEffect(() => { const s = () => f((x) => x + 1); subs.add(s); return () => { subs.delete(s); }; }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4" aria-live="polite">
      {items.map((t) => <div key={t.id} className={`anim-pop pointer-events-auto flex items-center gap-4 rounded-lg px-4 py-2.5 text-[14px] shadow-2xl ${t.kind === 'error' ? 'bg-danger text-night' : 'bg-[#2A3547] text-ink'}`}>{t.text}{t.action && <button className="font-semibold text-accent" onClick={() => { t.action!.run(); items = items.filter((x) => x.id !== t.id); subs.forEach((s) => s()); }}>{t.action.label}</button>}</div>)}
    </div>
  );
}
