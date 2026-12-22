import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Api, browserTransport, ApiError } from '../lib/api';
import { Vault } from '../crypto/vault';
const loadAccount = () => import('../core/account');
import type { Engine } from '../core/engine';
import { EngineCtx } from './useEngine';
import { AuthScreen } from './screens/Auth';
import { LockScreen } from './screens/Lock';
import { Wordmark } from './components/Logo';
import { UpdateBar } from './toast';

const Main = lazy(() => import('./screens/Main'));

type Phase = { k: 'boot' } | { k: 'auth' } | { k: 'locked'; error?: string; expired?: boolean } | { k: 'ready'; engine: Engine };

export function App() {
  const api = useMemo(() => new Api(browserTransport()), []);
  const [phase, setPhase] = useState<Phase>({ k: 'boot' });

  useEffect(() => {
    Vault.exists().then((e) => setPhase(e ? { k: 'locked' } : { k: 'auth' })).catch(() => setPhase({ k: 'auth' }));
    // Kriptografi modüllerini ilk ekran çizildikten sonra arka planda önceden yükle
    const idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 300));
    idle(() => { void loadAccount(); void import('../crypto/vault').then((m) => m.loadSodium()); void import('./screens/Main'); });
    // Uykudaki ücretsiz sunucuyu kullanıcı parolasını yazarken uyandır
    void fetch('/v1/ping', { cache: 'no-store' }).catch(() => {});
  }, []);

  const ready = useCallback(async (engine: Engine) => {
    engine.onKicked = () => { engine.stop(); engine.vault.lock(); setPhase({ k: 'locked', expired: true, error: 'Bu cihazın bağlantısı kaldırıldı veya oturum sona erdi.' }); };
    await engine.start();
    setPhase({ k: 'ready', engine });
  }, []);

  const lock = useCallback(() => {
    setPhase((p) => { if (p.k === 'ready') { p.engine.stop(); p.engine.vault.lock(); } return { k: 'locked' }; });
  }, []);

  const unlock = async (pass: string) => {
    try { const A = await loadAccount(); await ready(await A.unlock(api, pass)); }
    catch (e: any) {
      if (e instanceof ApiError && e.status === 401) setPhase({ k: 'locked', expired: true, error: 'Oturum sona erdi. Bu cihazı yeniden bağlamanız gerekiyor.' });
      else throw e;
    }
  };
  const wipe = async () => { await api.post('/v1/auth/logout').catch(() => {}); await Vault.destroy(); setPhase({ k: 'auth' }); };

  if (phase.k === 'boot') return <Splash />;
  if (phase.k !== 'ready') return <><UpdateBar />{phase.k === 'auth' ? <AuthScreen api={api} onReady={ready} /> : <LockScreen onUnlock={unlock} onWipe={wipe} error={phase.error} expired={phase.expired} />}</>;
  return (
    <EngineCtx.Provider value={phase.engine}>
      <AutoLock engine={phase.engine} onLock={lock} />
      <UpdateBar />
      <Suspense fallback={<Splash />}><Main onLock={lock} onLogout={wipe} /></Suspense>
    </EngineCtx.Provider>
  );
}

function Splash() { return <div className="flex h-full items-center justify-center"><Wordmark /></div>; }

/** Hareketsizlikte otomatik kilitleme + odak kaybında gizlilik perdesi */
function AutoLock({ engine, onLock }: { engine: Engine; onLock: () => void }) {
  const last = useRef(Date.now());
  useEffect(() => {
    const bump = () => { last.current = Date.now(); };
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => {
      const m = engine.settings.autoLockMinutes;
      if (m > 0 && Date.now() - last.current > m * 60_000) onLock();
    }, 10_000);
    const shield = () => document.documentElement.classList.toggle('shield-on', engine.settings.privacyShield && (document.hidden || !document.hasFocus()));
    window.addEventListener('blur', shield); window.addEventListener('focus', shield); document.addEventListener('visibilitychange', shield);
    const online = () => engine.reconnectNow();
    window.addEventListener('online', online);
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); clearInterval(t); window.removeEventListener('blur', shield); window.removeEventListener('focus', shield); document.removeEventListener('visibilitychange', shield); window.removeEventListener('online', online); };
  }, [engine, onLock]);
  return null;
}
