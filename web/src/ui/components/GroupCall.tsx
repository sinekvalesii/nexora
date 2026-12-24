import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useEngine } from '../useEngine';
import { GROUP_CALL_MAX, groupCallsFor, type Peer } from '../../core/groupcall';
import type { ConvId } from '../../core/types';
import { Avatar } from './Avatar';
import { Btn, IcVideo, PhoneIcon, useCalls, VideoEl } from './CallScreen';
import { IcLock, IcMic } from './icons';
import { duration } from '../format';
import { toast, toastError } from '../toast';

export function useGroupCalls() {
  const m = groupCallsFor(useEngine());
  useSyncExternalStore(m.subscribe, m.getVersion);
  return m;
}
const liveVideo = (s?: MediaStream) => !!s?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted && t.enabled);

function PeerAudio({ stream }: { stream: MediaStream }) {
  const r = useRef<HTMLAudioElement>(null); const n = stream.getAudioTracks().length;
  useEffect(() => { if (r.current && n) { r.current.srcObject = stream; void r.current.play().catch(() => {}); } }, [stream, n]);
  return <audio ref={r} autoPlay data-peer-audio />;
}
function Tile({ name, userId, stream, mirror, self, note }: { name: string; userId: string; stream?: MediaStream; mirror?: boolean; self?: boolean; note?: string }) {
  const e = useEngine(); const ct = e.contacts.get(userId); const v = liveVideo(stream);
  return (
    <div className="relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden rounded-2xl bg-white/6" data-tile={self ? 'self' : userId}>
      {v ? <VideoEl stream={stream} muted mirror={mirror} className="absolute inset-0 h-full w-full object-cover" /> : <Avatar name={name} userId={userId} hasAvatar={ct?.hasAvatar} size={72} version={ct?.avatarV} />}
      <span className="absolute bottom-2 left-2 max-w-[85%] truncate rounded-md bg-black/50 px-2 py-0.5 text-[12.5px]">{name}{note && ` · ${note}`}</span>
    </div>
  );
}
export function GroupCallScreen() {
  const e = useEngine(); const g = useGroupCalls(); const c = g.call; const [, tick] = useState(0);
  useEffect(() => { if (!c) return; const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, [!c]); // eslint-disable-line
  useEffect(() => { if (!c && g.endNote) { toast(g.endNote); g.endNote = ''; } }, [c, g]);
  if (!c) return null;
  const conv = e.convs.get(c.convId); const title = conv ? e.titleOf(conv) : 'Grup';
  const run = (fn: () => unknown) => () => { Promise.resolve().then(fn).catch(toastError); };
  if (c.phase === 'incoming') return (
    <div className="anim-fade fixed inset-0 z-[70] flex flex-col bg-[radial-gradient(ellipse_at_top,#173326_0%,#0A0F1A_65%)] text-white" role="dialog" aria-label={`${title} grup araması`}>
      <div className="safe-top flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center"><Avatar name={title} group size={112} /><h2 className="text-[26px] font-medium">{title}</h2><p className="text-[15px] text-white/75">{e.nameOf(c.by)} grup araması başlattı</p></div>
      <div className="safe-bottom"><div className="mx-auto flex max-w-xs items-end justify-between px-6 pb-10">
        <Btn label="Reddet" danger onClick={() => g.decline()}><PhoneIcon rotate /></Btn>
        {c.video && <Btn label="Sesli katıl" onClick={run(() => g.join(c.convId, false))}><PhoneIcon /></Btn>}
        <Btn label="Katıl" accept onClick={run(() => g.join(c.convId, c.video))}>{c.video ? <IcVideo size={24} /> : <PhoneIcon />}</Btn>
      </div></div>
    </div>
  );
  const n = c.peers.length + 1, cols = n <= 2 ? 'grid-cols-1 sm:grid-cols-2' : n <= 4 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3', hasVid = !!c.local?.getVideoTracks().length;
  return (
    <div className="anim-fade fixed inset-0 z-[70] flex flex-col bg-[#0A0F1A] text-white" role="dialog" aria-label={`${title} grup araması`}>
      <header className="safe-top text-center"><div className="px-4 pb-2 pt-3"><h2 className="truncate text-[18px] font-medium">{title}</h2>
        <p className="mt-0.5 flex items-center justify-center gap-1.5 text-[13px] text-white/65 tabular"><IcLock size={12} /> {c.peers.length ? `${n}/${GROUP_CALL_MAX} kişi · ${duration((Date.now() - c.startedAt) / 1000)}` : c.phase === 'joining' || c.by !== e.account.userId ? 'Bağlanıyor…' : 'Diğerleri bekleniyor…'}</p></div></header>
      <div className={`grid min-h-0 flex-1 auto-rows-fr gap-2 p-2 ${cols}`}>
        {c.peers.map((p: Peer) => <Tile key={p.userId} name={e.nameOf(p.userId)} userId={p.userId} stream={p.stream} note={p.state === 'connecting' ? 'bağlanıyor' : undefined} />)}
        <Tile self name="Siz" userId={e.account.userId} stream={c.camOff ? undefined : c.local} mirror={c.facing === 'user'} note={c.muted ? 'sessiz' : undefined} />
      </div>
      {c.peers.map((p) => <PeerAudio key={p.userId} stream={p.stream} />)}
      <div className="safe-bottom"><div className="mx-auto flex max-w-sm items-end justify-between gap-2 px-6 pb-6 pt-3">
        <Btn label={c.muted ? 'Sesi aç' : 'Sessiz'} on={c.muted} onClick={() => g.toggleMute()}><span className="relative"><IcMic size={22} />{c.muted && <span className="absolute left-1/2 top-1/2 h-[2px] w-7 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-current" />}</span></Btn>
        {hasVid && <Btn label={c.camOff ? 'Kamerayı aç' : 'Kamerayı kapat'} on={c.camOff} onClick={() => g.toggleCamera()}><IcVideo size={22} off={c.camOff} /></Btn>}
        {hasVid && <Btn label="Çevir" onClick={run(() => g.flipCamera())}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5" /></svg></Btn>}
        <Btn label="Ayrıl" danger onClick={run(() => g.leave())}><PhoneIcon rotate /></Btn>
      </div></div>
    </div>
  );
}
/** Sohbetin üstünde süren aramaya katılma şeridi */
export function JoinBar({ convId }: { convId: ConvId }) {
  const e = useEngine(); const g = useGroupCalls(); const one = useCalls(); const a = g.live(convId);
  if (!a || g.call || one.call) return null;
  return <button className="flex items-center gap-3 bg-accent px-4 py-2.5 text-left text-[14px] font-medium text-night" onClick={() => void g.join(convId, a.video).catch(toastError)}><PhoneIcon /><span className="min-w-0 flex-1 truncate">Grup araması sürüyor · {e.nameOf(a.by)}</span><span>Katıl</span></button>;
}
