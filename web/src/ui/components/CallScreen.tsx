import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useEngine } from '../useEngine';
import { callsFor } from '../../core/calls';
import { Avatar } from './Avatar';
import { duration } from '../format';
import { IcLock, IcMic } from './icons';
import { toastError } from '../toast';

export function useCalls() {
  const e = useEngine();
  const m = callsFor(e);
  useSyncExternalStore(m.subscribe, m.getVersion);
  return m;
}

export const Btn = ({ onClick, label, on, danger, accept, children }: { onClick: () => void; label: string; on?: boolean; danger?: boolean; accept?: boolean; children: React.ReactNode }) => (
  <div className="flex flex-col items-center gap-1.5">
    <button onClick={onClick} aria-label={label} aria-pressed={on}
      className={`focus-ring flex h-14 w-14 items-center justify-center rounded-full transition-colors active:scale-95 ${danger ? 'bg-[#E5484D] text-white hover:bg-[#d13c41]' : accept ? 'bg-accent text-night' : on ? 'bg-ink text-night' : 'bg-white/15 text-white hover:bg-white/25'}`}>{children}</button>
    <span className="text-[11.5px] text-white/75">{label}</span>
  </div>
);
export const PhoneIcon = ({ rotate }: { rotate?: boolean }) => <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" style={rotate ? { transform: 'rotate(135deg)' } : undefined}><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1Z" /></svg>;
export const IcPhone = ({ size = 20 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1Z" /></svg>;
export const IcVideo = ({ size = 20, off }: { size?: number; off?: boolean }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3" />{off && <path d="M3 3l18 18" />}</svg>;

export function VideoEl({ stream, muted, mirror, className }: { stream?: MediaStream; muted?: boolean; mirror?: boolean; className: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== (stream ?? null)) ref.current.srcObject = stream ?? null; }, [stream, stream?.getTracks().length]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} style={mirror ? { transform: 'scaleX(-1)' } : undefined} />;
}

export function CallScreen() {
  const e = useEngine();
  const calls = useCalls();
  const c = calls.call;
  const [, tick] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => { if (!c || c.phase !== 'active') return; const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, [c?.phase]); // eslint-disable-line
  useEffect(() => { if (audio.current && c?.remote && audio.current.srcObject !== c.remote) { audio.current.srcObject = c.remote; void audio.current.play().catch(() => {}); } }, [c?.remote, c?.remote?.getTracks().length]); // eslint-disable-line
  if (!c) return null;

  const ct = e.contacts.get(c.peer);
  const name = ct?.displayName ?? 'Kişi';
  const showRemoteVideo = c.remoteVideo && c.phase === 'active' && !!c.remote?.getVideoTracks().some((t) => t.readyState === 'live');
  const hasLocalVideo = !!c.local?.getVideoTracks().length && !c.camOff;
  const status = c.phase === 'ended' ? (c.endNote ?? 'Arama sona erdi')
    : c.phase === 'incoming' ? (c.video ? 'Gelen görüntülü arama' : 'Gelen sesli arama')
    : c.phase === 'outgoing' ? 'Çalıyor…' : c.phase === 'connecting' ? 'Bağlanıyor…'
    : c.weak ? 'Yeniden bağlanıyor…' : duration((Date.now() - (c.startedAt ?? Date.now())) / 1000);
  const run = (fn: () => Promise<unknown> | void) => () => { Promise.resolve(fn()).catch(toastError); };

  return (
    <div className="anim-fade fixed inset-0 z-[70] flex flex-col overflow-hidden bg-[#0A0F1A] text-white" role="dialog" aria-label={`${name} ile arama`}>
      <audio ref={audio} autoPlay />
      {showRemoteVideo
        ? <VideoEl stream={c.remote} className="absolute inset-0 h-full w-full bg-black object-cover" />
        : <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,#173326_0%,#0A0F1A_65%)]" />}
      {hasLocalVideo && c.phase !== 'ended' && (
        <VideoEl stream={c.local} muted mirror={c.facing === 'user'} className={showRemoteVideo
          ? 'absolute bottom-[calc(env(safe-area-inset-bottom)+132px)] right-3 z-10 h-40 w-[6.5rem] rounded-xl bg-black object-cover shadow-xl md:bottom-auto md:top-6 md:h-52 md:w-36'
          : 'absolute inset-0 h-full w-full object-cover opacity-90'} />
      )}

      <div className={`safe-top relative z-10 flex flex-col items-center px-6 pt-10 text-center ${showRemoteVideo ? 'bg-gradient-to-b from-black/55 to-transparent pb-10' : ''}`}>
        <p className="flex items-center gap-1.5 text-[12.5px] text-white/65"><IcLock size={12} /> Uçtan uca şifreli</p>
        {!showRemoteVideo && !hasLocalVideo && <div className="mt-10"><Avatar name={name} userId={c.peer} hasAvatar={ct?.hasAvatar} size={112} version={ct?.avatarV} /></div>}
        <h2 className="mt-5 text-[26px] font-medium">{name}</h2>
        <p className={`mt-1 text-[15px] tabular ${c.phase === 'active' ? 'text-white/85' : 'text-white/70'}`}>{status}</p>
      </div>

      <div className="safe-bottom relative z-10 mt-auto bg-gradient-to-t from-black/60 to-transparent px-6 pb-8 pt-12">
        {c.phase === 'incoming' ? (
          <div className="mx-auto flex max-w-xs items-end justify-between">
            <Btn label="Reddet" danger onClick={run(() => calls.hangup())}><PhoneIcon rotate /></Btn>
            {c.video && <Btn label="Sesli yanıtla" onClick={run(() => calls.accept(false))}><PhoneIcon /></Btn>}
            <Btn label="Yanıtla" accept onClick={run(() => calls.accept(c.video))}>{c.video ? <IcVideo size={24} /> : <PhoneIcon />}</Btn>
          </div>
        ) : c.phase === 'ended' ? null : (
          <div className="mx-auto flex max-w-sm items-end justify-between gap-2">
            <Btn label={c.muted ? 'Sesi aç' : 'Sessiz'} on={c.muted} onClick={() => calls.toggleMute()}>
              <span className="relative"><IcMic size={22} />{c.muted && <span className="absolute left-1/2 top-1/2 h-[2px] w-7 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-current" />}</span>
            </Btn>
            <Btn label={c.local?.getVideoTracks().length ? (c.camOff ? 'Kamerayı aç' : 'Kamerayı kapat') : 'Görüntü'} on={!!c.local?.getVideoTracks().length && c.camOff} onClick={run(() => calls.toggleCamera())}><IcVideo size={22} off={!!c.local?.getVideoTracks().length && c.camOff} /></Btn>
            {!!c.local?.getVideoTracks().length && <Btn label="Çevir" onClick={run(() => calls.flipCamera())}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4Z" /><path d="M9 13a3 3 0 0 1 5.2-2M15 13a3 3 0 0 1-5.2 2M14 9.5l.4 1.6-1.6.4M10 16.5l-.4-1.6 1.6-.4" /></svg></Btn>}
            <Btn label="Kapat" danger onClick={run(() => calls.hangup())}><PhoneIcon rotate /></Btn>
          </div>
        )}
      </div>
    </div>
  );
}
