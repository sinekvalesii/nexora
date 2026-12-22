import { useEffect, useState } from 'react';
import { useEngine } from '../useEngine';
import type { ConvId, Message } from '../../core/types';
import { Avatar } from './Avatar';
import { IcBack, IcStar } from './icons';
import { listTime } from '../format';

/** Yıldızlı mesajlar: tüm sohbetlerden, en yeniden eskiye */
export function StarredList({ onBack, onOpen, convId }: { onBack: () => void; onOpen: (id: ConvId, msg?: string) => void; convId?: ConvId }) {
  const e = useEngine();
  const [list, setList] = useState<Message[] | null>(null);
  useEffect(() => { void e.starredMessages().then((l) => setList(convId ? l.filter((m) => m.convId === convId) : l)); }, [e, e.version, convId]);
  return (
    <>
      <header className="flex h-[60px] shrink-0 items-center gap-3 px-2.5">
        <button className="icon-btn" onClick={onBack} aria-label="Geri"><IcBack /></button>
        <h1 className="text-[19px] font-medium">Yıldızlı mesajlar</h1>
      </header>
      <div className="flex-1 overflow-y-auto">
        {list && list.length === 0 && (
          <div className="flex flex-col items-center px-10 py-16 text-center text-[14px] leading-relaxed text-muted">
            <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-card text-accent"><IcStar size={28} /></span>
            Bir mesaja uzun basın (masaüstünde sağ tıklayın) ve <b className="font-medium text-ink">Yıldızla</b>'yı seçin. Yıldızlı mesajlar burada görünür.
          </div>
        )}
        {list?.map((m) => {
          const c = e.convs.get(m.convId); if (!c) return null;
          const author = m.author === e.account.userId ? 'Siz' : e.nameOf(m.author);
          const where = c.type === 'group' ? c.name : m.author === e.account.userId ? e.nameOf(c.peer!) : 'Siz';
          const ct = e.contacts.get(m.author);
          return (
            <button key={m.id} className="row-btn items-start gap-3 py-3" onClick={() => onOpen(m.convId, m.id)}>
              <Avatar name={author} userId={m.author} hasAvatar={ct?.hasAvatar} size={36} version={ct?.avatarV} />
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-2 text-[13px]"><span className="truncate"><span className="text-ink">{author}</span> <span className="text-faint">▸ {where}</span></span><span className="shrink-0 text-faint tabular">{listTime(m.ts)}</span></div>
                <div className="mt-1 inline-block max-w-full rounded-lg bg-card px-2.5 py-1.5 text-[14.5px]"><span className="line-clamp-3 whitespace-pre-wrap break-words">{e.previewOf(m)}</span></div>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}
