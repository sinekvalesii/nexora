import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './index.css';

// iOS Safari'de klavye açıldığında görünür alan küçülür; uygulama yüksekliğini buna eşitle
const vv = window.visualViewport;
const fitViewport = () => {
  document.documentElement.style.setProperty('--app-h', `${Math.round(vv?.height ?? window.innerHeight)}px`);
  if (window.scrollY) window.scrollTo(0, 0);
};
vv?.addEventListener('resize', fitViewport); vv?.addEventListener('scroll', fitViewport);
window.addEventListener('orientationchange', fitViewport);
fitViewport();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
