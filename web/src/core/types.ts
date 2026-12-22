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

export type MsgStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface Message {
  id: string; convId: ConvId; author: string; ts: number;
  text?: string; attachments?: Attachment[]; replyTo?: ReplyRef; forwarded?: boolean;
  edited?: number; deleted?: boolean; status?: MsgStatus; failReason?: string;
  expiresAt?: number; expiresIn?: number;
  system?: { kind: 'identity-changed' | 'timer' | 'group' | 'info'; text: string };
  receipts?: Record<string, 'delivered' | 'read'>; // grup: üye -> durum
  reactions?: Record<string, string>;              // kullanıcı -> emoji
}

export interface Conversation {
  id: ConvId; type: 'direct' | 'group';
  peer?: string;                                  // direkt sohbette karşı taraf
  groupId?: string; name?: string; members?: string[]; admins?: string[]; left?: boolean;
  pinned?: boolean; archived?: boolean; muted?: boolean;
  unread: number; lastTs: number; lastPreview?: string; lastAuthor?: string;
  timer?: number;                                 // kaybolan mesaj süresi (saniye)
  draft?: string; identityAlert?: boolean;
}

export interface Contact { userId: string; username: string; displayName: string; about: string; hasAvatar: boolean; avatarV?: number; blocked?: boolean; updated: number }

export interface Account { userId: string; deviceId: number; username: string; displayName: string }

export interface Settings {
  readReceipts: boolean; typingIndicators: boolean;
  notifications: boolean; notificationPreview: boolean; sound: boolean;
  autoLockMinutes: number; privacyShield: boolean; enterToSend: boolean;
  defaultTimer: number;
}
export const DEFAULT_SETTINGS: Settings = {
  readReceipts: true, typingIndicators: true, notifications: true, notificationPreview: false, sound: true,
  autoLockMinutes: 15, privacyShield: false, enterToSend: true, defaultTimer: 0,
};

// ---- Şifreli içerik (yalnızca uçtan uca şifreli kanalda taşınır) ----
export type Dest = { type: 'direct'; userId: string } | { type: 'group'; groupId: string };
export type Content =
  | { kind: 'msg'; id: string; ts: number; dest: Dest; text?: string; attachments?: Attachment[]; replyTo?: ReplyRef; forwarded?: boolean; expiresIn?: number }
  | { kind: 'edit'; id: string; dest: Dest; text: string; ts: number }
  | { kind: 'delete'; id: string; dest: Dest }
  | { kind: 'react'; id: string; dest: Dest; emoji: string }
  | { kind: 'receipt'; status: 'delivered' | 'read'; ids: string[] }
  | { kind: 'typing'; dest: Dest; on: boolean }
  | { kind: 'group'; groupId: string; name: string; members: string[]; admins: string[]; action: string }
  | { kind: 'timer'; dest: Dest; seconds: number }
  | { kind: 'sent'; dest: Dest; content: Content }                    // kendi diğer cihazlarıma kopya
  | { kind: 'read-sync'; convId: ConvId; upTo: number }
  | { kind: 'conv-sync'; convId: ConvId; pinned?: boolean; archived?: boolean; muted?: boolean; deletedForMe?: string[] }
  | { kind: 'sync-request' }
  | { kind: 'sync-state'; contacts: Contact[]; convs: Conversation[] };
