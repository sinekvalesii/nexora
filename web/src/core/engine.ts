// Nexora mesajlaşma motoru: şifreleme, iletim, yerel depolama ve durum.
import { Api, ApiError } from '../lib/api';
import { fromUtf8, randomId, utf8, fromB64 } from '../lib/b64';
import { Vault } from '../crypto/vault';
import { SignalStore } from '../crypto/signal-store';
import * as P from '../crypto/protocol';
import { decryptMedia, encryptMedia } from '../crypto/media';
import { plainText } from './richtext';
import type { Account, Attachment, Contact, Content, Conversation, ConvId, Dest, Folder, Message, Poll, ReplyRef, Settings, Status } from './types';
import { DEFAULT_SETTINGS } from './types';

const EDIT_WINDOW_MS = 15 * 60 * 1000;
const DELETE_WINDOW_MS = 48 * 3600 * 1000;
const SPK_ROTATE_MS = 7 * 86400 * 1000;
export const STATUS_TTL_MS = 24 * 3600 * 1000;

export const convOf = (d: Dest): ConvId => (d.type === 'direct' ? `d:${d.userId}` : `g:${d.groupId}`);
const msgKey = (m: { convId: string; ts: number; id: string }) => `msg:${m.convId}:${String(m.ts).padStart(14, '0')}:${m.id}`;

type Listener = () => void;
export interface NotifyEvent { convId: ConvId; title: string; body: string; silent?: boolean }
type PushHint = 'msg' | 'call';
const HISTORY_CHUNK = 6 * 1024 * 1024;       // sıkıştırılmamış JSON parça boyu
const HISTORY_MAX = 60 * 1024 * 1024;        // yeni cihaza aktarılacak en fazla (sıkıştırılmamış) geçmiş

export class Engine {
  convs = new Map<ConvId, Conversation>();
  contacts = new Map<string, Contact>();
  messages = new Map<ConvId, Message[]>();        // yüklenen sohbetler
  presence = new Map<string, { online: boolean | null; lastSeen: number | null }>();
  typing = new Map<ConvId, Map<string, number>>(); // sohbet -> kullanıcı -> bitiş zamanı
  blocked = new Set<string>();
  statuses = new Map<string, Status>();
  settings: Settings = { ...DEFAULT_SETTINGS };
  connection: 'offline' | 'connecting' | 'online' = 'offline';
  version = 0;
  onNotify?: (e: NotifyEvent) => void;
  onKicked?: () => void;
  /** Arama sinyalleri (Signal ile şifreli gelir) arama yöneticisine iletilir */
  onCall?: (from: string, fromDevice: number, c: Extract<Content, { kind: 'call-offer' | 'call-answer' | 'call-end' }>, serverTs: number) => void;
  private envTs = 0;

  private listeners = new Set<Listener>();
  private ws: WebSocket | null = null;
  private wsRetry = 0;
  private stopped = false;
  private queue: Promise<void> = Promise.resolve();
  private timers: ReturnType<typeof setInterval>[] = [];
  private prekeyCheck: ReturnType<typeof setTimeout> | null = null;
  readonly store: SignalStore;

  constructor(public api: Api, public vault: Vault, public account: Account) {
    this.store = new SignalStore(vault);
    this.store.onIdentityChange = (u, wasVerified) => void this.identityChanged(u, wasVerified);
    this.store.onPreKeyUsed = () => this.schedulePrekeyCheck();
  }

  // ---------------- durum aboneliği ----------------
  subscribe = (l: Listener) => { this.listeners.add(l); return () => this.listeners.delete(l); };
  getVersion = () => this.version;
  private emit() { this.version++; for (const l of this.listeners) l(); }

  // ---------------- başlatma ----------------
  async load() {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.vault.get<Settings>('settings')) ?? {}) };
    for (const { value } of await this.vault.list<Conversation>('conv:')) this.convs.set(value.id, value);
    for (const { value } of await this.vault.list<Contact>('contact:')) { this.contacts.set(value.userId, value); if (value.blocked) this.blocked.add(value.userId); }
    for (const { value } of await this.vault.list<Status>('status:')) if (value.expiresAt > Date.now()) this.statuses.set(value.id, value); else void this.vault.delete(`status:${value.id}`);
    this.emit();
  }

  async start() {
    this.stopped = false;
    await this.load();
    if (typeof navigator !== 'undefined') void (navigator as any).storage?.persist?.().catch(() => {}); // tarayıcı yer açmak için mesajları silmesin
    void this.connect();
    this.timers.push(setInterval(() => void this.sweepExpired(), 5000));
    this.timers.push(setInterval(() => this.sweepTyping(), 1500));
    if (await this.vault.get<boolean>('needs-sync')) {
      await this.sendToSelf({ kind: 'sync-request' }).catch(() => {});
      await this.vault.delete('needs-sync');
    }
  }

  stop() {
    this.stopped = true; clearTimeout(this.retryT);
    this.timers.forEach(clearInterval); this.timers = [];
    this.ws?.close(); this.ws = null;
    this.connection = 'offline';
  }

  private async maintenance() {
    try {
      const last = (await this.vault.get<number>('sig:spk-rotated')) ?? 0;
      if (Date.now() - last > SPK_ROTATE_MS) {
        const id = (await this.store.getIdentityKeyPair())!;
        const spk = await P.rotateSignedPreKey(this.vault, this.store, id);
        await this.api.put('/v1/keys', { preKeys: [], signedPreKey: spk });
      }
      await this.refillPrekeys();
    } catch { /* sonra tekrar */ }
  }
  private schedulePrekeyCheck() {
    if (this.prekeyCheck) clearTimeout(this.prekeyCheck);
    this.prekeyCheck = setTimeout(() => void this.refillPrekeys().catch(() => {}), 3000);
  }
  async refillPrekeys() {
    const { count } = await this.api.get<{ count: number }>('/v1/keys/count');
    if (count < P.PREKEY_LOW_WATER) {
      const preKeys = await P.generatePreKeys(this.vault, this.store, P.PREKEY_BATCH);
      await this.api.put('/v1/keys', { preKeys });
    }
  }

  // ---------------- WebSocket ----------------
  termsNeeded = false;
  private booted = false;
  async acceptTerms() { await this.api.post('/v1/me/accept-terms'); this.termsNeeded = false; this.emit(); }
  /** Oturumu arka planda doğrula: uygulama, sunucuyu beklemeden (çevrimdışıyken de) yerel verilerle açılır */
  private async verifySession(): Promise<boolean> {
    try {
      const s = await this.api.get('/v1/auth/session');
      if (s.userId !== this.account.userId || s.deviceId !== this.account.deviceId) throw new ApiError(401, 'mismatch', '');
      this.termsNeeded = s.user?.termsAccepted === false;
      return true;
    } catch (e: any) {
      if (this.stopped) return false;
      this.connection = 'offline'; this.emit();
      if (e?.status === 401) { this.stopped = true; this.onKicked?.(); } else this.retryConnect();
      return false;
    }
  }
  private retryConnect() {
    const delay = Math.min(30000, 1000 * 2 ** this.wsRetry++) * (0.5 + Math.random() / 2);
    clearTimeout(this.retryT); this.retryT = setTimeout(() => void this.connect(), delay);
  }
  private retryT: ReturnType<typeof setTimeout> | undefined;
  private connecting = false;
  private async connect() {
    if (this.stopped || this.ws || this.connecting) return;
    this.connection = 'connecting'; this.emit();
    if (!this.booted) { this.connecting = true; const ok = await this.verifySession(); this.connecting = false; if (!ok || this.stopped) return; }
    const ws = this.api.t.openSocket(this.api.wsUrl());
    this.ws = ws;
    ws.onopen = () => {
      this.wsRetry = 0; this.connection = 'online'; this.emit();
      this.subscribePresence();
      void this.flushOutbox();
      if (!this.booted) {
        this.booted = true; void this.maintenance();
        void this.api.get<{ blocked: string[] }>('/v1/blocks').then((b) => { this.blocked = new Set(b.blocked); this.emit(); }).catch(() => {});
      }
    };
    ws.onmessage = (ev) => {
      let m: any; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : fromUtf8(ev.data)); } catch { return; }
      if (m.t === 'env') this.enqueue(() => this.handleEnvelope(m.e));
      else if (m.t === 'presence') { for (const p of m.list) this.presence.set(p.userId, { online: p.online, lastSeen: p.lastSeen }); this.emit(); }
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null; this.connection = 'offline'; this.emit();
      if (ev.code === 4403 || ev.code === 4401) { this.stopped = true; this.onKicked?.(); return; }
      this.retryConnect();
    };
  }
  reconnectNow() { if (!this.ws && !this.stopped) { this.wsRetry = 0; void this.connect(); } }

  subscribePresence() {
    const ids = [...this.convs.values()].filter((c) => c.type === 'direct' && c.peer && !this.isSelf(c)).map((c) => c.peer!);
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'presence', userIds: ids }));
  }

  private enqueue(fn: () => Promise<void>) {
    this.queue = this.queue.then(fn).catch((e) => console.warn('[nexora] işlem hatası', e?.message));
    return this.queue;
  }
  /** Testler için: bekleyen tüm gelen işlemlerin bitmesini bekle */
  idle() { return this.queue; }

  private seen = new Set<number>();
  private async handleEnvelope(e: { id: number; senderId: string; senderDevice: number; type: number; body: string; ts?: number; online?: boolean }) {
    if (e.id) {
      if (this.seen.has(e.id)) { this.ws?.send(JSON.stringify({ t: 'ack', ids: [e.id] })); return; }
      this.seen.add(e.id); if (this.seen.size > 5000) this.seen = new Set([...this.seen].slice(-2500));
    }
    let content: Content | null = null;
    try {
      const pt = await P.decryptFrom(this.store, e.senderId, e.senderDevice, e.type, e.body);
      content = JSON.parse(fromUtf8(pt));
    } catch (err: any) {
      console.warn('[nexora] şifre çözülemedi', e.senderId, err?.message);
    }
    if (content) {
      this.envTs = e.ts || Date.now();
      try { await this.handleContent(e.senderId, e.senderDevice, content); }
      catch (err: any) { console.warn('[nexora] içerik işlenemedi', err?.message); }
    }
    if (!e.online && e.id) this.ws?.send(JSON.stringify({ t: 'ack', ids: [e.id] }));
  }

  // ---------------- gönderim (Sesame benzeri çoklu cihaz yayılımı) ----------------
  private async encryptToUser(userId: string, plaintext: Uint8Array, online = false, push?: PushHint) {
    for (let attempt = 0; attempt < 4; attempt++) {
      let devices = await this.store.deviceIdsWithSession(userId);
      if (userId === this.account.userId) devices = devices.filter((d) => d !== this.account.deviceId);
      if (!devices.length && userId !== this.account.userId) { await this.fetchBundles(userId); devices = await this.store.deviceIdsWithSession(userId); }
      const messages = [];
      for (const d of devices) messages.push(await P.encryptFor(this.store, userId, d, plaintext));
      try {
        await this.api.put(`/v1/messages/${userId}`, { messages, online, push });
        return;
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
        if (err.status === 409) {
          for (const d of err.data.extraDevices ?? []) await this.store.removeSession(`${userId}.${d}`);
          for (const d of err.data.missingDevices ?? []) await this.fetchBundles(userId, d);
        } else if (err.status === 410) {
          for (const d of err.data.staleDevices ?? []) { await this.store.removeSession(`${userId}.${d}`); await this.fetchBundles(userId, d); }
        } else throw err;
      }
    }
    throw new Error('Mesaj gönderilemedi (cihaz listesi eşitlenemedi)');
  }

  private async fetchBundles(userId: string, device?: number) {
    const r = await this.api.get<{ identityKey: string; devices: P.Bundle[] }>(`/v1/keys/${userId}${device ? `?device=${device}` : ''}`);
    for (const b of r.devices) await P.processBundle(this.store, userId, r.identityKey, b);
  }

  private async sendContent(userId: string, c: Content, online = false, push?: PushHint) {
    await this.encryptToUser(userId, utf8(JSON.stringify(c)), online, push);
  }
  private async sendToSelf(c: Content, online = false) {
    await this.sendContent(this.account.userId, c, online);
  }
  /** Bir hedefe (kişi veya grup) içerik gönder ve kendi diğer cihazlarıma kopyasını ilet. */
  private async deliver(dest: Dest, c: Content, opts: { online?: boolean; sync?: boolean; push?: PushHint } = {}) {
    const recipients = dest.type === 'direct' ? (dest.userId === this.account.userId ? [] : [dest.userId]) : (this.convs.get(convOf(dest))?.members ?? []).filter((m) => m !== this.account.userId);
    const targets = recipients.filter((r) => !this.blocked.has(r));
    const errors: unknown[] = [];
    // Alıcılar ve kendi diğer cihazlarım paralel şifrelenip gönderilir (en fazla 6 eşzamanlı)
    const jobs: (() => Promise<void>)[] = targets.map((r) => () => this.sendContent(r, c, opts.online, opts.push).catch((e) => { errors.push(e); }));
    if (opts.sync !== false && !opts.online) jobs.push(() => this.sendToSelf({ kind: 'sent', dest, content: c }).catch(() => {}));
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(6, jobs.length) }, async () => { while (i < jobs.length) await jobs[i++](); }));
    if (errors.length && errors.length === targets.length && targets.length) throw errors[0];
  }

  // ---------------- gelen içerik ----------------
  private async handleContent(from: string, fromDevice: number, c: Content) {
    const self = from === this.account.userId;
    if (!self && this.blocked.has(from)) return;
    switch (c.kind) {
      case 'msg': {
        if (self) return;
        const convId = convOf(c.dest.type === 'direct' ? { type: 'direct', userId: from } : c.dest);
        if (c.dest.type === 'group') {
          const g = this.convs.get(convId);
          if (!g || !g.members?.includes(from)) return; // üye olmayandan grup mesajı kabul etme
        } else await this.ensureDirect(from, true);
        const m: Message = {
          id: c.id, convId, author: from, ts: c.ts, text: c.text?.slice(0, 65536), attachments: c.attachments, replyTo: c.replyTo,
          forwarded: c.forwarded, expiresIn: c.expiresIn, expiresAt: c.expiresIn ? Date.now() + c.expiresIn * 1000 : undefined,
          poll: cleanPoll(c.poll), mentions: c.mentions?.slice(0, 256), silent: c.silent || undefined,
        };
        const mentioned = c.dest.type === 'group' && !!c.mentions?.includes(this.account.username);
        if (c.viewOnce) {
          // Tek görüntülemelik: yalnızca fotoğraf/video/ses; önizleme küçük resmi tutulmaz, metin eklenemez
          m.viewOnce = true; m.text = undefined;
          m.attachments = c.attachments?.filter((a) => a.kind !== 'file').slice(0, 1).map((a) => ({ ...a, thumb: undefined }));
          if (!m.attachments?.length) return;
        }
        if (await this.vault.get(`mid:${m.id}`)) return; // tekrar (replay) koruması
        await this.saveMessage(m, true);
        this.clearTyping(convId, from);
        const conv = this.convs.get(convId)!;
        if (mentioned && conv.unread) { conv.mentioned = true; await this.saveConv(conv); }
        // Mesaj isteği: kabul edilene kadar gönderene iletildi/okundu bilgisi gitmez
        if (conv.request) { if (conv.unread <= 1) this.onNotify?.({ convId, title: 'Nexora', body: 'Yeni mesaj isteği', silent: true }); return; }
        void this.sendContent(from, { kind: 'receipt', status: 'delivered', ids: [m.id] }).catch(() => {});
        if (!this.isMuted(conv) || mentioned) this.onNotify?.({ convId, silent: m.silent, ...(conv.locked ? { title: 'Nexora', body: 'Yeni mesaj' } : { title: conv.type === 'group' ? conv.name ?? 'Grup' : this.nameOf(from), body: this.previewOf(m) }) });
        return;
      }
      case 'sent': {
        if (!self) return;
        await this.applyOwnSent(c.dest, c.content);
        return;
      }
      case 'edit': case 'delete': case 'react': case 'vote': {
        const convId = convOf(c.dest.type === 'direct' ? { type: 'direct', userId: self ? c.dest.userId : from } : c.dest);
        await this.applyMutation(convId, from, c);
        return;
      }
      case 'receipt': {
        for (const id of c.ids.slice(0, 500)) {
          const m = await this.getMessage(id);
          if (!m || m.author !== this.account.userId) continue;
          const conv = this.convs.get(m.convId);
          if (!conv) continue;
          if (conv.type === 'direct' && conv.peer !== from) continue;
          if (conv.type === 'group' && !conv.members?.includes(from)) continue;
          const at = { ...m.receiptAt?.[from] }; if (!at.delivered) at.delivered = Date.now(); if (c.status === 'read' && !at.read) at.read = Date.now();
          m.receiptAt = { ...m.receiptAt, [from]: at };
          if (conv.type === 'group') {
            m.receipts = { ...m.receipts, [from]: c.status === 'read' ? 'read' : (m.receipts?.[from] ?? 'delivered') };
            const others = (conv.members ?? []).filter((x) => x !== this.account.userId);
            const vals = others.map((o) => m.receipts?.[o]);
            m.status = vals.every((v) => v === 'read') ? 'read' : vals.every((v) => v) ? 'delivered' : m.status;
          } else if (rank(c.status) > rank(m.status)) m.status = c.status;
          await this.updateMessage(m);
        }
        return;
      }
      case 'typing': {
        const convId = convOf(c.dest.type === 'direct' ? { type: 'direct', userId: from } : c.dest);
        if (!this.convs.has(convId) || this.convs.get(convId)!.request) return;
        const map = this.typing.get(convId) ?? new Map();
        if (c.on) map.set(from, Date.now() + 6000); else map.delete(from);
        this.typing.set(convId, map); this.emit();
        return;
      }
      case 'group': {
        const convId = `g:${c.groupId}`;
        const existing = this.convs.get(convId);
        if (existing && !self && !existing.admins?.includes(from)) return; // yalnızca yöneticiler değiştirebilir
        if (!existing && !self && !(c.admins.includes(from) && c.members.includes(from))) return;
        const members = [...new Set(c.members)].slice(0, 256);
        const left = !members.includes(this.account.userId);
        if (!existing && left) return;
        const conv: Conversation = existing ?? { id: convId, type: 'group', groupId: c.groupId, unread: 0, lastTs: Date.now(), request: !self && this.settings.messageRequests && !this.isKnown(from) ? true : undefined };
        Object.assign(conv, { name: c.name.slice(0, 64), members, admins: c.admins.filter((a) => members.includes(a)), left });
        await this.saveConv(conv);
        for (const m of members) if (m !== this.account.userId) void this.ensureContact(m);
        await this.systemMessage(convId, groupActionText(c.action, this.nameOf(from)), 'group');
        return;
      }
      case 'timer': {
        const convId = convOf(c.dest.type === 'direct' ? { type: 'direct', userId: self ? c.dest.userId : from } : c.dest);
        const conv = this.convs.get(convId); if (!conv) return;
        conv.timer = c.seconds; await this.saveConv(conv);
        await this.systemMessage(convId, `${self ? 'Siz' : this.nameOf(from)} kaybolan mesajları ${timerLabel(c.seconds)}`, 'timer');
        return;
      }
      case 'read-sync': {
        if (!self) return;
        const conv = this.convs.get(c.convId); if (!conv) return;
        conv.unread = 0; conv.mentioned = undefined; await this.saveConv(conv);
        return;
      }
      case 'conv-sync': {
        if (!self) return;
        const conv = this.convs.get(c.convId); if (!conv) return;
        if (c.deleted) { await this.deleteConv(c.convId, false); return; }
        if (c.cleared) { await this.clearConv(c.convId, false); return; }
        if (c.request === false && conv.request) { await this.acceptRequest(c.convId, false); return; }
        for (const k of ['pinned', 'archived', 'muted', 'markedUnread', 'locked'] as const) if (c[k] !== undefined) conv[k] = c[k];
        if (c.muted !== undefined) conv.mutedUntil = c.mutedUntil;
        await this.saveConv(conv);
        for (const id of c.deletedForMe ?? []) await this.deleteLocal(id);
        for (const id of [...(c.starred ?? []), ...(c.unstarred ?? [])]) { const m = await this.getMessage(id); if (m) { m.starred = !!c.starred?.includes(id); await this.updateMessage(m); } }
        return;
      }
      case 'sync-request': {
        if (!self) return;
        await this.sendToSelf({ kind: 'sync-state', contacts: [...this.contacts.values()], convs: [...this.convs.values()].map((x) => ({ ...x, draft: undefined })) });
        if (this.settings.folders.length) await this.sendToSelf({ kind: 'folders-sync', folders: this.settings.folders });
        void this.sendHistory().catch((e) => console.warn('[nexora] geçmiş aktarılamadı', e?.message));
        return;
      }
      case 'call-offer': case 'call-answer': case 'call-end': {
        this.onCall?.(from, fromDevice, c, this.envTs);
        return;
      }
      case 'pin': {
        const convId = convOf(c.dest.type === 'direct' ? { type: 'direct', userId: self ? c.dest.userId : from } : c.dest);
        const conv = this.convs.get(convId); if (!conv) return;
        if (conv.type === 'group' && !self && !conv.members?.includes(from)) return;
        const m = await this.getMessage(c.id); if (!m || m.convId !== convId) return;
        if (c.on) conv.pinnedMsg = c.id; else if (conv.pinnedMsg === c.id) conv.pinnedMsg = undefined;
        await this.saveConv(conv);
        if (c.on) await this.systemMessage(convId, self ? 'Bir mesajı sabitlediniz' : `${this.nameOf(from)} bir mesajı sabitledi`, 'info');
        return;
      }
      case 'opened': {
        const m = await this.getMessage(c.id);
        if (!m?.viewOnce || m.opened) return;
        const conv = this.convs.get(m.convId);
        if (self ? m.author === this.account.userId : !(m.author === this.account.userId && (conv?.peer === from || conv?.members?.includes(from)))) return;
        await this.sealViewOnce(m);
        return;
      }
      case 'status': {
        // Yalnızca birebir sohbetim olan (kişilerimdeki) kullanıcılardan durum kabul edilir; yabancılardan gelen yok sayılır
        if (!self && (!this.isKnown(from) || this.settings.hideStatus)) return;
        if (this.statuses.has(c.id)) return;
        const ts = Math.min(c.ts, Date.now());
        const st: Status = { id: c.id, author: from, ts, expiresAt: Math.min(ts, Date.now()) + STATUS_TTL_MS, text: c.text?.slice(0, 700), bg: c.bg, attachment: c.attachment, caption: c.caption?.slice(0, 700), viewers: self ? {} : undefined };
        if (st.expiresAt <= Date.now()) return;
        await this.saveStatus(st);
        if (!self) void this.ensureContact(from);
        return;
      }
      case 'status-view': {
        const st = this.statuses.get(c.id);
        if (!st || st.author !== this.account.userId || self) return;
        st.viewers = { ...st.viewers, [from]: st.viewers?.[from] ?? Date.now() };
        await this.saveStatus(st);
        return;
      }
      case 'status-delete': {
        const st = this.statuses.get(c.id);
        if (st && st.author === from) await this.removeStatus(c.id);
        return;
      }
      case 'folders-sync': {
        if (self) await this.updateSettings({ folders: c.folders.slice(0, 20) });
        return;
      }
      case 'history': {
        if (self) await this.receiveHistory(c);
        return;
      }
      case 'sync-state': {
        if (!self) return;
        for (const ct of c.contacts.slice(0, 5000)) if (!this.contacts.has(ct.userId)) { this.contacts.set(ct.userId, ct); await this.vault.put(`contact:${ct.userId}`, ct); }
        for (const cv of c.convs.slice(0, 5000)) if (!this.convs.has(cv.id)) await this.saveConv({ ...cv, unread: 0 });
        this.subscribePresence();
        return;
      }
    }
  }

  private async applyOwnSent(dest: Dest, c: Content) {
    const convId = convOf(dest);
    if (dest.type === 'direct') await this.ensureDirect(dest.userId);
    if (this.convs.get(convId)?.request) await this.acceptRequest(convId, false);
    if (c.kind === 'msg') {
      if (await this.vault.get(`mid:${c.id}`)) return;
      await this.saveMessage({ id: c.id, convId, author: this.account.userId, ts: c.ts, text: c.text, attachments: c.viewOnce ? c.attachments?.map((a) => ({ ...a, key: '', digest: '', thumb: undefined })) : c.attachments, viewOnce: c.viewOnce, replyTo: c.replyTo, forwarded: c.forwarded, poll: c.poll, mentions: c.mentions, silent: c.silent, status: dest.type === 'direct' && dest.userId === this.account.userId ? 'read' : 'sent', expiresIn: c.expiresIn, expiresAt: c.expiresIn ? Date.now() + c.expiresIn * 1000 : undefined }, false);
    } else if (c.kind === 'edit' || c.kind === 'delete' || c.kind === 'react' || c.kind === 'vote') await this.applyMutation(convId, this.account.userId, c);
    else if (c.kind === 'timer' || c.kind === 'pin') await this.handleContent(this.account.userId, this.account.deviceId, c);
    else if (c.kind === 'group') await this.handleContent(this.account.userId, this.account.deviceId, c);
  }

  private async applyMutation(convId: ConvId, from: string, c: Extract<Content, { kind: 'edit' | 'delete' | 'react' | 'vote' }>) {
    const m = await this.getMessage(c.id);
    if (!m || m.convId !== convId) return;
    const cv = this.convs.get(convId);
    if (cv?.type === 'group' && from !== this.account.userId && !cv.members?.includes(from)) return;
    if (c.kind === 'vote') {
      if (!m.poll || m.deleted) return;
      const n = m.poll.options.length;
      const picks = [...new Set(c.choices)].filter((i) => Number.isInteger(i) && i >= 0 && i < n).slice(0, m.poll.multi ? n : 1);
      m.votes = { ...m.votes }; if (picks.length) m.votes[from] = picks; else delete m.votes[from];
      await this.updateMessage(m);
      return;
    }
    if (c.kind === 'react') {
      m.reactions = { ...m.reactions };
      if (c.emoji) m.reactions[from] = c.emoji.slice(0, 8); else delete m.reactions[from];
    } else {
      if (m.author !== from) return; // yalnızca yazar düzenleyebilir / silebilir
      if (c.kind === 'edit') { if (m.deleted || Date.now() - m.ts > EDIT_WINDOW_MS + 60000) return; m.text = c.text.slice(0, 65536); m.edited = Date.now(); }
      else { m.deleted = true; m.text = undefined; m.attachments = undefined; m.replyTo = undefined; m.reactions = undefined; m.poll = undefined; m.votes = undefined; }
    }
    await this.updateMessage(m);
    await this.refreshConvPreview(convId);
  }

  // ---------------- yerel depolama ----------------
  nameOf(userId: string) {
    if (userId === this.account.userId) return 'Siz';
    return this.contacts.get(userId)?.displayName ?? 'Bilinmeyen kişi';
  }
  isSelf(c?: Conversation) { return !!c && c.type === 'direct' && c.peer === this.account.userId; }
  titleOf(c: Conversation) {
    if (c.type === 'group') return c.name ?? 'Grup';
    return this.isSelf(c) ? 'Kendime notlar' : this.contacts.get(c.peer!)?.displayName ?? 'Kişi';
  }
  /** Birebir sohbetim var ve isteği kabul edilmiş */
  isKnown(userId: string) { const c = this.convs.get(`d:${userId}`); return !!c && !c.request; }
  previewOf(m: Message): string {
    if (m.deleted) return 'Bu mesaj silindi';
    if (m.system) return m.system.text;
    if (m.viewOnce) {
      const k = m.attachments?.[0]?.kind;
      const what = k === 'video' ? 'Video' : k === 'audio' ? 'Sesli mesaj' : 'Fotoğraf';
      return m.opened ? `① ${what} · Açıldı` : `① Tek görüntülemelik ${what.toLocaleLowerCase('tr')}`;
    }
    if (m.poll) return `📊 ${m.poll.q}`;
    if (m.attachments?.length) {
      const a = m.attachments[0];
      const label = a.kind === 'image' ? '📷 Fotoğraf' : a.kind === 'video' ? '🎥 Video' : a.kind === 'audio' ? '🎤 Sesli mesaj' : `📄 ${a.name}`;
      return m.text ? `${label} · ${plainText(m.text)}` : label;
    }
    return plainText(m.text ?? '');
  }

  async ensureContact(userId: string): Promise<Contact> {
    const c = this.contacts.get(userId);
    if (c && Date.now() - c.updated < 3600_000) return c;
    try {
      const u = await this.api.get(`/v1/users/${userId}`);
      const ct: Contact = { userId, username: u.username, displayName: u.displayName, about: u.about, hasAvatar: u.hasAvatar, avatarV: u.avatarV, blocked: this.blocked.has(userId), updated: Date.now() };
      this.contacts.set(userId, ct); await this.vault.put(`contact:${userId}`, ct); this.emit();
      return ct;
    } catch { return c ?? { userId, username: '', displayName: 'Bilinmeyen kişi', about: '', hasAvatar: false, updated: 0 }; }
  }

  private async ensureDirect(userId: string, incoming = false): Promise<Conversation> {
    const id = `d:${userId}`;
    let conv = this.convs.get(id);
    if (!conv) {
      conv = { id, type: 'direct', peer: userId, unread: 0, lastTs: Date.now(), timer: this.settings.defaultTimer || undefined, request: incoming && this.settings.messageRequests ? true : undefined };
      await this.saveConv(conv);
      this.subscribePresence();
    }
    void this.ensureContact(userId);
    return conv;
  }

  async saveConv(c: Conversation) { this.convs.set(c.id, c); await this.vault.put(`conv:${c.id}`, c); this.emit(); }

  private async saveMessage(m: Message, incoming: boolean) {
    await this.vault.put(msgKey(m), m);
    await this.vault.put(`mid:${m.id}`, msgKey(m));
    const list = this.messages.get(m.convId);
    if (list) { list.push(m); list.sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id)); }
    const conv = this.convs.get(m.convId);
    if (conv) {
      if (m.ts >= conv.lastTs || !conv.lastPreview) { conv.lastTs = m.ts; conv.lastPreview = this.previewOf(m); conv.lastAuthor = m.author; }
      const seenNow = incoming && this.activeConv === m.convId && this.isVisible();
      if (incoming && !m.system && !seenNow) conv.unread++;
      if (seenNow && !m.system) void this.markRead(m.convId);
      if (conv.archived && incoming && !conv.locked && !this.isMuted(conv)) conv.archived = false;
      if (incoming && conv.markedUnread && seenNow) conv.markedUnread = false;
      await this.saveConv(conv);
    }
    this.emit();
  }
  private async updateMessage(m: Message) {
    await this.vault.put(msgKey(m), m);
    const list = this.messages.get(m.convId);
    if (list) { const i = list.findIndex((x) => x.id === m.id); if (i >= 0) list[i] = m; }
    this.emit();
  }
  async getMessage(id: string): Promise<Message | undefined> {
    const k = await this.vault.get<string>(`mid:${id}`);
    return k ? this.vault.get<Message>(k) : undefined;
  }
  private async systemMessage(convId: ConvId, text: string, kind: NonNullable<Message['system']>['kind']) {
    await this.saveMessage({ id: randomId(), convId, author: 'system', ts: Date.now(), system: { kind, text } }, false);
  }
  private async refreshConvPreview(convId: ConvId) {
    const list = await this.loadMessages(convId);
    const conv = this.convs.get(convId); if (!conv) return;
    const last = list[list.length - 1];
    conv.lastPreview = last ? this.previewOf(last) : ''; conv.lastAuthor = last?.author;
    await this.saveConv(conv);
  }

  async loadMessages(convId: ConvId): Promise<Message[]> {
    let list = this.messages.get(convId);
    if (!list) {
      list = (await this.vault.list<Message>(`msg:${convId}:`)).map((r) => r.value);
      this.messages.set(convId, list); this.emit();
    }
    return list;
  }

  activeConv: ConvId | null = null;
  /** Sohbet açıldığında okunmamış mesaj ayırıcısı için: ilk okunmamış mesajın zamanı */
  unreadFrom = new Map<ConvId, number>();
  isVisible = () => typeof document === 'undefined' || (document.visibilityState === 'visible' && document.hasFocus());
  async openConv(convId: ConvId | null) {
    this.activeConv = convId;
    if (convId) {
      const list = await this.loadMessages(convId);
      const n = this.convs.get(convId)?.unread ?? 0;
      const incoming = list.filter((m) => m.author !== this.account.userId && !m.system);
      if (n > 0 && incoming.length) this.unreadFrom.set(convId, incoming[Math.max(0, incoming.length - n)].ts);
      else this.unreadFrom.delete(convId);
      const cv = this.convs.get(convId);
      if (cv?.markedUnread) { cv.markedUnread = false; await this.saveConv(cv); void this.sendToSelf({ kind: 'conv-sync', convId, markedUnread: false }).catch(() => {}); }
      if (this.isVisible()) await this.markRead(convId);
    }
    this.emit();
  }
  /** Sekme tekrar görünür olduğunda açık sohbeti okundu yap */
  onVisible() { if (this.activeConv && this.isVisible()) void this.markRead(this.activeConv); }

  async markRead(convId: ConvId) {
    const conv = this.convs.get(convId); if (!conv) return;
    conv.mentioned = undefined;
    if (conv.request) { if (conv.unread) { conv.unread = 0; await this.saveConv(conv); } return; }
    const list = await this.loadMessages(convId);
    const unreadIncoming = list.filter((m) => m.author !== this.account.userId && m.author !== 'system' && !m.deleted && !(m as any).readSent);
    if (conv.unread) { conv.unread = 0; await this.saveConv(conv); void this.sendToSelf({ kind: 'read-sync', convId, upTo: Date.now() }).catch(() => {}); }
    if (!unreadIncoming.length) return;
    const byAuthor = new Map<string, string[]>();
    for (const m of unreadIncoming) { (m as any).readSent = true; await this.vault.put(msgKey(m), m); byAuthor.set(m.author, [...(byAuthor.get(m.author) ?? []), m.id]); }
    if (this.settings.readReceipts) for (const [a, ids] of byAuthor) void this.sendContent(a, { kind: 'receipt', status: 'read', ids }).catch(() => {});
  }

  // ---------------- kullanıcı eylemleri ----------------
  destOf(convId: ConvId): Dest {
    const c = this.convs.get(convId)!;
    return c.type === 'direct' ? { type: 'direct', userId: c.peer! } : { type: 'group', groupId: c.groupId! };
  }

  async startDirect(username: string): Promise<ConvId> {
    const u = await this.api.get(`/v1/users/by-username/${encodeURIComponent(username.trim().toLowerCase().replace(/^@/, ''))}`);
    const ct: Contact = { userId: u.id, username: u.username, displayName: u.displayName, about: u.about, hasAvatar: u.hasAvatar, avatarV: u.avatarV, updated: Date.now() };
    this.contacts.set(u.id, ct); await this.vault.put(`contact:${u.id}`, ct);
    const conv = await this.ensureDirect(u.id);
    if (conv.request) await this.acceptRequest(conv.id);
    return conv.id;
  }
  /** Kendime notlar: yalnızca kendi cihazlarıma eşitlenen sohbet */
  async openSelfChat(): Promise<ConvId> { return (await this.ensureDirect(this.account.userId)).id; }

  async acceptRequest(convId: ConvId, sync = true) {
    const conv = this.convs.get(convId); if (!conv?.request) return;
    conv.request = undefined; await this.saveConv(conv);
    if (sync) {
      void this.sendToSelf({ kind: 'conv-sync', convId, request: false }).catch(() => {});
      // Bekletilen iletildi bilgilerini şimdi gönder
      const by = new Map<string, string[]>();
      for (const m of await this.loadMessages(convId)) if (!m.system && m.author !== this.account.userId) by.set(m.author, [...(by.get(m.author) ?? []), m.id]);
      for (const [u, ids] of by) void this.sendContent(u, { kind: 'receipt', status: 'delivered', ids: ids.slice(-500) }).catch(() => {});
      if (this.activeConv === convId && this.isVisible()) await this.markRead(convId);
    }
    this.subscribePresence();
  }

  async sendMessage(convId: ConvId, input: { text?: string; attachments?: Attachment[]; replyTo?: Message; replyRef?: ReplyRef; forwarded?: boolean; viewOnce?: boolean; poll?: Poll; mentions?: string[]; silent?: boolean }) {
    const conv = this.convs.get(convId);
    if (!conv) throw new Error('Sohbet bulunamadı');
    if (conv.left) throw new Error('Bu grubun üyesi değilsiniz');
    const text = input.text?.trim();
    const poll = cleanPoll(input.poll);
    if (!text && !input.attachments?.length && !poll) return;
    if (conv.request) await this.acceptRequest(convId);
    const m: Message = {
      id: randomId(), convId, author: this.account.userId, ts: Date.now(), text, attachments: input.attachments, forwarded: input.forwarded,
      replyTo: input.replyRef ?? (input.replyTo ? { id: input.replyTo.id, author: input.replyTo.author, preview: this.previewOf(input.replyTo).slice(0, 120) } : undefined),
      viewOnce: input.viewOnce && !!input.attachments?.length ? true : undefined,
      poll, mentions: input.mentions?.length ? input.mentions : undefined, silent: input.silent || undefined,
      status: 'sending', expiresIn: conv.timer || undefined, expiresAt: conv.timer ? Date.now() + conv.timer * 1000 : undefined,
    };
    await this.saveMessage(m, false);
    conv.draft = undefined;
    await this.vault.put(`out:${m.id}`, msgKey(m));
    await this.transmit(m);
    return m;
  }

  private contentOf(m: Message, dest: Dest): Content {
    return { kind: 'msg', id: m.id, ts: m.ts, dest, text: m.text, attachments: m.attachments, replyTo: m.replyTo, forwarded: m.forwarded, expiresIn: m.expiresIn, viewOnce: m.viewOnce || undefined, poll: m.poll, mentions: m.mentions, silent: m.silent };
  }
  private async transmit(m: Message) {
    if (!this.api.csrf) return; // oturum henüz doğrulanmadı: giden kutusunda bekler, bağlanınca gönderilir
    try {
      await this.deliver(this.destOf(m.convId), this.contentOf(m, this.destOf(m.convId)), { push: m.silent ? undefined : 'msg' });
      if (m.status === 'sending' || m.status === 'failed') { m.status = this.isSelf(this.convs.get(m.convId)) ? 'read' : 'sent'; m.failReason = undefined; }
      // Tek görüntülemelik: gönderildikten sonra gönderenin elinde de açma anahtarı kalmaz
      if (m.viewOnce) m.attachments = m.attachments?.map((x) => ({ ...x, key: '', digest: '', thumb: undefined }));
      await this.vault.delete(`out:${m.id}`);
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 0) { /* çevrimdışı: giden kutusunda kalır */ }
      else { m.status = 'failed'; m.failReason = /identity/i.test(e?.message) ? 'identity' : e?.message; await this.vault.delete(`out:${m.id}`); }
    }
    await this.updateMessage(m);
  }
  async retry(m: Message) {
    m.status = 'sending'; await this.updateMessage(m);
    await this.transmit(m);
  }
  private async flushOutbox() {
    for (const k of await this.vault.keys('out:')) {
      const mk = await this.vault.get<string>(k);
      const m = mk ? await this.vault.get<Message>(mk) : undefined;
      if (m && m.status === 'sending') await this.transmit(this.messages.get(m.convId)?.find((x) => x.id === m.id) ?? m);
      else await this.vault.delete(k);
    }
  }

  async uploadAttachment(file: Blob, info: Omit<Attachment, 'mediaId' | 'key' | 'digest' | 'size'>, ttlDays?: number, noCache = false): Promise<Attachment> {
    if (file.size > 25 * 1024 * 1024) throw new Error('Dosya 25 MB sınırını aşıyor');
    const data = await file.arrayBuffer();
    const { blob, meta } = await encryptMedia(data);
    const { id } = await this.api.req<{ id: string }>('POST', `/v1/media${ttlDays ? `?ttl=${ttlDays}` : ''}`, undefined, { raw: blob });
    const att: Attachment = { ...info, mediaId: id, key: meta.key, digest: meta.digest, size: file.size };
    if (!noCache && data.byteLength <= 4 * 1024 * 1024) await this.vault.put(`media:${id}`, new Uint8Array(data));
    return att;
  }
  private mediaCache = new Map<string, Promise<Blob>>();
  async fetchAttachment(a: Attachment, opts: { noCache?: boolean } = {}): Promise<Blob> {
    if (opts.noCache) {
      const blob = await this.api.req<ArrayBuffer>('GET', `/v1/media/${a.mediaId}`, undefined, { binary: true });
      return new Blob([await decryptMedia(blob, { key: a.key, digest: a.digest })], { type: safeMime(a.mime) });
    }
    let p = this.mediaCache.get(a.mediaId);
    if (!p) {
      p = (async () => {
        const cached = await this.vault.get<Uint8Array>(`media:${a.mediaId}`);
        if (cached) return new Blob([cached as any], { type: safeMime(a.mime) });
        const blob = await this.api.req<ArrayBuffer>('GET', `/v1/media/${a.mediaId}`, undefined, { binary: true });
        const pt = await decryptMedia(blob, { key: a.key, digest: a.digest });
        if (pt.byteLength <= 4 * 1024 * 1024) await this.vault.put(`media:${a.mediaId}`, new Uint8Array(pt));
        return new Blob([pt], { type: safeMime(a.mime) });
      })();
      this.mediaCache.set(a.mediaId, p);
      p.catch(() => this.mediaCache.delete(a.mediaId));
    }
    return p;
  }

  async editMessage(m: Message, text: string) {
    if (m.author !== this.account.userId || Date.now() - m.ts > EDIT_WINDOW_MS) throw new Error('Mesajlar yalnızca 15 dakika içinde düzenlenebilir');
    const dest = this.destOf(m.convId);
    const c: Content = { kind: 'edit', id: m.id, dest, text: text.trim(), ts: Date.now() };
    await this.applyMutation(m.convId, this.account.userId, c);
    await this.deliver(dest, c);
  }
  async deleteForEveryone(m: Message) {
    if (m.author !== this.account.userId || Date.now() - m.ts > DELETE_WINDOW_MS) throw new Error('Bu mesaj artık herkesten silinemez');
    const dest = this.destOf(m.convId);
    const c: Content = { kind: 'delete', id: m.id, dest };
    await this.applyMutation(m.convId, this.account.userId, c);
    await this.deliver(dest, c);
  }
  async react(m: Message, emoji: string) {
    const dest = this.destOf(m.convId);
    const c: Content = { kind: 'react', id: m.id, dest, emoji };
    await this.applyMutation(m.convId, this.account.userId, c);
    await this.deliver(dest, c);
  }
  async vote(m: Message, choices: number[]) {
    const dest = this.destOf(m.convId);
    const c: Content = { kind: 'vote', id: m.id, dest, choices };
    await this.applyMutation(m.convId, this.account.userId, c);
    await this.deliver(dest, c);
  }
  async deleteForMe(m: Message) {
    await this.deleteLocal(m.id);
    void this.sendToSelf({ kind: 'conv-sync', convId: m.convId, deletedForMe: [m.id] }).catch(() => {});
  }
  private async deleteLocal(id: string) {
    const m = await this.getMessage(id); if (!m) return;
    await this.vault.delete(msgKey(m)); await this.vault.delete(`mid:${id}`);
    for (const a of m.attachments ?? []) await this.vault.delete(`media:${a.mediaId}`);
    const list = this.messages.get(m.convId);
    if (list) this.messages.set(m.convId, list.filter((x) => x.id !== id));
    await this.refreshConvPreview(m.convId);
  }
  async forward(m: Message, toConv: ConvId) {
    if (m.viewOnce) throw new Error('Tek görüntülemelik mesajlar iletilemez');
    await this.sendMessage(toConv, { text: m.text, attachments: m.attachments, poll: m.poll, forwarded: true });
  }
  async clearConv(convId: ConvId, sync = true) {
    if (sync) void this.sendToSelf({ kind: 'conv-sync', convId, cleared: true }).catch(() => {});
    for (const m of await this.loadMessages(convId)) { await this.vault.delete(msgKey(m)); await this.vault.delete(`mid:${m.id}`); }
    this.messages.set(convId, []);
    await this.refreshConvPreview(convId);
  }
  async deleteConv(convId: ConvId, sync = true) {
    if (sync) void this.sendToSelf({ kind: 'conv-sync', convId, deleted: true }).catch(() => {});
    await this.clearConv(convId, false);
    this.convs.delete(convId); await this.vault.delete(`conv:${convId}`);
    this.emit();
  }

  private lastTypingSent = 0;
  sendTyping(convId: ConvId, on: boolean) {
    if (!this.settings.typingIndicators) return;
    const now = Date.now();
    if (on && now - this.lastTypingSent < 3000) return;
    this.lastTypingSent = on ? now : 0;
    const conv = this.convs.get(convId); if (!conv || conv.left) return;
    void this.deliver(this.destOf(convId), { kind: 'typing', dest: this.destOf(convId), on }, { online: true, sync: false }).catch(() => {});
  }
  private clearTyping(convId: ConvId, user: string) { const m = this.typing.get(convId); if (m?.delete(user)) this.emit(); }
  private sweepTyping() {
    let changed = false; const now = Date.now();
    for (const m of this.typing.values()) for (const [u, t] of m) if (t < now) { m.delete(u); changed = true; }
    if (changed) this.emit();
  }

  isMuted(c: Conversation) { return !!c.muted && (!c.mutedUntil || c.mutedUntil > Date.now()); }
  async setConvFlags(convId: ConvId, flags: { pinned?: boolean; archived?: boolean; muted?: boolean; mutedUntil?: number; markedUnread?: boolean; locked?: boolean }) {
    const conv = this.convs.get(convId); if (!conv) return;
    if (flags.pinned && !conv.pinned && [...this.convs.values()].filter((x) => x.pinned && !x.archived).length >= 5) throw new Error('En fazla 5 sohbet sabitlenebilir');
    if (flags.muted === false) flags.mutedUntil = undefined;
    if (flags.archived || flags.locked) flags.pinned = false;
    Object.assign(conv, flags); if (flags.muted === false) delete conv.mutedUntil; await this.saveConv(conv);
    void this.sendToSelf({ kind: 'conv-sync', convId, ...flags }).catch(() => {});
  }
  async saveDraft(convId: ConvId, draft: string) {
    if (this.vault.locked) return;
    const conv = this.convs.get(convId); if (!conv || conv.draft === draft) return;
    conv.draft = draft || undefined; await this.vault.put(`conv:${convId}`, conv);
  }

  async setTimer(convId: ConvId, seconds: number) {
    const dest = this.destOf(convId);
    const c: Content = { kind: 'timer', dest, seconds };
    await this.handleContent(this.account.userId, this.account.deviceId, c);
    await this.deliver(dest, c);
  }

  async createGroup(name: string, usernames: string[]): Promise<ConvId> {
    const members = [this.account.userId];
    for (const u of usernames) {
      const r = await this.api.get(`/v1/users/by-username/${encodeURIComponent(u.trim().toLowerCase().replace(/^@/, ''))}`);
      if (!members.includes(r.id)) members.push(r.id);
      const ct: Contact = { userId: r.id, username: r.username, displayName: r.displayName, about: r.about, hasAvatar: r.hasAvatar, avatarV: r.avatarV, updated: Date.now() };
      this.contacts.set(r.id, ct); await this.vault.put(`contact:${r.id}`, ct);
    }
    const groupId = randomId();
    const c: Content = { kind: 'group', groupId, name: name.trim().slice(0, 64), members, admins: [this.account.userId], action: 'create' };
    await this.handleContent(this.account.userId, this.account.deviceId, c);
    await this.deliver({ type: 'group', groupId }, c);
    return `g:${groupId}`;
  }
  async updateGroup(convId: ConvId, change: { name?: string; add?: string[]; remove?: string[]; promote?: string; leave?: boolean }) {
    const conv = this.convs.get(convId);
    if (!conv || conv.type !== 'group') return;
    const me = this.account.userId;
    if (!change.leave && !conv.admins?.includes(me)) throw new Error('Yalnızca grup yöneticileri değişiklik yapabilir');
    let members = [...(conv.members ?? [])], admins = [...(conv.admins ?? [])], action = 'update';
    for (const u of change.add ?? []) {
      const r = await this.api.get(`/v1/users/by-username/${encodeURIComponent(u.trim().toLowerCase().replace(/^@/, ''))}`);
      if (!members.includes(r.id)) members.push(r.id);
      action = 'add';
    }
    if (change.remove?.length) { members = members.filter((m) => !change.remove!.includes(m)); action = 'remove'; }
    if (change.promote) { admins.push(change.promote); action = 'promote'; }
    if (change.leave) {
      members = members.filter((m) => m !== me); admins = admins.filter((a) => a !== me); action = 'leave';
      if (!admins.length && members.length) admins = [members[0]];
    }
    admins = [...new Set(admins)].filter((a) => members.includes(a));
    const c: Content = { kind: 'group', groupId: conv.groupId!, name: change.name ?? conv.name ?? 'Grup', members, admins, action };
    const recipientsBefore = conv.members ?? [];
    // Yeni durumu hem eski hem yeni üyelere gönder (çıkarılan kişi de çıkarıldığını öğrenir)
    const all = [...new Set([...recipientsBefore, ...members])].filter((m) => m !== me);
    if (change.leave) {
      // Ayrılırken yönetici olmasak bile ayrılma bildirimi gönderebilmeliyiz: önce kendi durumumuzu güncelle
      for (const r of all) await this.sendContent(r, c).catch(() => {});
      conv.left = true; conv.members = members; conv.admins = admins; await this.saveConv(conv);
      await this.systemMessage(convId, 'Gruptan ayrıldınız', 'group');
      await this.sendToSelf({ kind: 'sent', dest: { type: 'group', groupId: conv.groupId! }, content: c }).catch(() => {});
      return;
    }
    await this.handleContent(me, this.account.deviceId, c);
    for (const r of all) await this.sendContent(r, c).catch(() => {});
    await this.sendToSelf({ kind: 'sent', dest: { type: 'group', groupId: conv.groupId! }, content: c }).catch(() => {});
  }

  async setBlocked(userId: string, blocked: boolean) {
    if (blocked) await this.api.put(`/v1/blocks/${userId}`); else await this.api.del(`/v1/blocks/${userId}`);
    if (blocked) this.blocked.add(userId); else this.blocked.delete(userId);
    const c = this.contacts.get(userId); if (c) { c.blocked = blocked; await this.vault.put(`contact:${userId}`, c); }
    this.emit();
  }
  /** message yalnızca kullanıcı açıkça eklerse gönderilir */
  async report(userId: string, reason: ReportReason, extra: { message?: string; note?: string } = {}) {
    await this.api.post('/v1/reports', { userId, reason, message: extra.message?.slice(0, 4000) || undefined, note: extra.note?.trim() || undefined });
  }

  async updateSettings(patch: Partial<Settings>) {
    this.settings = { ...this.settings, ...patch };
    await this.vault.put('settings', this.settings); this.emit();
  }
  async setStayUnlocked(on: boolean) { await this.vault.remember(on); await this.updateSettings({ stayUnlocked: on }); }
  async setFolders(folders: Folder[]) { await this.updateSettings({ folders }); void this.sendToSelf({ kind: 'folders-sync', folders }).catch(() => {}); }

  // ---------------- depolama ----------------
  /** Sohbet başına bu cihazda saklanan medya */
  async storageUsage() {
    const sizes = await this.vault.sizes('media:'), seen = new Set<string>();
    const byConv: { conv: Conversation; bytes: number; items: { m: Message; a: Attachment; bytes: number }[] }[] = [];
    for (const conv of this.convs.values()) {
      const items: { m: Message; a: Attachment; bytes: number }[] = [];
      for (const m of await this.loadMessages(conv.id)) for (const a of m.attachments ?? []) {
        const n = sizes.get(`media:${a.mediaId}`); if (n && !seen.has(a.mediaId)) { seen.add(a.mediaId); items.push({ m, a, bytes: n }); }
      }
      if (items.length) byConv.push({ conv, items: items.sort((x, y) => y.bytes - x.bytes), bytes: items.reduce((x, y) => x + y.bytes, 0) });
    }
    let text = 0; for (const n of (await this.vault.sizes('msg:')).values()) text += n;
    const media = [...sizes.values()].reduce((a, b) => a + b, 0);
    return { byConv: byConv.sort((a, b) => b.bytes - a.bytes), media, text };
  }
  async dropMedia(ids: string[]) { for (const id of ids) { await this.vault.delete(`media:${id}`); this.mediaCache.delete(id); } this.emit(); }

  // ---------------- yeni cihaza geçmiş aktarımı ----------------
  // Mesajlar bu cihazda sıkıştırılıp rastgele anahtarla şifrelenir; anahtar yalnızca kendi cihazlarıma Signal kanalından gider.
  // Sunucu şifreli parçayı en fazla 1 gün tutar.
  async sendHistory() {
    const rows = (await this.vault.list<Message>('msg:')).map((r) => r.value)
      .filter((m) => !m.viewOnce && m.status !== 'sending' && m.status !== 'failed' && (!m.expiresAt || m.expiresAt > Date.now())).sort((a, b) => b.ts - a.ts);
    const chunks: string[] = []; let cur: string[] = [], size = 0, total = 0;
    for (const m of rows) {
      const j = JSON.stringify(m); total += j.length; if (total > HISTORY_MAX) break;
      if (size + j.length > HISTORY_CHUNK && cur.length) { chunks.push(`[${cur.join(',')}]`); cur = []; size = 0; }
      cur.push(j); size += j.length;
    }
    if (cur.length) chunks.push(`[${cur.join(',')}]`);
    for (const [i, c] of chunks.entries()) {
      const { blob, meta } = await encryptMedia(await gzip(c, true));
      const { id } = await this.api.req<{ id: string }>('POST', '/v1/media?ttl=1', undefined, { raw: blob });
      await this.sendToSelf({ kind: 'history', mediaId: id, key: meta.key, digest: meta.digest, part: i, parts: chunks.length });
    }
  }
  private async receiveHistory(c: Extract<Content, { kind: 'history' }>) {
    const raw = await this.api.req<ArrayBuffer>('GET', `/v1/media/${c.mediaId}`, undefined, { binary: true });
    const list = JSON.parse(fromUtf8(new Uint8Array(await gzip(await decryptMedia(raw, c), false)))) as Message[];
    const have = new Set((await this.vault.keys('mid:')).map((k) => k.slice(4)));
    const fresh = list.filter((m) => m?.id && m.convId && !have.has(m.id) && this.convs.has(m.convId));
    for (let i = 0; i < fresh.length; i += 500) await this.vault.putMany(fresh.slice(i, i + 500).flatMap((m) => { (m as any).readSent = true; return [[msgKey(m), m], [`mid:${m.id}`, msgKey(m)]] as [string, unknown][]; }));
    for (const id of new Set(fresh.map((m) => m.convId))) this.messages.delete(id);
    this.allLoaded = false;
    if (this.activeConv) await this.loadMessages(this.activeConv);
    this.emit();
  }

  // ---------------- güvenlik ----------------
  private async identityChanged(userId: string, wasVerified: boolean) {
    const conv = this.convs.get(`d:${userId}`);
    const text = `${this.nameOf(userId)} için güvenlik numarası değişti. Yeni bir cihaz kurmuş veya uygulamayı yeniden yüklemiş olabilir.${wasVerified ? ' Doğrulama kaldırıldı; mesaj göndermeden önce onaylayın.' : ''}`;
    if (conv) { conv.identityAlert = true; await this.saveConv(conv); await this.systemMessage(conv.id, text, 'identity-changed'); }
    for (const g of this.convs.values()) if (g.type === 'group' && g.members?.includes(userId)) await this.systemMessage(g.id, text, 'identity-changed');
  }
  async safetyNumber(userId: string) {
    const rec = await this.store.getIdentity(userId);
    if (!rec) {
      const r = await this.api.get<{ identityKey: string }>(`/v1/users/${userId}`);
      return { number: await P.safetyNumber(this.account.userId, (await this.store.getIdentityKeyPair())!.pubKey, userId, fromB64(r.identityKey).buffer as ArrayBuffer), verified: false };
    }
    const mine = (await this.store.getIdentityKeyPair())!.pubKey;
    return { number: await P.safetyNumber(this.account.userId, mine, userId, rec.key), verified: rec.verified };
  }
  async setVerified(userId: string, v: boolean) {
    await this.store.setVerified(userId, v);
    const conv = this.convs.get(`d:${userId}`);
    if (conv) { conv.identityAlert = false; await this.saveConv(conv); }
    await this.systemMessage(`d:${userId}`, v ? `${this.nameOf(userId)} doğrulandı olarak işaretlendi` : `${this.nameOf(userId)} için doğrulama kaldırıldı`, 'info');
  }
  /** Değişen kimliği kabul et (doğrulanmamış olarak işaretle) ve başarısız mesajları yeniden gönder */
  async acceptIdentity(userId: string) {
    await this.store.setVerified(userId, false);
    const conv = this.convs.get(`d:${userId}`);
    if (conv) { conv.identityAlert = false; await this.saveConv(conv); for (const m of await this.loadMessages(conv.id)) if (m.status === 'failed' && m.failReason === 'identity') await this.retry(m); }
  }

  // ---------------- kaybolan mesajlar ----------------
  private async sweepExpired() {
    const now = Date.now();
    for (const st of [...this.statuses.values()]) if (st.expiresAt <= now) await this.removeStatus(st.id);
    for (const list of this.messages.values()) for (const m of [...list]) if (m.expiresAt && m.expiresAt < now) await this.deleteLocal(m.id);
    // Yüklenmemiş sohbetler: arada bir tam tarama
    if (now - this.lastFullSweep > 60_000) {
      this.lastFullSweep = now;
      for (const { value } of await this.vault.list<Message>('msg:')) if (value.expiresAt && value.expiresAt < now) await this.deleteLocal(value.id);
    }
  }
  private lastFullSweep = 0;

  // ---------------- sohbet listesi ve mesaj araçları ----------------
  async markAllRead() { for (const c of this.convs.values()) if (c.unread || c.markedUnread) { if (c.markedUnread) await this.setConvFlags(c.id, { markedUnread: false }); await this.markRead(c.id); } }
  async toggleRead(convId: ConvId) {
    const c = this.convs.get(convId); if (!c) return;
    if (c.unread > 0 || c.markedUnread) { if (c.markedUnread) await this.setConvFlags(convId, { markedUnread: false }); await this.markRead(convId); }
    else await this.setConvFlags(convId, { markedUnread: true });
  }
  async star(m: Message, on: boolean) {
    m.starred = on || undefined; await this.updateMessage(m);
    void this.sendToSelf({ kind: 'conv-sync', convId: m.convId, ...(on ? { starred: [m.id] } : { unstarred: [m.id] }) }).catch(() => {});
  }
  async starredMessages(): Promise<Message[]> {
    if (!this.allLoaded) { for (const id of this.convs.keys()) await this.loadMessages(id); this.allLoaded = true; }
    return [...this.messages.values()].flat().filter((m) => m.starred && !m.deleted && !this.convs.get(m.convId)?.locked).sort((a, b) => b.ts - a.ts);
  }
  /** Mesajı sohbette herkes için sabitle (Telegram/WhatsApp) */
  async pinMessage(m: Message, on: boolean) {
    const dest = this.destOf(m.convId);
    const c: Content = { kind: 'pin', dest, id: m.id, on };
    await this.handleContent(this.account.userId, this.account.deviceId, c);
    await this.deliver(dest, c);
  }
  async sharedMedia(convId: ConvId) {
    const list = (await this.loadMessages(convId)).filter((m) => !m.deleted && !m.viewOnce);
    const media = list.filter((m) => m.attachments?.some((a) => a.kind === 'image' || a.kind === 'video')).reverse();
    const docs = list.filter((m) => m.attachments?.some((a) => a.kind === 'file')).reverse();
    const links = list.filter((m) => /https?:\/\//.test(m.text ?? '')).reverse();
    return { media, docs, links };
  }
  /** Sohbeti düz metin olarak dışa aktar (medya hariç) */
  async exportChat(convId: ConvId): Promise<string> {
    const conv = this.convs.get(convId)!;
    const f = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
    const lines = (await this.loadMessages(convId)).filter((m) => !m.deleted).map((m) =>
      `[${f.format(m.ts)}] ${m.system ? '' : `${m.author === this.account.userId ? this.account.displayName : this.nameOf(m.author)}: `}${m.system ? m.system.text : m.text && !m.attachments?.length ? m.text : this.previewOf(m)}`);
    const title = this.titleOf(conv);
    return `Nexora sohbet dışa aktarımı — ${title}\nOluşturma: ${f.format(Date.now())}\n\n${lines.join('\n')}\n`;
  }

  // ---------------- aramalar ----------------
  async sendSignal(userId: string, c: Content, push?: PushHint) { await this.sendContent(userId, c, false, push); }
  async sendSignalToSelf(c: Content) { await this.sendToSelf(c).catch(() => {}); }
  async logCall(peer: string, info: { video: boolean; outgoing: boolean; missed?: boolean; seconds?: number; note?: string }) {
    const convId = `d:${peer}`;
    if (!this.convs.has(convId)) return;
    const kind = info.video ? 'Görüntülü arama' : 'Sesli arama';
    const dur = info.seconds ? ` · ${Math.floor(info.seconds / 60)}:${String(info.seconds % 60).padStart(2, '0')}` : '';
    const text = info.missed ? (info.outgoing ? `${kind} · yanıtlanmadı` : `Cevapsız ${kind.toLocaleLowerCase('tr')}`) : info.note ? `${kind} · ${info.note}` : `${info.outgoing ? 'Giden' : 'Gelen'} ${kind.toLocaleLowerCase('tr')}${dur}`;
    await this.saveMessage({ id: randomId(), convId, author: 'system', ts: Date.now(), system: { kind: 'call', text, missed: info.missed && !info.outgoing, video: info.video } }, false);
    if (info.missed && !info.outgoing) { const conv = this.convs.get(convId)!; if (this.activeConv !== convId) { conv.unread++; await this.saveConv(conv); } }
  }

  // ---------------- tek görüntülemelik ----------------
  async sendViewOnce(convId: ConvId, att: Attachment) {
    return this.sendMessage(convId, { attachments: [{ ...att, thumb: undefined }], viewOnce: true });
  }
  /** Alıcı tarafında tek seferlik aç: medya diske yazılmaz, yalnızca bellekte çözülür */
  async openViewOnce(m: Message): Promise<Blob> {
    if (!m.viewOnce || m.opened || m.author === this.account.userId) throw new Error('Bu medya artık açılamaz');
    const a = m.attachments?.[0]; if (!a?.key) throw new Error('Bu medya artık açılamaz');
    return this.fetchAttachment(a, { noCache: true });
  }
  /** Görüntüleme bitti: anahtarı kalıcı olarak sil, gönderene ve kendi cihazlarıma bildir */
  async finishViewOnce(m: Message) {
    await this.sealViewOnce(m);
    void this.sendContent(m.author, { kind: 'opened', id: m.id }).catch(() => {});
    void this.sendToSelf({ kind: 'opened', id: m.id }).catch(() => {});
  }
  private async sealViewOnce(m: Message) {
    const fresh = (await this.getMessage(m.id)) ?? m;
    fresh.opened = Date.now();
    fresh.attachments = fresh.attachments?.map((a) => ({ kind: a.kind, mime: a.mime, name: '', size: 0, mediaId: a.mediaId, key: '', digest: '' }));
    for (const a of m.attachments ?? []) { this.mediaCache.delete(a.mediaId); await this.vault.delete(`media:${a.mediaId}`); }
    await this.updateMessage(fresh);
    await this.refreshConvPreview(fresh.convId);
  }

  // ---------------- durumlar ----------------
  private async saveStatus(st: Status) { this.statuses.set(st.id, st); await this.vault.put(`status:${st.id}`, st); this.emit(); }
  private async removeStatus(id: string) {
    const st = this.statuses.get(id);
    this.statuses.delete(id); await this.vault.delete(`status:${id}`);
    if (st?.attachment) { await this.vault.delete(`media:${st.attachment.mediaId}`); this.mediaCache.delete(st.attachment.mediaId); }
    this.emit();
  }
  /** Durumun gideceği kişiler: birebir sohbetim olan, engellenmemiş kişiler + gizlilik ayarı */
  statusAudience(): string[] {
    const p = this.settings.statusPrivacy ?? { mode: 'contacts', list: [] };
    const all = [...this.convs.values()].filter((c) => c.type === 'direct' && c.peer && !c.request && !this.isSelf(c) && !this.blocked.has(c.peer)).map((c) => c.peer!);
    if (p.mode === 'only') return all.filter((u) => p.list.includes(u));
    if (p.mode === 'except') return all.filter((u) => !p.list.includes(u));
    return all;
  }
  async postStatus(input: { text?: string; bg?: number; attachment?: Attachment; caption?: string }) {
    if (!input.text?.trim() && !input.attachment) return;
    const c: Extract<Content, { kind: 'status' }> = { kind: 'status', id: randomId(), ts: Date.now(), text: input.text?.trim() || undefined, bg: input.bg, attachment: input.attachment, caption: input.caption?.trim() || undefined };
    await this.saveStatus({ id: c.id, author: this.account.userId, ts: c.ts, expiresAt: c.ts + STATUS_TTL_MS, text: c.text, bg: c.bg, attachment: c.attachment, caption: c.caption, viewers: {} });
    await this.fanOut(this.statusAudience(), c);
    void this.sendToSelf(c).catch(() => {});
    return c.id;
  }
  async deleteStatus(id: string) {
    const st = this.statuses.get(id); if (!st || st.author !== this.account.userId) return;
    await this.removeStatus(id);
    const c: Content = { kind: 'status-delete', id };
    await this.fanOut(this.statusAudience(), c);
    void this.sendToSelf(c).catch(() => {});
  }
  /** Bir durumu gördüğümü işaretle; okundu bilgisi açıksa sahibine bildir */
  async markStatusSeen(id: string) {
    const st = this.statuses.get(id); if (!st || st.seen || st.author === this.account.userId) return;
    st.seen = true; await this.saveStatus(st);
    if (this.settings.readReceipts) void this.sendContent(st.author, { kind: 'status-view', id }).catch(() => {});
  }
  private async fanOut(users: string[], c: Content) {
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(6, users.length) }, async () => { while (i < users.length) { const u = users[i++]; await this.sendContent(u, c).catch(() => {}); } }));
  }
  /** Durum listesi: yazar başına gruplanmış, en yeniden eskiye */
  statusGroups() {
    const by = new Map<string, Status[]>();
    for (const st of this.statuses.values()) { if (st.expiresAt <= Date.now() || this.blocked.has(st.author)) continue; by.set(st.author, [...(by.get(st.author) ?? []), st]); }
    const groups = [...by.entries()].map(([author, list]) => {
      list.sort((a, b) => a.ts - b.ts);
      return { author, list, last: list[list.length - 1].ts, unseen: list.filter((x) => !x.seen).length };
    });
    const mine = groups.find((g) => g.author === this.account.userId);
    const others = groups.filter((g) => g.author !== this.account.userId).sort((a, b) => b.last - a.last);
    return { mine, recent: others.filter((g) => g.unseen > 0), seen: others.filter((g) => g.unseen === 0) };
  }
  /** Bir duruma yanıt: kişiyle birebir sohbette, durumu alıntılayan mesaj olarak gider */
  async replyToStatus(st: Status, text: string) {
    const convId = `d:${st.author}`;
    if (!this.convs.has(convId)) return;
    const what = st.attachment ? (st.attachment.kind === 'video' ? '🎥 Video' : '📷 Fotoğraf') + (st.caption ? ` · ${st.caption}` : '') : st.text ?? '';
    await this.sendMessage(convId, { text, replyRef: { id: `status:${st.id}`, author: st.author, preview: `Durum · ${what}`.slice(0, 120) } });
  }
  async uploadStatusMedia(file: Blob, info: Omit<Attachment, 'mediaId' | 'key' | 'digest' | 'size'>) { return this.uploadAttachment(file, info, 1); }

  private allLoaded = false;
  // ---------------- arama ----------------
  async search(q: string, convId?: ConvId): Promise<Message[]> {
    const needle = q.trim().toLocaleLowerCase('tr');
    if (needle.length < 2) return [];
    if (!convId && !this.allLoaded) { for (const id of this.convs.keys()) await this.loadMessages(id); this.allLoaded = true; }
    const all = convId ? await this.loadMessages(convId) : [...this.messages.entries()].filter(([id]) => { const c = this.convs.get(id); return c && !c.locked && !c.request; }).flatMap(([, l]) => l);
    return all.filter((m) => !m.deleted && !m.system && (m.text?.toLocaleLowerCase('tr').includes(needle) || m.poll?.q.toLocaleLowerCase('tr').includes(needle) || m.attachments?.some((a) => a.name.toLocaleLowerCase('tr').includes(needle))))
      .sort((a, b) => b.ts - a.ts).slice(0, 200);
  }

  // ---------------- yedek ----------------
  async exportEntries() {
    // Signal oturum/anahtar durumu yedeğe ALINMAZ (ratchet durumunun kopyalanması güvenli değildir)
    return (await this.vault.dumpAll()).filter(([k]) => !k.startsWith('sig:') && !k.startsWith('out:') && k !== 'acct');
  }
  async importEntries(entries: [string, unknown][]) {
    for (const [k, v] of entries) if (/^(msg|mid|conv|contact|media):/.test(k) || k === 'settings') await this.vault.put(k, v);
    this.messages.clear(); await this.load();
  }
}

export type ReportReason = 'spam' | 'abuse' | 'sexual' | 'child_safety' | 'impersonation' | 'illegal' | 'other';
export function cleanPoll(p?: Poll): Poll | undefined {
  if (!p || typeof p.q !== 'string' || !Array.isArray(p.options)) return undefined;
  const q = p.q.trim().slice(0, 300), options = p.options.map((o) => String(o).trim().slice(0, 120)).filter(Boolean).slice(0, 12);
  return q && options.length >= 2 ? { q, options, multi: p.multi || undefined } : undefined;
}
async function gzip(data: string | ArrayBuffer, compress: boolean): Promise<ArrayBuffer> {
  const src = new Response(typeof data === 'string' ? (utf8(data) as any) : data).body!;
  return new Response(src.pipeThrough(compress ? new CompressionStream('gzip') : (new DecompressionStream('gzip') as any))).arrayBuffer();
}
function rank(s?: string) { return s === 'read' ? 4 : s === 'delivered' ? 3 : s === 'sent' ? 2 : 1; }
export function timerLabel(s: number) {
  if (!s) return 'kapattı';
  const map: Record<number, string> = { 300: '5 dakika', 3600: '1 saat', 86400: '24 saat', 604800: '7 gün', 7776000: '90 gün' };
  return `${map[s] ?? `${s} saniye`} olarak ayarladı`;
}
function groupActionText(action: string, who: string) {
  return ({ create: `${who} grubu oluşturdu`, add: `${who} gruba üye ekledi`, remove: `${who} gruptan üye çıkardı`, promote: `${who} bir üyeyi yönetici yaptı`, leave: `${who} gruptan ayrıldı` } as Record<string, string>)[action] ?? `${who} grup bilgilerini güncelledi`;
}
const SAFE_MIME = /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm|quicktime)|audio\/(webm|ogg|mpeg|mp4|wav|aac)|application\/pdf|text\/plain)$/;
/** Tarayıcıda çalıştırılabilecek türleri (HTML, SVG...) zararsız ikili türe indir */
export function safeMime(m: string) { const base = (m || '').split(';')[0].trim().toLowerCase(); return SAFE_MIME.test(base) ? m : 'application/octet-stream'; }
