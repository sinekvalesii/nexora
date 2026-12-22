// Yeni sürüm denetimi: ana ekrana eklenmiş uygulama (PWA) arka planda açık kaldığında eski sürümde takılı kalmasın.
declare const __BUILD_ID__: string;
export const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

let listeners = new Set<() => void>();
export let updateReady = false;
export const onUpdate = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };

async function latest(): Promise<string | null> {
  try { const r = await fetch('/version.json', { cache: 'no-store' }); return r.ok ? (await r.json()).id : null; } catch { return null; }
}
/** Yeni sürümü uygula: service worker'ı güncelle ve sayfayı yeniden yükle */
export async function applyUpdate() {
  try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch { /* yok */ }
  location.reload();
}
export function startUpdateChecks(isBusy: () => boolean) {
  if (BUILD_ID === 'dev') return;
  const bootAt = Date.now();
  const check = async () => {
    const id = await latest();
    if (!id || id === BUILD_ID) return;
    // Açılıştan hemen sonra veya ekran gizliyken fark edilirse sessizce yenile; aksi halde kullanıcıya sor
    if ((Date.now() - bootAt < 8000 || document.hidden) && !isBusy()) return applyUpdate();
    if (!updateReady) { updateReady = true; listeners.forEach((l) => l()); }
  };
  void check();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void check(); });
  window.addEventListener('focus', () => void check());
  setInterval(() => void check(), 5 * 60_000);
}
