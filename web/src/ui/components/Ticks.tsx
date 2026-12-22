import type { Message } from '../../core/types';
import { IcCheck, IcCheck2, IcClock } from './icons';

export function Ticks({ status, size = 16 }: { status?: Message['status']; size?: number }) {
  if (status === 'sending') return <IcClock size={size - 3} aria-label="gönderiliyor" />;
  if (status === 'failed') return <span className="text-danger" aria-label="gönderilemedi">!</span>;
  if (status === 'read') return <IcCheck2 size={size} className="text-read" aria-label="okundu" />;
  if (status === 'delivered') return <IcCheck2 size={size} aria-label="iletildi" />;
  return <IcCheck size={size - 2} aria-label="gönderildi" />;
}

