import { useEffect, useRef, useState } from 'react';

/** Kamera ile QR tarama (BarcodeDetector varsa onu, yoksa jsQR kullanır). Kamera yoksa metin girişi sunar. */
export function QrScanner({ onResult, hint }: { onResult: (s: string) => void; hint?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  const [manual, setManual] = useState('');
  const done = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null; let raf = 0; let alive = true;
    const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const Detector = (window as any).BarcodeDetector;
    const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null;
    (async () => {
      try {
        const jsQR = detector ? null : (await import('jsqr')).default;
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (!alive || !video.current) return;
        video.current.srcObject = stream; await video.current.play();
        const loop = async () => {
          if (!alive || done.current || !video.current) return;
          const v = video.current;
          if (v.readyState >= 2) {
            let text: string | null = null;
            if (detector) { try { const r = await detector.detect(v); text = r[0]?.rawValue ?? null; } catch { /* yoksay */ } }
            else {
              const w = 480, h = Math.round((v.videoHeight / v.videoWidth) * 480) || 360;
              canvas.width = w; canvas.height = h; ctx.drawImage(v, 0, 0, w, h);
              text = jsQR!(ctx.getImageData(0, 0, w, h).data, w, h)?.data ?? null;
            }
            if (text) { done.current = true; onResult(text); return; }
          }
          raf = window.setTimeout(() => requestAnimationFrame(() => void loop()), 120) as unknown as number;
        };
        void loop();
      } catch { setErr('Kameraya erişilemedi. Kodu aşağıya yapıştırabilirsiniz.'); }
    })();
    return () => { alive = false; clearTimeout(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onResult]);

  return (
    <div className="space-y-3">
      {!err && <div className="relative mx-auto aspect-square w-full max-w-xs overflow-hidden rounded-xl bg-black">
        <video ref={video} muted playsInline className="h-full w-full object-cover" />
        <div className="pointer-events-none absolute inset-8 rounded-xl border-2 border-accent/80" />
      </div>}
      {hint && <p className="text-center text-xs text-muted">{hint}</p>}
      {err && <p className="text-sm text-warn">{err}</p>}
      <details className="text-sm" open={!!err}>
        <summary className="cursor-pointer text-xs text-muted">Kodu elle gir</summary>
        <div className="mt-2 flex gap-2"><input className="input" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="nexora-…" aria-label="Kod" />
          <button className="btn-primary" onClick={() => manual.trim() && onResult(manual.trim())}>Tamam</button></div>
      </details>
    </div>
  );
}
