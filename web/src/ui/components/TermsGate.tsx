import { useState } from 'react';
import { useEngine } from '../useEngine';
import { toastError } from '../toast';

export function TermsText({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const a = 'text-accent underline underline-offset-2';
  return (
    <label className="flex cursor-pointer items-start gap-3 text-[13px] leading-relaxed text-muted">
      <input type="checkbox" className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[#22C55E]" checked={checked} onChange={(x) => onChange(x.target.checked)} aria-label="Kullanım Koşulları'nı kabul ediyorum" />
      <span><a className={a} href="/kosullar" target="_blank" rel="noopener">Kullanım Koşulları</a>'nı ve <a className={a} href="/cocuk-guvenligi" target="_blank" rel="noopener">güvenlik standartlarını</a> kabul ediyorum; <a className={a} href="/gizlilik" target="_blank" rel="noopener">Gizlilik Politikası</a>'nı okudum.</span>
    </label>
  );
}
/** Koşullar eklenmeden önce açılmış hesaplar için tek seferlik onay */
export function TermsGate() {
  const e = useEngine();
  const [ok, setOk] = useState(false);
  if (!e.termsNeeded) return null;
  return (
    <div className="fixed inset-0 z-[68] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Kullanım Koşulları">
      <div className="anim-sheet safe-bottom w-full rounded-t-2xl bg-panel p-5 sm:max-w-[440px] sm:rounded-2xl">
        <h2 className="text-[19px] font-medium">Kullanım Koşulları</h2>
        <p className="my-3 text-[14px] leading-relaxed text-muted">Nexora artık bir Android uygulaması olarak da sunuluyor. Devam etmek için koşulları kabul edin.</p>
        <TermsText checked={ok} onChange={setOk} />
        <button className="btn-primary mt-5 w-full" disabled={!ok} onClick={() => void e.acceptTerms().catch(toastError)}>Kabul et ve devam et</button>
      </div>
    </div>
  );
}
