// Birebir sesli/görüntülü arama (WebRTC).
// Güvenlik: Medya DTLS-SRTP ile uçtan uca şifrelenir. DTLS sertifika parmak izlerini taşıyan SDP teklif/yanıtları
// sunucuya yalnızca Signal Protocol ile şifreli zarflar olarak gider; böylece sunucu araya giremez (MITM).
// Aday toplama tamamlanınca tek teklif/yanıt gönderilir (trickle yok) — sinyal sayısı ve meta veri azalır.
import type { Engine } from './engine';
import type { Content } from './types';
import { randomId } from '../lib/b64';

export type CallPhase = 'outgoing' | 'incoming' | 'connecting' | 'active' | 'ended';
export interface CallState {
  id: string; peer: string; video: boolean; outgoing: boolean; phase: CallPhase;
  startedAt?: number; weak?: boolean; muted: boolean; camOff: boolean; endNote?: string;
  local?: MediaStream; remote?: MediaStream; remoteVideo: boolean; facing: 'user' | 'environment';
}
type Sig = Extract<Content, { kind: 'call-offer' | 'call-answer' | 'call-end' }>;

const RING_TIMEOUT_MS = 60_000;
const OFFER_MAX_AGE_MS = 55_000;

/** Aramalar için ortak yardımcılar (birebir ve grup) */
export async function getMedia(video: boolean, facing: 'user' | 'environment' = 'user', small = false) {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: video ? { facingMode: facing, width: { ideal: small ? 640 : 1280 }, height: { ideal: small ? 360 : 720 }, frameRate: { ideal: small ? 24 : 30 } } : false,
    });
  } catch (err: any) {
    throw new Error(err?.name === 'NotAllowedError' ? 'Mikrofon/kamera izni verilmedi' : 'Mikrofon veya kamera bulunamadı');
  }
}
/** ICE adaylarının toplanmasını bekle (en fazla 2,5 sn), sonra tam SDP'yi döndür */
export async function gathered(pc: RTCPeerConnection): Promise<string> {
  if (pc.iceGatheringState !== 'complete') {
    await new Promise<void>((res) => {
      const t = setTimeout(res, 2500);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
  }
  return pc.localDescription!.sdp;
}
let iceCache: { list: RTCIceServer[]; until: number } | null = null;
export async function iceServers(e: Engine): Promise<RTCIceServer[]> {
  if (iceCache && iceCache.until > Date.now()) return iceCache.list;
  const list = await e.api.get<{ iceServers: RTCIceServer[] }>('/v1/calls/ice').then((x) => x.iceServers).catch(() => null);
  if (!list) return [{ urls: 'stun:stun.cloudflare.com:3478' }];
  iceCache = { list, until: Date.now() + 3600_000 };
  return list;
}
/** Arama sürerken ekran kapanmasın */
export class ScreenLock {
  private l: any = null; private on = false;
  private vis = () => { if (this.on && document.visibilityState === 'visible') void this.take(); };
  private async take() { try { this.l = await (navigator as any).wakeLock?.request('screen'); if (!this.on) void this.l?.release(); } catch { /* desteklenmiyor */ } }
  start() { if (this.on) return; this.on = true; document.addEventListener('visibilitychange', this.vis); void this.take(); }
  stop() { this.on = false; document.removeEventListener('visibilitychange', this.vis); void this.l?.release?.().catch(() => {}); this.l = null; }
}

export class CallManager {
  call: CallState | null = null;
  version = 0;
  private pc: RTCPeerConnection | null = null;
  private offer: { sdp: string; from: string; device: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  private tone: Tone | null = null;
  onIncoming?: (c: CallState) => void;
  /** Grup aramasındaysam birebir arama meşgul sayılır */
  busy: () => boolean = () => false;

  constructor(private e: Engine) {
    e.onCall = (from, dev, c, ts) => void this.onSignal(from, dev, c, ts);
  }
  subscribe = (l: () => void) => { this.listeners.add(l); return () => this.listeners.delete(l); };
  getVersion = () => this.version;
  private emit() { this.version++; this.listeners.forEach((l) => l()); }
  private set(p: Partial<CallState>) { if (this.call) { this.call = { ...this.call, ...p }; this.emit(); } }

  private media = getMedia;
  private gathered = gathered;
  private lock = new ScreenLock();
  private restarts = 0;

  private async makePc(local: MediaStream) {
    const pc = new RTCPeerConnection({ iceServers: await iceServers(this.e), bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
    local.getTracks().forEach((t) => pc.addTrack(t, local));
    const remote = new MediaStream();
    pc.ontrack = (ev) => { ev.streams[0]?.getTracks().forEach((t) => remote.addTrack(t)); if (!ev.streams[0]) remote.addTrack(ev.track); this.set({ remote, remoteVideo: remote.getVideoTracks().length > 0 }); };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected' && this.call && this.call.phase !== 'active') { this.stopTone(); this.clearTimer(); this.set({ phase: 'active', startedAt: Date.now() }); this.lock.start(); }
      if (s === 'connected') { this.restarts = 0; if (this.call?.weak) this.set({ weak: false }); }
      // Wi-Fi ↔ mobil veri geçişinde arama düşmesin: arayan taraf bağlantıyı yeniden kurar
      if (this.call?.phase === 'active' && (s === 'failed' || s === 'disconnected')) {
        this.set({ weak: true });
        setTimeout(() => { if (this.pc === pc && pc.connectionState !== 'connected') void this.recover(pc); }, s === 'failed' ? 0 : 2500);
      } else if (s === 'failed') void this.finish('failed', true, 'Bağlantı kurulamadı');
    };
    this.pc = pc;
    return pc;
  }

  private async recover(pc: RTCPeerConnection) {
    if (this.call?.outgoing && this.restarts < 3) { this.restarts++; await this.renegotiate(true).catch(() => {}); }
    setTimeout(() => { if (this.pc === pc && pc.connectionState !== 'connected') { if (this.call?.outgoing && this.restarts < 3) void this.recover(pc); else void this.finish('end', true, 'Bağlantı koptu'); } }, this.call?.outgoing ? 8000 : 26_000);
  }

  async start(peer: string, video: boolean) {
    if (this.call || this.busy()) throw new Error('Zaten bir aramadasınız');
    const id = randomId();
    this.call = { id, peer, video, outgoing: true, phase: 'outgoing', muted: false, camOff: false, remoteVideo: false, facing: 'user' };
    this.emit();
    try {
      const local = await this.media(video);
      if (this.call?.id !== id) { local.getTracks().forEach((t) => t.stop()); return; }
      this.set({ local });
      const pc = await this.makePc(local);
      await pc.setLocalDescription(await pc.createOffer());
      const sdp = await this.gathered(pc);
      await this.e.sendSignal(peer, { kind: 'call-offer', callId: id, ts: Date.now(), video, sdp }, 'call');
      this.tone = new Tone('ringback');
      this.timer = setTimeout(() => void this.hangup('timeout'), RING_TIMEOUT_MS);
    } catch (err: any) {
      await this.finish('failed', false, err?.message ?? 'Arama başlatılamadı');
      throw err;
    }
  }

  async accept(video = this.call?.video ?? false) {
    const c = this.call;
    if (!c || c.phase !== 'incoming' || !this.offer) return;
    this.stopTone(); this.clearTimer();
    this.set({ phase: 'connecting', video });
    try {
      const local = await this.media(video);
      this.set({ local });
      const pc = await this.makePc(local);
      await pc.setRemoteDescription({ type: 'offer', sdp: this.offer.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      const sdp = await this.gathered(pc);
      await this.e.sendSignal(c.peer, { kind: 'call-answer', callId: c.id, sdp });
      void this.e.sendSignalToSelf({ kind: 'call-end', callId: c.id, reason: 'elsewhere' }); // diğer cihazlarımda çalmayı durdur
    } catch (err: any) {
      void this.e.sendSignal(c.peer, { kind: 'call-end', callId: c.id, reason: 'failed' }).catch(() => {});
      await this.finish('failed', false, err?.message ?? 'Arama yanıtlanamadı');
    }
  }

  async hangup(reason: 'end' | 'timeout' = 'end') {
    const c = this.call; if (!c) return;
    const r = c.phase === 'incoming' ? 'reject' : c.phase === 'outgoing' && reason === 'end' ? 'cancel' : reason;
    void this.e.sendSignal(c.peer, { kind: 'call-end', callId: c.id, reason: r }).catch(() => {});
    if (c.phase === 'incoming') void this.e.sendSignalToSelf({ kind: 'call-end', callId: c.id, reason: 'elsewhere' });
    await this.finish(r, true);
  }

  toggleMute() { const c = this.call; if (!c?.local) return; const m = !c.muted; c.local.getAudioTracks().forEach((t) => (t.enabled = !m)); this.set({ muted: m }); }
  async toggleCamera() {
    const c = this.call; if (!c?.local || !this.pc) return;
    if (!c.local.getVideoTracks().length) {
      // Sesli aramayı görüntülüye yükselt: yeni video izi ekle ve yeniden anlaş (yalnızca bağlantı kurulduysa)
      if (c.phase !== 'active') return;
      const v = (await this.media(true, c.facing)).getVideoTracks()[0];
      c.local.addTrack(v); this.pc.addTrack(v, c.local);
      await this.renegotiate();
      this.set({ video: true, camOff: false, local: c.local });
      return;
    }
    const off = !c.camOff; c.local.getVideoTracks().forEach((t) => (t.enabled = !off)); this.set({ camOff: off });
  }
  async flipCamera() {
    const c = this.call; if (!c?.local || !this.pc) return;
    const facing = c.facing === 'user' ? 'environment' : 'user';
    const nt = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } })).getVideoTracks()[0];
    const sender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
    await sender?.replaceTrack(nt);
    c.local.getVideoTracks().forEach((t) => { t.stop(); c.local!.removeTrack(t); });
    c.local.addTrack(nt);
    this.set({ facing, local: c.local });
  }
  private async renegotiate(iceRestart = false) {
    const c = this.call; if (!c || !this.pc) return;
    await this.pc.setLocalDescription(await this.pc.createOffer({ iceRestart }));
    const sdp = await this.gathered(this.pc);
    await this.e.sendSignal(c.peer, { kind: 'call-offer', callId: c.id, ts: Date.now(), video: true, sdp });
  }

  private async onSignal(from: string, device: number, s: Sig, serverTs: number) {
    const self = from === this.e.account.userId;
    if (s.kind === 'call-offer') {
      if (self) return;
      // Süren aramada aynı kimlikli teklif: yeniden anlaşma (ör. görüntüye geçiş)
      if (this.call && this.call.id === s.callId && this.pc && this.call.peer === from) {
        await this.pc.setRemoteDescription({ type: 'offer', sdp: s.sdp });
        await this.pc.setLocalDescription(await this.pc.createAnswer());
        await this.e.sendSignal(from, { kind: 'call-answer', callId: s.callId, sdp: await this.gathered(this.pc) });
        return;
      }
      // Yabancılardan (kabul edilmemiş mesaj isteği dahil) arama çalmaz
      if (!this.e.isKnown(from)) return;
      if (Date.now() - serverTs > OFFER_MAX_AGE_MS) { void this.e.logCall(from, { video: s.video, outgoing: false, missed: true }); return; }
      if (this.e.blocked.has(from)) return;
      if (this.call || this.busy()) { void this.e.sendSignal(from, { kind: 'call-end', callId: s.callId, reason: 'busy' }).catch(() => {}); void this.e.logCall(from, { video: s.video, outgoing: false, missed: true }); return; }
      this.offer = { sdp: s.sdp, from, device };
      this.call = { id: s.callId, peer: from, video: s.video, outgoing: false, phase: 'incoming', muted: false, camOff: false, remoteVideo: false, facing: 'user' };
      this.tone = new Tone('ring');
      this.timer = setTimeout(() => void this.finish('timeout', false), RING_TIMEOUT_MS);
      this.emit();
      this.onIncoming?.(this.call);
      return;
    }
    const c = this.call;
    if (!c || c.id !== s.callId) return;
    if (s.kind === 'call-answer') {
      if (from !== c.peer || !this.pc) return;
      if (c.phase === 'outgoing') this.set({ phase: 'connecting' });
      this.stopTone(); this.clearTimer();
      await this.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp });
      return;
    }
    if (s.kind === 'call-end') {
      if (!(from === c.peer || (self && s.reason === 'elsewhere'))) return;
      const note = s.reason === 'busy' ? 'Meşgul' : s.reason === 'reject' ? 'Reddedildi' : s.reason === 'failed' ? 'Bağlantı kurulamadı' : undefined;
      await this.finish(s.reason, false, note);
    }
  }

  private async finish(reason: string, _local: boolean, note?: string) {
    const c = this.call; if (!c) return;
    this.stopTone(); this.clearTimer(); this.lock.stop(); this.restarts = 0;
    c.local?.getTracks().forEach((t) => t.stop());
    this.pc?.close(); this.pc = null; this.offer = null;
    const seconds = c.startedAt ? Math.round((Date.now() - c.startedAt) / 1000) : 0;
    if (reason !== 'elsewhere') {
      const missed = !c.startedAt && (reason === 'timeout' || reason === 'cancel' || (c.outgoing && (reason === 'reject' || reason === 'busy')));
      void this.e.logCall(c.peer, { video: c.video, outgoing: c.outgoing, missed: missed && !note, seconds, note: !c.startedAt ? note : undefined });
    }
    this.call = { ...c, phase: 'ended', endNote: note ?? (seconds ? undefined : reason === 'timeout' ? 'Yanıt yok' : undefined), local: undefined, remote: undefined };
    this.emit();
    setTimeout(() => { if (this.call?.id === c.id && this.call.phase === 'ended') { this.call = null; this.emit(); } }, note ? 1800 : 900);
  }
  private stopTone() { this.tone?.stop(); this.tone = null; }
  private clearTimer() { if (this.timer) clearTimeout(this.timer); this.timer = null; }
}

/** Zil ve geri arama sesi: dosya indirmeden WebAudio ile üretilir */
export class Tone {
  private ctx: AudioContext | null = null;
  private t: ReturnType<typeof setInterval> | null = null;
  constructor(kind: 'ring' | 'ringback') {
    try {
      this.ctx = new AudioContext();
      const beep = () => {
        const ctx = this.ctx!; const now = ctx.currentTime;
        const freqs = kind === 'ring' ? [660, 880] : [425];
        freqs.forEach((f, i) => {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.frequency.value = f; o.type = 'sine';
          const st = now + i * 0.18, dur = kind === 'ring' ? 0.16 : 1;
          g.gain.setValueAtTime(0.0001, st); g.gain.exponentialRampToValueAtTime(kind === 'ring' ? 0.12 : 0.05, st + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, st + dur);
          o.connect(g).connect(ctx.destination); o.start(st); o.stop(st + dur + 0.05);
        });
        if (kind === 'ring') navigator.vibrate?.([300, 200, 300]);
      };
      beep(); this.t = setInterval(beep, kind === 'ring' ? 2000 : 3000);
    } catch { /* ses yok */ }
  }
  stop() { if (this.t) clearInterval(this.t); void this.ctx?.close().catch(() => {}); this.ctx = null; }
}

const managers = new WeakMap<Engine, CallManager>();
export const callsFor = (e: Engine) => { let m = managers.get(e); if (!m) { m = new CallManager(e); managers.set(e, m); } return m; };
