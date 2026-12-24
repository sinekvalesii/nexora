import { TermsText } from '../components/TermsGate';
import { FormEvent, useEffect, useRef, useState } from 'react';
import type { Api } from '../../lib/api';
const loadA = () => import('../../core/account');
import type { Engine } from '../../core/engine';
import { Wordmark } from '../components/Logo';
import { ErrorText } from '../components/Modal';
import { IcAlert, IcLock, IcQr } from '../components/icons';

type Tab = 'register' | 'login' | 'link';

export function AuthScreen({ api, onReady }: { api: Api; onReady: (e: Engine) => void }) {
  const [tab, setTab] = useState<Tab>('register');
  return (
    <div className="safe-top flex min-h-full items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="mb-7 flex flex-col items-center gap-4 text-center">
          <Wordmark size={40} />
          <p className="max-w-xs text-[14px] leading-relaxed text-muted">Telefon numarası gerekmez. Mesajlarınızı yalnızca siz ve konuştuğunuz kişi okuyabilir.</p>
        </div>
        <div className="card overflow-hidden">
          <div role="tablist" className="grid grid-cols-3 border-b border-line text-sm">
            {([['register', 'Kayıt ol'], ['login', 'Giriş yap'], ['link', 'Cihaz bağla']] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className={`focus-ring py-3 font-medium transition-colors ${tab === k ? 'border-b-2 border-accent text-ink' : 'text-muted hover:text-ink'}`}>{l}</button>
            ))}
          </div>
          <div className="p-5">
            {tab === 'register' && <Register api={api} onReady={onReady} />}
            {tab === 'login' && <Login api={api} onReady={onReady} onLink={() => setTab('link')} />}
            {tab === 'link' && <Link api={api} onReady={onReady} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Register({ api, onReady }: { api: Api; onReady: (e: Engine) => void }) {
  const [f, setF] = useState({ username: '', displayName: '', password: '', confirm: '' });
  const [terms, setTerms] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('');
    if (!terms) return setErr('Devam etmek için Kullanım Koşulları\'nı kabul edin');
    if (f.password !== f.confirm) return setErr('Parolalar eşleşmiyor');
    if (f.password.length < 10) return setErr('Parola en az 10 karakter olmalı');
    setBusy(true);
    try { const A = await loadA(); onReady(await A.register(api, { username: f.username, displayName: f.displayName || f.username, password: f.password })); }
    catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <div><label className="label" htmlFor="r-u">Kullanıcı adı</label>
        <input id="r-u" className="input" autoComplete="username" required pattern="[a-zA-Z0-9_.]{3,32}" title="3-32 karakter: harf, rakam, _ ve ." value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} placeholder="ornek_kullanici" /></div>
      <div><label className="label" htmlFor="r-d">Görünen ad</label>
        <input id="r-d" className="input" maxLength={48} value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} placeholder="Adınız" /></div>
      <div><label className="label" htmlFor="r-p">Parola</label>
        <input id="r-p" className="input" type="password" autoComplete="new-password" required minLength={10} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
      <div><label className="label" htmlFor="r-c">Parola (tekrar)</label>
        <input id="r-c" className="input" type="password" autoComplete="new-password" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></div>
      <p className="text-xs text-muted">Bu parola, bu cihazdaki mesajlarınızı da korur. Unutursanız kurtarılamaz.</p>
      <TermsText checked={terms} onChange={setTerms} />
      <ErrorText>{err}</ErrorText>
      <button className="btn-primary w-full" disabled={busy}>{busy ? 'Anahtarlar oluşturuluyor…' : 'Hesap oluştur'}</button>
    </form>
  );
}

function Login({ api, onReady, onLink }: { api: Api; onReady: (e: Engine) => void; onLink: () => void }) {
  const [f, setF] = useState({ username: '', password: '', code: '' });
  const [step, setStep] = useState<'cred' | 'totp' | 'confirm'>('cred');
  const [pending, setPending] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const run = (fn: () => Promise<void>) => async (e: FormEvent) => { e.preventDefault(); setErr(''); setBusy(true); try { await fn(); } catch (x: any) { setErr(x.message); } finally { setBusy(false); } };

  if (step === 'cred') return (
    <form onSubmit={run(async () => { const A = await loadA(); const r = await A.loginStart(api, f.username, f.password); setPending(r.pendingToken); setStep(r.totpRequired ? 'totp' : 'confirm'); })} className="space-y-4">
      <div className="flex gap-3 rounded-lg border border-line bg-card/50 p-3 text-xs text-muted">
        <IcQr className="mt-0.5 shrink-0 text-accent" />
        <span>Hesabınız başka bir cihazda açıksa <button type="button" onClick={onLink} className="font-semibold text-accent hover:underline">cihaz bağlayın</button>. Parola ile giriş, telefonunuzu kaybettiğinizde içindir.</span>
      </div>
      <div><label className="label" htmlFor="l-u">Kullanıcı adı</label><input id="l-u" className="input" autoComplete="username" required value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></div>
      <div><label className="label" htmlFor="l-p">Parola</label><input id="l-p" className="input" type="password" autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
      <ErrorText>{err}</ErrorText>
      <button className="btn-primary w-full" disabled={busy}>{busy ? 'Doğrulanıyor…' : 'Devam'}</button>
    </form>
  );
  if (step === 'totp') return (
    <form onSubmit={run(async () => { const A = await loadA(); await A.loginTotp(api, pending, f.code); setStep('confirm'); })} className="space-y-4">
      <p className="text-sm text-muted">Kimlik doğrulayıcı uygulamanızdaki 6 haneli kodu girin.</p>
      <input className="input text-center text-2xl tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, '') })} />
      <ErrorText>{err}</ErrorText>
      <button className="btn-primary w-full" disabled={busy}>Doğrula</button>
    </form>
  );
  return (
    <form onSubmit={run(async () => { const A = await loadA(); onReady(await A.loginResetIdentity(api, pending, f.username, f.password)); })} className="space-y-4">
      <div className="flex gap-3 rounded-lg border border-warn/30 bg-warn/10 p-3 text-sm">
        <IcAlert className="mt-0.5 shrink-0 text-warn" />
        <div className="space-y-1.5">
          <p className="font-semibold text-warn">Yeni güvenlik anahtarı oluşturulacak</p>
          <ul className="list-disc space-y-1 pl-4 text-xs text-ink/80">
            <li>Diğer tüm cihazlarınızın oturumu kapatılır.</li>
            <li>Kişileriniz güvenlik numaranızın değiştiği uyarısını görür.</li>
            <li>Eski mesaj geçmişi bu cihaza aktarılmaz (şifreli yedeğiniz varsa Ayarlar'dan geri yükleyebilirsiniz).</li>
          </ul>
        </div>
      </div>
      <ErrorText>{err}</ErrorText>
      <button className="btn-primary w-full" disabled={busy}>{busy ? 'Anahtarlar oluşturuluyor…' : 'Anladım, devam et'}</button>
      <button type="button" className="btn-ghost w-full" onClick={onLink}>Bunun yerine cihaz bağla</button>
    </form>
  );
}

function Link({ api, onReady }: { api: Api; onReady: (e: Engine) => void }) {
  const [pass, setPass] = useState({ a: '', b: '' });
  const [qr, setQr] = useState(''); const [raw, setRaw] = useState(''); const [err, setErr] = useState(''); const [started, setStarted] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const start = async (e: FormEvent) => {
    e.preventDefault(); setErr('');
    if (pass.a.length < 8) return setErr('Cihaz parolası en az 8 karakter olmalı');
    if (pass.a !== pass.b) return setErr('Parolalar eşleşmiyor');
    setStarted(true); abort.current = new AbortController();
    try {
      const [A, { default: QRCode }] = await Promise.all([loadA(), import('qrcode')]);
      const engine = await A.linkAsNewDevice(api, pass.a, async (s) => { setRaw(s); setQr(await QRCode.toDataURL(s, { margin: 1, width: 280, errorCorrectionLevel: 'M', color: { dark: '#0B1120', light: '#F9FAFB' } })); }, abort.current.signal);
      onReady(engine);
    } catch (x: any) { setErr(x.message); setStarted(false); setQr(''); }
  };
  if (!started) return (
    <form onSubmit={start} className="space-y-4">
      <p className="text-sm text-muted">Bu cihazı mevcut hesabınıza bağlayın. Önce bu cihazdaki şifreli kasa için bir parola belirleyin.</p>
      <div><label className="label" htmlFor="k-a">Cihaz parolası</label><input id="k-a" className="input" type="password" autoComplete="new-password" required value={pass.a} onChange={(e) => setPass({ ...pass, a: e.target.value })} /></div>
      <div><label className="label" htmlFor="k-b">Cihaz parolası (tekrar)</label><input id="k-b" className="input" type="password" autoComplete="new-password" required value={pass.b} onChange={(e) => setPass({ ...pass, b: e.target.value })} /></div>
      <ErrorText>{err}</ErrorText>
      <button className="btn-primary w-full"><IcQr /> QR kodu göster</button>
    </form>
  );
  return (
    <div className="space-y-4 text-center">
      <div className="mx-auto flex h-[280px] w-[280px] items-center justify-center rounded-xl bg-ink">
        {qr ? <img src={qr} alt="Cihaz eşleştirme QR kodu" width={280} height={280} className="rounded-xl" /> : <span className="text-sm text-night">Hazırlanıyor…</span>}
      </div>
      <ol className="space-y-1.5 text-left text-sm text-muted">
        <li>1. Nexora'nın açık olduğu cihazda <b className="text-ink">Ayarlar → Bağlı cihazlar</b>'a gidin.</li>
        <li>2. <b className="text-ink">Cihaz bağla</b>'ya dokunup bu kodu tarayın.</li>
      </ol>
      {raw && <details className="text-left text-xs text-muted"><summary className="cursor-pointer">Kamera yok mu? Kodu kopyalayın</summary>
        <div className="mt-2 flex gap-2"><input readOnly className="input font-mono text-xs" value={raw} aria-label="Eşleştirme kodu" onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="btn-ghost border border-line" onClick={() => void navigator.clipboard.writeText(raw)}>Kopyala</button></div></details>}
      <p className="flex items-center justify-center gap-1.5 text-xs text-muted"><IcLock size={14} /> Hesap anahtarınız uçtan uca şifreli olarak aktarılır.</p>
      <ErrorText>{err}</ErrorText>
    </div>
  );
}
