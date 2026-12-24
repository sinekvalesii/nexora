import { memo, useRef, useState } from 'react';
import { useEngine } from '../useEngine';
import type { Sticker } from '../../core/types';
import { toast, toastError } from '../toast';
import { IcPlus } from './icons';

// Yerleşik çıkartma paketi: Nexora için çizilmiş özgün "Balon" karakteri. Mesajda yalnızca adı gider, resmi cihazda çizilir.
type Face = 'smile' | 'laugh' | 'sleep' | 'love' | 'sad' | 'wink' | 'shock' | 'calm';
const PACK: Record<string, { t: string; c: string; f: Face; x?: string }> = {
  selam: { t: 'Selam!', c: '#22C55E', f: 'smile', x: 'wave' }, gunaydin: { t: 'Günaydın', c: '#F59E0B', f: 'smile', x: 'sun' },
  iyigeceler: { t: 'İyi geceler', c: '#6366F1', f: 'sleep', x: 'moon' }, haha: { t: 'Hahaha', c: '#EAB308', f: 'laugh' },
  tamam: { t: 'Tamamdır', c: '#14B8A6', f: 'wink', x: 'check' }, tesekkur: { t: 'Teşekkürler', c: '#EC4899', f: 'love', x: 'heart' },
  kolaygelsin: { t: 'Kolay gelsin', c: '#0EA5E9', f: 'smile', x: 'bolt' }, cay: { t: 'Çay?', c: '#DC2626', f: 'calm', x: 'tea' },
  yoldayim: { t: 'Yoldayım', c: '#8B5CF6', f: 'wink', x: 'pin' }, ozur: { t: 'Özür dilerim', c: '#64748B', f: 'sad' },
  yokartik: { t: 'Yok artık!', c: '#F97316', f: 'shock', x: 'bang' }, tebrikler: { t: 'Tebrikler', c: '#D946EF', f: 'laugh', x: 'star' },
};
const K = '#0B1120';
const S = { fill: 'none', stroke: K, strokeWidth: 5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
function FaceSvg({ f }: { f: Face }) {
  const eyes = f === 'laugh' ? <path {...S} d="M66 70l10 7-10 7M114 70l-10 7 10 7" /> : f === 'sleep' ? <path {...S} d="M62 78q7 6 14 0M104 78q7 6 14 0" /> : f === 'love'
    ? <path fill={K} d="M69 86l-9-9a5.500 5.500 0 0 1 9-6 5.500 5.500 0 0 1 9 6zM111 86l-9-9a5.500 5.500 0 0 1 9-6 5.500 5.500 0 0 1 9 6z" />
    : <><circle cx="69" cy="77" r={f === 'shock' ? 8 : 6} fill={K} />{f === 'wink' ? <path {...S} d="M104 78q7-6 14 0" /> : <circle cx="111" cy="77" r={f === 'shock' ? 8 : 6} fill={K} />}</>;
  const mouth = f === 'sad' ? <path {...S} d="M78 106q12-10 24 0" /> : f === 'shock' ? <ellipse cx="90" cy="104" rx="7" ry="9" fill={K} /> : f === 'sleep' ? <path {...S} d="M84 101h12" />
    : f === 'laugh' ? <path fill={K} d="M72 95h36q-3 20-18 20T72 95z" /> : <path {...S} d={f === 'calm' ? 'M81 101q9 5 18 0' : 'M76 97q14 14 28 0'} />;
  return <>{eyes}{mouth}{f !== 'shock' && f !== 'sad' && <><circle cx="55" cy="94" r="6" fill="#fff" opacity=".28" /><circle cx="125" cy="94" r="6" fill="#fff" opacity=".28" /></>}</>;
}
function Extra({ x }: { x?: string }) {
  const w = { stroke: '#fff', strokeWidth: 4, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  switch (x) {
    case 'wave': return <path {...w} fill="none" strokeWidth={6} d="M150 60q12 10 4 26M160 50q18 16 8 42" />;
    case 'sun': return <g {...w} stroke="#FDE68A" strokeWidth={6}><circle cx="152" cy="36" r="12" fill="#FDE68A" /><path d="M152 12v-3M176 36h3M169 19l2-2M169 53l2 2M135 19l-2-2" /></g>;
    case 'moon': return <path {...w} fill="#FDE68A" stroke="none" d="M160 18a22 22 0 1 0 14 34 18 18 0 0 1-14-34z" />;
    case 'check': return <g {...w}><circle cx="154" cy="42" r="17" fill="#0B1120" /><path fill="none" d="M146 42l6 6 11-12" /></g>;
    case 'heart': return <path {...w} fill="#FB7185" d="M154 58l-18-18a11 11 0 0 1 18-12 11 11 0 0 1 18 12z" />;
    case 'bolt': return <path {...w} fill="#FACC15" d="M158 14l-18 26h13l-5 22 20-28h-13z" />;
    case 'tea': return <g {...w}><path fill="#B45309" d="M140 36h28l-5 16q4 14-3 22h-12q-7-8-3-22z" /><path fill="none" d="M148 27q-3-6 1-11M160 27q-3-6 1-11" /></g>;
    case 'pin': return <g {...w}><path fill="#F43F5E" d="M154 66q-20-22-20-34a20 20 0 0 1 40 0q0 12-20 34z" /><circle cx="154" cy="32" r="6" fill="#fff" /></g>;
    case 'bang': return <g {...w} stroke="#FDE68A" strokeWidth={8}><path d="M146 20l3 26M150 60v1M166 24l-2 22M162 60v1" /></g>;
    case 'star': return <path {...w} fill="#FACC15" d="M154 14l7 15 16 2-12 11 3 16-14-8-14 8 3-16-12-11 16-2z" />;
    default: return null;
  }
}
export const stickerName = (s: Sticker) => (s.id ? PACK[s.id.slice(3)]?.t ?? 'Çıkartma' : 'Çıkartma');
export const StickerView = memo(function StickerView({ s, size }: { s: Sticker; size: number }) {
  if (s.data) return <img src={s.data} alt="Çıkartma" width={size} height={size} draggable={false} className="object-contain" />;
  const p = PACK[s.id?.slice(3) ?? '']; if (!p) return <span className="text-[13px] text-muted">Bu çıkartma için uygulamayı güncelleyin</span>;
  return (
    <svg width={size} height={size} viewBox="0 0 190 190" role="img" aria-label={`Çıkartma: ${p.t}`}>
      <path d="M50 34h80a24 24 0 0 1 24 24v52a24 24 0 0 1-24 24H86l-22 20c-3 2-7 0-7-4v-16h-7a24 24 0 0 1-24-24V58a24 24 0 0 1 24-24z" fill={p.c} stroke="#fff" strokeWidth="6" strokeLinejoin="round" />
      <FaceSvg f={p.f} /><Extra x={p.x} />
      <text x="95" y="180" textAnchor="middle" fontSize="24" fontWeight="800" fontFamily="Inter, system-ui, sans-serif" fill="#fff" stroke={K} strokeWidth="6" paintOrder="stroke" strokeLinejoin="round">{p.t}</text>
    </svg>
  );
});

/** Fotoğraftan çıkartma: 320 px, köşeleri yuvarlatılmış, en fazla ~65 KB; konum/EXIF bilgisi taşımaz */
export async function makeSticker(f: File): Promise<string> {
  const bmp = await createImageBitmap(f), n = 320, sc = Math.min(1, n / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * sc)), h = Math.max(1, Math.round(bmp.height * sc));
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d')!;
  x.beginPath(); x.roundRect(0, 0, w, h, 28); x.clip(); x.drawImage(bmp, 0, 0, w, h); bmp.close();
  for (const q of [0.85, 0.7, 0.5, 0.3]) { const u = c.toDataURL('image/webp', q); if (u.startsWith('data:image/webp') && u.length <= 88_000) return u; }
  const u = c.toDataURL('image/png'); if (u.length <= 88_000) return u; // eski Safari WebP yazamaz
  c.width = Math.round(w / 2); c.height = Math.round(h / 2); throw new Error('Bu fotoğraf çıkartma için çok ayrıntılı. Daha sade bir görsel seçin.');
}

export function StickerPicker({ onPick }: { onPick: (s: Sticker) => void }) {
  const e = useEngine(); const own = e.settings.stickers;
  const file = useRef<HTMLInputElement>(null); const [edit, setEdit] = useState(false);
  const save = (l: string[]) => { void e.setStickers(l).catch(toastError); };
  const add = async (f?: File) => { if (!f) return; try { save([await makeSticker(f), ...own]); toast('Çıkartma eklendi'); } catch (x) { toastError(x); } finally { if (file.current) file.current.value = ''; } };
  const cell = 'focus-ring relative flex aspect-square items-center justify-center rounded-xl p-1 hover:bg-white/6 active:scale-95';
  return (
    <div className="px-2 pb-3">
      <div className="flex items-center justify-between px-2 pb-1 pt-2.5 text-[12px] font-medium text-faint"><span>Çıkartmalarım</span>{own.length > 0 && <button className="text-accent" onClick={() => setEdit(!edit)}>{edit ? 'Bitti' : 'Düzenle'}</button>}</div>
      <div className="grid grid-cols-4 gap-1 sm:grid-cols-6">
        <button className={`${cell} border border-dashed border-ink/25 text-muted`} aria-label="Fotoğraftan çıkartma ekle" onClick={() => file.current?.click()}><IcPlus size={24} /></button>
        {own.map((d) => <button key={d.slice(-40)} className={cell} aria-label={edit ? 'Çıkartmayı sil' : 'Çıkartmayı gönder'} onClick={() => (edit ? save(own.filter((x) => x !== d)) : onPick({ data: d }))}><img src={d} alt="" className="max-h-full max-w-full object-contain" />{edit && <span className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-danger text-[13px] font-bold text-white">×</span>}</button>)}
      </div>
      <p className="px-2 pb-1 pt-3 text-[12px] font-medium text-faint">Balon</p>
      <div className="grid grid-cols-4 gap-1 sm:grid-cols-6">{Object.keys(PACK).map((k) => <button key={k} className={cell} onClick={() => onPick({ id: `nx:${k}` })} aria-label={`${PACK[k].t} çıkartması`}><StickerView s={{ id: `nx:${k}` }} size={78} /></button>)}</div>
      <input ref={file} type="file" accept="image/*" hidden data-sticker onChange={(x) => void add(x.target.files?.[0])} />
    </div>
  );
}
