// Android geri tuşu / geri jesti: önce açık pencereyi, menüyü veya sohbeti kapatır; hiçbir şey açık değilse uygulamadan çıkar.
import { useEffect, useRef } from 'react';
const stack: { fn: () => void }[] = [];
let sentinel = false, ignore = 0, timer: ReturnType<typeof setTimeout> | undefined;
const mobile = () => window.matchMedia('(max-width: 767px), (display-mode: standalone)').matches;
const arm = () => { if (!sentinel) { history.pushState({ nxBack: 1 }, ''); sentinel = true; } };
window.addEventListener('popstate', () => {
  if (ignore) { ignore--; return; }
  sentinel = false;
  const top = stack.pop();
  if (stack.length) arm();
  top?.fn();
});
export function useBack(active: boolean, onBack: () => void) {
  const f = useRef(onBack); f.current = onBack;
  useEffect(() => {
    if (!active || !mobile()) return;
    const item = { fn: () => f.current() };
    stack.push(item); arm();
    return () => {
      const i = stack.indexOf(item); if (i >= 0) stack.splice(i, 1);
      clearTimeout(timer);
      // Ekrandaki düğmeyle kapatıldıysa boşta kalan geçmiş kaydını temizle
      timer = setTimeout(() => { if (!stack.length && sentinel) { sentinel = false; ignore++; history.back(); } }, 60);
    };
  }, [active]);
}
