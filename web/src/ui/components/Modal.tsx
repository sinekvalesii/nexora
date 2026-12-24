import { ReactNode, useEffect, useRef } from 'react';
import { IcClose } from './icons';
import { useBack } from '../back';

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useBack(true, onClose);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', k);
    ref.current?.querySelector<HTMLElement>(window.matchMedia('(pointer: fine)').matches ? 'input,button,textarea,select' : 'button')?.focus();
    return () => window.removeEventListener('keydown', k);
  }, []);
  return (
    <div className="anim-fade fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`anim-sheet sm:anim-pop safe-bottom max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-panel shadow-[0_20px_60px_rgba(0,0,0,0.6)] sm:rounded-2xl ${wide ? 'sm:max-w-2xl' : 'sm:max-w-[440px]'}`}>
        <div className="sticky top-0 z-10 flex items-center justify-between bg-panel px-5 pb-2 pt-4">
          <h2 className="text-[19px] font-medium">{title}</h2>
          <button className="icon-btn -mr-2" onClick={onClose} aria-label="Kapat"><IcClose /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-3">
      <span><span className="block text-sm">{label}</span>{hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}</span>
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="relative mt-0.5 h-6 w-11 shrink-0 rounded-full bg-[#374151] transition-colors peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent/70 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-ink after:transition-transform peer-checked:after:translate-x-5" />
    </label>
  );
}

export function ErrorText({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{children}</p>;
}
