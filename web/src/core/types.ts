export type ConvId = string; // "d:<userId>" | "g:<groupId>"

export interface Attachment {
  mediaId: string; key: string; digest: string;
  mime: string; name: string; size: number;
  kind: 'image' | 'video' | 'audio' | 'file';
  width?: number; height?: number; duration?: number;
  thumb?: string; // küçük önizleme (data URL, mesajın içinde şifreli taşınır)
  waveform?: number[]; // sesli mesaj dalga formu (0-31 arası 48 değer)
}

export interface ReplyRef { id: string; author: string; preview: string }

export interface Poll { q: string; options: string[]; multi?: boolean }

export type MsgStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface Message {
  id: string; convId: ConvId; author: string; ts: number;
  text?: string; attachments?: Attachment[]; replyTo?: ReplyRef; forwarded?: boolean;
  edited?: number; deleted?: boolean; status?: MsgStatus; failReason?: string;
  viewOnce?: boolean; opened?: number;          // tek görüntülemelik medya: açılma zamanı
  expiresAt?: number; expiresIn?: number;
  system?: { kind: 'identity-changed' | 'timer' | 'group' | 'info' | 'call'; text: string; missed?: boolean; video?: boolean };
  receipts?: Record<string, 'delivered' | 'read'>; // grup: üye -> durum
  reactions?: Record<string, string>;              // kullanıcı -> emoji
  poll?: Poll; votes?: Record<string, number[]>;   // anket: kullanıcı -> seçenek sıraları
  mentions?: string[];                             // bahsedilen kullanıcı adları (grup)
  silent?: boolean;                                // sessiz gönderildi
  starred?: boolean;                               // yıldızlı (yalnızca benim cihazlarımda)
  receiptAt?: Record<string, { delivered?: number; read?: number }>; // ileti bilgisi: kişi -> zamanlar
}

export interface Conversation {
  id: ConvId; type: 'direct' | 'group';
  peer?: string;                                  // direkt sohbette karşı taraf
  groupId?: string; name?: string; members?: string[]; admins?: string[]; left?: boolean;
  pinned?: boolean; archived?: boolean; muted?: boolean;
  mutedUntil?: number;                            // sessize alma bitişi (yoksa: her zaman)
  markedUnread?: boolean;                         // 'okunmadı olarak işaretle'
  pinnedMsg?: string;                             // sohbette sabitlenmiş mesaj (herkes için)
  unread: number; lastTs: number; lastPreview?: string; lastAuthor?: string;
  timer?: number;                                 // kaybolan mesaj süresi (saniye)
  draft?: string; identityAlert?: boolean;
  request?: boolean;                              // tanımadığım birinden: kabul edilene kadar mesaj isteği
  locked?: boolean;                               // kilitli sohbet: parola ile açılır, bildirimde adı görünmez
  mentioned?: boolean;                            // okunmamış mesajlarda benden bahsedildi
}

export interface Contact { userId: string; username: string; displayName: string; about: string; hasAvatar: boolean; avatarV?: number; blocked?: boolean; updated: number }

export interface Account { userId: string; deviceId: number; username: string; displayName: string }

/** Durum (hikâye): 24 saat sonra kaybolur, kişilere uçtan uca şifreli dağıtılır */
export interface Status {
  id: string; author: string; ts: number; expiresAt: number;
  text?: string; bg?: number; attachment?: Attachment; caption?: string;
  viewers?: Record<string, number>;   // yalnızca kendi durumlarımda: kim, ne zaman
  seen?: boolean;                     // başkalarının durumunda: gördüm mü
}
export type StatusPrivacy = { mode: 'contacts' | 'except' | 'only'; list: string[] };
export const STATUS_BG = ['#0F766E', '#1D4ED8', '#7C3AED', '#BE185D', '#B45309', '#15803D', '#334155', '#9F1239'];

export interface Folder { id: string; name: string; convs: ConvId[] }
export const WALLPAPERS = ['pattern', 'plain', 'forest', 'ocean', 'dusk', 'ember'] as const;
export type Wallpaper = (typeof WALLPAPERS)[number];

export interface Settings {
  readReceipts: boolean; typingIndicators: boolean;
  notifications: boolean; notificationPreview: boolean; sound: boolean;
  autoLockMinutes: number; privacyShield: boolean; enterToSend: boolean;
  defaultTimer: number;
  statusPrivacy: StatusPrivacy;
  messageRequests: boolean;            // tanımadıklarım mesaj isteği olarak gelsin
  stayUnlocked: boolean;               // bu cihazda parola sormadan aç
  hideStatus: boolean;
  textSize: number; wallpaper: Wallpaper;
  folders: Folder[];
  pushPromptDismissed?: boolean;
}
export const DEFAULT_SETTINGS: Settings = {
  readReceipts: true, typingIndicators: true, notifications: true, notificationPreview: false, sound: true,
  autoLockMinutes: 15, privacyShield: false, enterToSend: true, defaultTimer: 0, statusPrivacy: { mode: 'contacts', list: [] },
  messageRequests: true, stayUnlocked: false, hideStatus: false, textSize: 15, wallpaper: 'pattern', folders: [],
};

// ---- Şifreli içerik (yalnızca uçtan uca şifreli kanalda taşınır) ----
export type Dest = { type: 'direct'; userId: string } | { type: 'group'; groupId: string };
export type Content =
  | { kind: 'msg'; id: string; ts: number; dest: Dest; text?: string; attachments?: Attachment[]; replyTo?: ReplyRef; forwarded?: boolean; expiresIn?: number; viewOnce?: boolean; poll?: Poll; mentions?: string[]; silent?: boolean }
  | { kind: 'vote'; id: string; dest: Dest; choices: number[] }
  | { kind: 'folders-sync'; folders: Folder[] }
  | { kind: 'history'; mediaId: string; key: string; digest: string; part: number; parts: number }   // yeni bağlanan cihaza geçmiş aktarımı
  | { kind: 'opened'; id: string }
  | { kind: 'call-offer'; callId: string; ts: number; video: boolean; sdp: string }
  | { kind: 'call-answer'; callId: string; sdp: string }
  | { kind: 'call-end'; callId: string; reason: 'reject' | 'end' | 'busy' | 'cancel' | 'elsewhere' | 'timeout' | 'failed' }
  | { kind: 'edit'; id: string; dest: Dest; text: string; ts: number }
  | { kind: 'delete'; id: string; dest: Dest }
  | { kind: 'react'; id: string; dest: Dest; emoji: string }
  | { kind: 'receipt'; status: 'delivered' | 'read'; ids: string[] }
  | { kind: 'typing'; dest: Dest; on: boolean }
  | { kind: 'group'; groupId: string; name: string; members: string[]; admins: string[]; action: string }
  | { kind: 'timer'; dest: Dest; seconds: number }
  | { kind: 'sent'; dest: Dest; content: Content }                    // kendi diğer cihazlarıma kopya
  | { kind: 'read-sync'; convId: ConvId; upTo: number }
  | { kind: 'conv-sync'; convId: ConvId; pinned?: boolean; archived?: boolean; muted?: boolean; mutedUntil?: number; markedUnread?: boolean; deletedForMe?: string[]; starred?: string[]; unstarred?: string[]; cleared?: boolean; deleted?: boolean; request?: boolean; locked?: boolean }
  | { kind: 'pin'; dest: Dest; id: string; on: boolean }
  | { kind: 'sync-request' }
  | { kind: 'sync-state'; contacts: Contact[]; convs: Conversation[] }
  | { kind: 'status'; id: string; ts: number; text?: string; bg?: number; attachment?: Attachment; caption?: string }
  | { kind: 'status-view'; id: string }
  | { kind: 'status-delete'; id: string };
