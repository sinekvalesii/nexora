// Grup araması: en fazla 6 kişi, herkes birbirine doğrudan bağlanır (mesh). Ortada sesi veya görüntüyü gören sunucu yoktur.
// Her bağlantının DTLS parmak izi Signal kanalından gittiği için her kişi çifti ayrı ayrı uçtan uca şifrelidir.
// Akış: arayan 'ring' yollar → katılan 'join' yollar → aramadakiler ona 'offer' yollar → katılan 'answer' verir.
import type { Engine } from './engine';
import type { Content, ConvId } from './types';
import { randomId } from '../lib/b64';
import { callsFor, gathered, getMedia, iceServers, ScreenLock, Tone } from './calls';

export const GROUP_CALL_MAX = 6;
const RING_MS = 60_000, STALE_MS = 55_000;
const BANNER_MS = 2 * 3600_000;
export interface Peer { userId: string; stream: MediaStream; state: 'connecting' | 'connected' }
export interface GroupCallState { id: string; convId: ConvId; video: boolean; phase: 'incoming' | 'joining' | 'active'; by: string; startedAt: number; muted: boolean; camOff: boolean; facing: 'user' | 'environment'; local?: MediaStream; peers: Peer[] }
type G = Extract<Content, { kind: 'gcall' }>;

export class GroupCallManager {
  call: GroupCallState | null = null;
  version = 0;
  onIncoming?: (c: GroupCallState) => void;
  private pcs = new Map<string, RTCPeerConnection>();
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private tone: Tone | null = null;
  private lock = new ScreenLock();
  private q: Promise<void> = Promise.resolve();

  constructor(private e: Engine) {
    // Sinyaller sırayla işlenir: teklif/yanıt birbirine karışmaz
    e.onGroupCall = (from, c, ts) => { this.q = this.q.then(() => this.onSignal(from, c, ts)).catch((x) => console.warn('[nexora] grup araması', x?.message)); };
    callsFor(e).busy = () => !!this.call;
  }
  subscribe = (l: () => void) => { this.listeners.add(l); return () => this.listeners.delete(l); };
  getVersion = () => this.version;
  private emit() { this.version++; this.listeners.forEach((l) => l()); }
  private set(p: Partial<GroupCallState>) { if (this.call) { this.call = { ...this.call, ...p }; this.emit(); } }
  private sig(t: G['t'], extra: Partial<G> = {}): G { return { kind: 'gcall', t, callId: this.call!.id, groupId: this.call!.convId.slice(2), ...extra }; }

  /** Katılma şeridi: arama bilgisi hâlâ geçerli mi */
  live(convId: ConvId) { const a = this.e.convs.get(convId)?.activeCall; return a && Date.now() - a.ts < BANNER_MS && this.call?.id !== a.callId ? a : undefined; }

  async start(convId: ConvId, video: boolean) {
    const live = this.live(convId); if (live) return this.join(convId, live.video && video);
    await this.open({ id: randomId(), convId, video, by: this.e.account.userId });
    const c = this.call!;
    void this.e.setActiveCall(convId, { callId: c.id, by: c.by, video, ts: Date.now() });
    this.set({ phase: 'active' });
    await this.e.sendGroupSignal(convId, this.sig('ring', { video }), undefined, 'call');
    void this.e.groupCallNote(convId, `Siz grup araması başlattınız`, video);
  }
  /** Süren aramaya katıl veya geleni yanıtla */
  async join(convId: ConvId, video: boolean) {
    const a = this.call?.phase === 'incoming' ? { callId: this.call.id, by: this.call.by } : this.live(convId);
    if (!a) throw new Error('Arama sona ermiş');
    this.stopRing(); if (this.call?.phase === 'incoming') this.call = null;
    await this.open({ id: a.callId, convId, video, by: a.by });
    const id = this.call!.id;
    await this.e.sendGroupSignal(convId, this.sig('join', { video }));
    void this.e.sendSignalToSelf(this.sig('elsewhere'));
    this.timer = setTimeout(() => { if (this.call?.id === id && !this.call.peers.length) { void this.e.setActiveCall(convId, undefined); void this.leave('Arama sona ermiş'); } }, 20_000);
  }
  private async open(o: { id: string; convId: ConvId; video: boolean; by: string }) {
    if (this.call || callsFor(this.e).call) throw new Error('Zaten bir aramadasınız');
    this.call = { ...o, phase: 'joining', startedAt: Date.now(), muted: false, camOff: false, facing: 'user', peers: [] }; this.emit();
    try {
      const local = await getMedia(o.video, 'user', true);
      if (this.call?.id !== o.id) { local.getTracks().forEach((t) => t.stop()); throw new Error('Arama iptal edildi'); }
      this.set({ local }); this.lock.start();
    } catch (x) { this.cleanup(); throw x; }
  }
  decline() { const c = this.call; if (c?.phase !== 'incoming') return; void this.e.sendSignalToSelf(this.sig('elsewhere')); this.cleanup(); }
  endNote = '';
  async leave(note = '') {
    const c = this.call; if (!c) return;
    if (c.phase === 'incoming') return this.decline();
    const peers = c.peers.map((p) => p.userId), end = this.sig(peers.length ? 'leave' : 'end');
    this.cleanup(); this.endNote = note;
    if (!peers.length) await this.e.setActiveCall(c.convId, undefined);
    await this.e.sendGroupSignal(c.convId, end, peers.length ? peers : undefined);
  }
  private cleanup() {
    this.stopRing(); this.lock.stop();
    this.pcs.forEach((p) => { p.onconnectionstatechange = null; p.close(); }); this.pcs.clear();
    this.call?.local?.getTracks().forEach((t) => t.stop());
    this.call = null; this.emit();
  }
  private stopRing() { clearTimeout(this.timer); this.tone?.stop(); this.tone = null; }

  private makePc(userId: string, servers: RTCIceServer[]) {
    this.drop(userId);
    const pc = new RTCPeerConnection({ iceServers: servers, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
    const local = this.call!.local!;
    local.getTracks().forEach((t) => pc.addTrack(t, local));
    if (!local.getVideoTracks().length) pc.addTransceiver('video', { direction: 'recvonly' }); // sesli katılan da görüntü alabilsin
    const stream = new MediaStream();
    this.pcs.set(userId, pc);
    this.set({ peers: [...this.call!.peers.filter((p) => p.userId !== userId), { userId, stream, state: 'connecting' }] });
    pc.ontrack = (ev) => { stream.addTrack(ev.track); ev.track.onunmute = ev.track.onmute = () => this.emit(); this.emit(); };
    pc.onconnectionstatechange = () => {
      if (this.pcs.get(userId) !== pc) return;
      if (pc.connectionState === 'connected') {
        this.stopRing();
        for (const s of pc.getSenders()) if (s.track?.kind === 'video') { const p = s.getParameters(); if (p.encodings?.[0]) { p.encodings[0].maxBitrate = 350_000; void s.setParameters(p).catch(() => {}); } }
        this.set({ phase: 'active', peers: this.call!.peers.map((p) => (p.userId === userId ? { ...p, state: 'connected' } : p)) });
      }
      if (pc.connectionState === 'failed') this.drop(userId);
      if (pc.connectionState === 'disconnected') setTimeout(() => { if (this.pcs.get(userId) === pc && pc.connectionState !== 'connected') this.drop(userId); }, 12_000);
    };
    return pc;
  }
  private drop(userId: string) {
    const pc = this.pcs.get(userId); if (!pc) return;
    pc.onconnectionstatechange = null; pc.close(); this.pcs.delete(userId);
    if (this.call) this.set({ peers: this.call.peers.filter((p) => p.userId !== userId) });
  }

  private async onSignal(from: string, s: G, ts: number) {
    const convId = `g:${s.groupId}`, me = this.e.account.userId, c = this.call, mine = c?.id === s.callId;
    if (s.t === 'elsewhere') { if (from === me && mine && c?.phase === 'incoming') this.cleanup(); return; }
    if (from === me) return;
    if (s.t === 'ring') {
      const cv = this.e.convs.get(convId)!;
      if (Date.now() - ts > BANNER_MS) return;
      await this.e.setActiveCall(convId, { callId: s.callId, by: from, video: !!s.video, ts });
      await this.e.groupCallNote(convId, `${this.e.nameOf(from)} grup araması başlattı`, !!s.video);
      if (c || callsFor(this.e).call || Date.now() - ts > STALE_MS || this.e.isMuted(cv)) return; // yalnızca katılma şeridi
      this.call = { id: s.callId, convId, video: !!s.video, by: from, phase: 'incoming', startedAt: Date.now(), muted: false, camOff: false, facing: 'user', peers: [] };
      this.tone = new Tone('ring');
      this.timer = setTimeout(() => { if (this.call?.id === s.callId && this.call.phase === 'incoming') this.cleanup(); }, RING_MS);
      this.emit(); this.onIncoming?.(this.call);
      return;
    }
    if (s.t === 'end') {
      if (this.e.convs.get(convId)?.activeCall?.callId === s.callId) await this.e.setActiveCall(convId, undefined);
      if (mine && c?.phase === 'incoming') this.cleanup();
      return;
    }
    if (!mine || !c || c.phase === 'incoming' || Date.now() - ts > STALE_MS) return;
    if (s.t === 'join') {
      if (!c.local) return;
      if (c.peers.length + 1 >= GROUP_CALL_MAX && !this.pcs.has(from)) { await this.e.sendGroupSignal(convId, this.sig('full'), [from]); return; }
      const pc = this.makePc(from, await iceServers(this.e));
      await pc.setLocalDescription(await pc.createOffer());
      const sdp = await gathered(pc);
      if (this.pcs.get(from) === pc) await this.e.sendGroupSignal(convId, this.sig('offer', { sdp }), [from]);
    } else if (s.t === 'offer') {
      if (!s.sdp || !c.local) return;
      // İki kişi aynı anda katıldıysa ikisi de teklif yollar: kimliği küçük olanın teklifi geçerli
      const cur = this.pcs.get(from);
      if (cur?.signalingState === 'have-local-offer' && me < from) return;
      if (!cur && c.peers.length + 1 >= GROUP_CALL_MAX) return;
      const pc = this.makePc(from, await iceServers(this.e));
      await pc.setRemoteDescription({ type: 'offer', sdp: s.sdp });
      // Karşı tarafın görüntü kanalı üzerinden kendi görüntümü de gönder
      await pc.setLocalDescription(await pc.createAnswer());
      const sdp = await gathered(pc);
      if (this.pcs.get(from) === pc) await this.e.sendGroupSignal(convId, this.sig('answer', { sdp }), [from]);
    } else if (s.t === 'answer') {
      const pc = this.pcs.get(from);
      if (s.sdp && pc?.signalingState === 'have-local-offer') await pc.setRemoteDescription({ type: 'answer', sdp: s.sdp });
    } else if (s.t === 'leave') this.drop(from);
    else if (s.t === 'full' && !c.peers.length) await this.leave(`Arama dolu (en fazla ${GROUP_CALL_MAX} kişi)`);
  }

  toggleMute() { const c = this.call; if (!c?.local) return; const m = !c.muted; c.local.getAudioTracks().forEach((t) => (t.enabled = !m)); this.set({ muted: m }); }
  toggleCamera() { const c = this.call; if (!c?.local) return; const off = !c.camOff; c.local.getVideoTracks().forEach((t) => (t.enabled = !off)); this.set({ camOff: off }); }
  async flipCamera() {
    const c = this.call; if (!c?.local) return;
    const facing = c.facing === 'user' ? 'environment' : 'user';
    const nt = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } })).getVideoTracks()[0];
    for (const pc of this.pcs.values()) await pc.getSenders().find((s) => s.track?.kind === 'video')?.replaceTrack(nt);
    c.local.getVideoTracks().forEach((t) => { t.stop(); c.local!.removeTrack(t); }); c.local.addTrack(nt);
    this.set({ facing, local: c.local });
  }
}
const managers = new WeakMap<Engine, GroupCallManager>();
export const groupCallsFor = (e: Engine) => { let m = managers.get(e); if (!m) { m = new GroupCallManager(e); managers.set(e, m); } return m; };
