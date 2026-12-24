import { useEffect, useRef, useState } from 'react';
import { useEngine } from '../useEngine';
import type { Attachment, ConvId, Message } from '../../core/types';
import { IcClose, IcEdit, IcFile, IcImage, IcMic, IcPlus, IcSend, IcSmile, IcTrash } from './icons';
import { duration } from '../format';
import { toast, toastError } from '../toast';
import { authorColor } from './Bubble';
import { PollComposer } from './Poll';
import { Avatar } from './Avatar';
import { StickerPicker } from './Stickers';
import { ScheduleDialog, ScheduledBar, whenLabel } from './Schedule';

const EMOJI: [string, string][] = [
  ['Sık kullanılan', '😂 ❤️ 👍 🙏 😍 😭 😊 🔥 🥰 😅 👏 🎉 😘 🤣 😁 🙈'],
  ['Yüzler', '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬'],
  ['Eller', '👋 🤚 ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 💪'],
  ['Kalpler', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝'],
  ['Nesneler', '🎉 🎊 🎂 🎁 🏆 ⚽ 🏀 ☕ 🍕 🍔 🍟 🍩 🍫 🍎 🌹 🌸 ☀️ 🌙 ⭐ ⚡ 🔥 💧 🌈 📷 🎵 🎧 📱 💻 ⌚ 🔑 🔒 💡 📌 ✏️ 📎 ✅ ❌ ⚠️ 💯 🚀 ✈️ 🚗 🏠'],
];

export async function prepareImage(f: File): Promise<{ blob: Blob; width: number; height: number; thumb: string }> {
  const bmp = await createImageBitmap(f);
  const scale = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  // Yeniden kodlama EXIF/konum meta verisini temizler
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.85));
  const t = document.createElement('canvas'); const ts = 32 / Math.max(w, h); t.width = Math.max(1, Math.round(w * ts)); t.height = Math.max(1, Math.round(h * ts));
  t.getContext('2d')!.drawImage(bmp, 0, 0, t.width, t.height);
  bmp.close();
  return { blob, width: w, height: h, thumb: t.toDataURL('image/jpeg', 0.5) };
}

const desktop = () => window.matchMedia('(pointer: fine)').matches;

interface Rec { start: number; mr: MediaRecorder; chunks: Blob[]; levels: number[]; ctx?: AudioContext; timer?: ReturnType<typeof setInterval> }

export function Composer({ convId, reply, editing, onDone }: { convId: ConvId; reply?: Message; editing?: Message; onDone: () => void }) {
  const e = useEngine();
  const conv = e.convs.get(convId)!;
  const [text, setText] = useState(editing?.text ?? conv.draft ?? '');
  const [emoji, setEmoji] = useState(false);
  const [tab, setTab] = useState<'emoji' | 'sticker'>('emoji');
  const [sched, setSched] = useState(false);
  const [attachMenu, setAttachMenu] = useState(false);
  const [busy, setBusy] = useState<string>('');
  const [rec, setRec] = useState<Rec | null>(null);
  const [poll, setPoll] = useState(false);
  const [sendMenu, setSendMenu] = useState(false);
  const lp = useRef<ReturnType<typeof setTimeout>>(undefined); const lpFired = useRef(false);
  const [, tick] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileDoc = useRef<HTMLInputElement>(null);
  const fileMedia = useRef<HTMLInputElement>(null);
  const fileOnce = useRef<HTMLInputElement>(null);
  const textRef = useRef(text); textRef.current = text;

  // Mobilde sohbet açılınca klavye kendiliğinden açılmasın (WhatsApp davranışı); yanıt/düzenlemede odaklan
  useEffect(() => { if (editing) setText(editing.text ?? ''); if (reply || editing || desktop()) ta.current?.focus({ preventScroll: true }); }, [editing, reply]);
  useEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = Math.min(150, el.scrollHeight) + 'px'; } }, [text]);
  useEffect(() => () => { void e.saveDraft(convId, editing ? '' : textRef.current).catch(() => {}); }, [convId]); // eslint-disable-line
  useEffect(() => { if (!rec) return; const t = setInterval(() => tick((x) => x + 1), 250); return () => clearInterval(t); }, [rec]);

  const blocked = conv.peer ? e.blocked.has(conv.peer) : false;
  if (conv.left) return <div className="safe-bottom bg-panel text-center text-[14px] text-muted"><p className="px-4 py-4">Bu gruba artık mesaj gönderemezsiniz çünkü grubun üyesi değilsiniz.</p></div>;
  if (!e.canPost(conv)) return <div className="safe-bottom bg-panel text-center text-[14px] text-muted"><p className="px-4 py-4">Bu kanala yalnızca yöneticiler yazabilir.</p></div>;
  if (blocked) return <div className="safe-bottom bg-panel text-center text-[14px] text-muted"><p className="px-4 py-4">Engellediğiniz kişiye mesaj gönderemezsiniz. <button className="text-accent" onClick={() => void e.setBlocked(conv.peer!, false)}>Engeli kaldır</button></p></div>;

  // @bahsetme önerileri (yalnızca gruplarda)
  const members = conv.type === 'group' ? (conv.members ?? []).filter((u) => u !== e.account.userId).map((u) => e.contacts.get(u)).filter((c) => !!c?.username) : [];
  const at = conv.type === 'group' ? /(?:^|\s)@([\w.çğıöşü]*)$/i.exec(text) : null;
  const sugg = at ? members.filter((c) => c!.username.startsWith(at[1].toLowerCase()) || c!.displayName.toLocaleLowerCase('tr').startsWith(at[1].toLocaleLowerCase('tr'))).slice(0, 5) : [];
  const mention = (u: string) => { setText((t) => t.replace(/@[\w.çğıöşü]*$/i, `@${u} `)); ta.current?.focus({ preventScroll: true }); };

  const findMentions = (t: string) => members.map((c) => c!.username).filter((u) => new RegExp(`(^|[^\\w.])@${u.replace(/\./g, '\\.')}(?![\\w])`, 'i').test(t));
  const schedule = async (at: number) => {
    setSched(false); const t = text.trim(); if (!t) return;
    try { setText(''); await e.scheduleMessage(convId, { text: t, mentions: findMentions(t), replyTo: reply }, at); onDone(); toast(`${whenLabel(at)} için zamanlandı`); } catch (x) { setText(t); toastError(x); }
  };
  const send = async (silent = false) => {
    setSendMenu(false);
    const t = text.trim(); if (!t) return;
    const mentions = findMentions(t);
    try {
      setText('');
      if (editing) await e.editMessage(editing, t);
      else { e.sendTyping(convId, false); const p = e.sendMessage(convId, { text: t, replyTo: reply, mentions, silent }); onDone(); await p; }
      onDone();
      if (!desktop()) ta.current?.focus({ preventScroll: true }); // klavye açık kalsın
    } catch (x) { setText(t); toastError(x); }
  };

  const attach = async (files: FileList | null) => {
    setAttachMenu(false);
    if (!files?.length) return;
    const atts: Attachment[] = [];
    const list = Array.from(files).slice(0, 10);
    try {
      for (const [i, f] of list.entries()) {
        setBusy(list.length > 1 ? `Gönderiliyor ${i + 1}/${list.length}` : 'Gönderiliyor…');
        const p = f.type.startsWith('image/') && f.type !== 'image/gif' ? await prepareImage(f).catch(() => null) : null;
        if (p) atts.push(await e.uploadAttachment(p.blob, { mime: 'image/jpeg', name: f.name.replace(/\.\w+$/, '') + '.jpg', kind: 'image', width: p.width, height: p.height, thumb: p.thumb }));
        else {
          const kind = f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : f.type === 'image/gif' ? 'image' : 'file';
          atts.push(await e.uploadAttachment(f, { mime: f.type || 'application/octet-stream', name: f.name.slice(0, 200), kind }));
        }
      }
      await e.sendMessage(convId, { attachments: atts, text: text.trim() || undefined, replyTo: reply });
      setText(''); onDone();
    } catch (x) { toastError(x); }
    finally { setBusy(''); if (fileDoc.current) fileDoc.current.value = ''; if (fileMedia.current) fileMedia.current.value = ''; }
  };

  // Tek görüntülemelik: alıcı bir kez açar; medya cihazlarda saklanmaz, sunucuda en fazla 14 gün şifreli durur
  const sendOnce = async (f?: File) => {
    setAttachMenu(false);
    if (!f) return;
    setBusy('Gönderiliyor…');
    try {
      const p = f.type.startsWith('image/') && f.type !== 'image/gif' ? await prepareImage(f).catch(() => null) : null;
      const att = p
        ? await e.uploadAttachment(p.blob, { mime: 'image/jpeg', name: 'foto.jpg', kind: 'image', width: p.width, height: p.height }, 14, true)
        : await e.uploadAttachment(f, { mime: f.type || 'application/octet-stream', name: 'video', kind: f.type.startsWith('video/') ? 'video' : 'image' }, 14, true);
      await e.sendViewOnce(convId, att); onDone();
    } catch (x) { toastError(x); } finally { setBusy(''); if (fileOnce.current) fileOnce.current.value = ''; }
  };

  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
      const r: Rec = { start: Date.now(), mr, chunks: [], levels: [] };
      mr.ondataavailable = (ev) => r.chunks.push(ev.data);
      // Gerçek dalga formu: kayıt sırasında ses seviyesini ölç
      try {
        const ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(an);
        const buf = new Uint8Array(an.fftSize);
        r.ctx = ctx;
        r.timer = setInterval(() => { an.getByteTimeDomainData(buf); let s = 0; for (const x of buf) s += ((x - 128) / 128) ** 2; r.levels.push(Math.sqrt(s / buf.length)); }, 80);
      } catch { /* dalga formu olmadan devam */ }
      mr.start(250);
      navigator.vibrate?.(15);
      setRec(r);
    } catch { toast('Mikrofona erişilemedi. Tarayıcı izinlerini kontrol edin.', 'error'); }
  };
  const stopRec = async (sendIt: boolean) => {
    if (!rec) return;
    const r = rec; setRec(null);
    clearInterval(r.timer); void r.ctx?.close();
    await new Promise<void>((res) => { r.mr.onstop = () => res(); r.mr.stop(); });
    r.mr.stream.getTracks().forEach((t) => t.stop());
    const dur = (Date.now() - r.start) / 1000;
    if (!sendIt) return;
    if (dur < 0.8) return toast('Kaydetmek için mikrofona basın ve konuşun');
    const n = 48, lv = r.levels.length ? r.levels : [0];
    const peak = Math.max(...lv, 0.01);
    const waveform = Array.from({ length: n }, (_, i) => {
      const s = lv.slice(Math.floor((i * lv.length) / n), Math.max(Math.floor(((i + 1) * lv.length) / n), Math.floor((i * lv.length) / n) + 1));
      return Math.round((Math.max(...s) / peak) * 31);
    });
    setBusy('Sesli mesaj gönderiliyor…');
    try {
      const type = (r.mr.mimeType || 'audio/webm').split(';')[0];
      const att = await e.uploadAttachment(new Blob(r.chunks, { type }), { mime: type, name: `sesli-mesaj.${type.split('/')[1]}`, kind: 'audio', duration: Math.round(dur), waveform });
      await e.sendMessage(convId, { attachments: [att], replyTo: reply }); onDone();
    } catch (x) { toastError(x); } finally { setBusy(''); }
  };

  const ctxMsg = editing ?? reply;
  return (
    <div className="safe-bottom relative bg-panel">
      {ctxMsg && (
        <div className="anim-fade flex items-center gap-2 px-3 pt-2">
          <div className="flex min-w-0 flex-1 overflow-hidden rounded-lg bg-card">
            <span className="w-1 shrink-0" style={{ background: editing ? '#22C55E' : authorColor(reply!.author) }} />
            <div className="min-w-0 px-3 py-2">
              <div className="flex items-center gap-1.5 text-[13px] font-medium" style={{ color: editing ? '#22C55E' : authorColor(reply!.author) }}>{editing ? <><IcEdit size={13} /> Mesajı düzenle</> : reply!.author === e.account.userId ? 'Siz' : e.nameOf(reply!.author)}</div>
              <div className="truncate text-[13px] text-muted">{e.previewOf(ctxMsg)}</div>
            </div>
          </div>
          <button className="icon-btn h-9 w-9" aria-label="İptal" onClick={() => { if (editing) setText(''); onDone(); }}><IcClose size={18} /></button>
        </div>
      )}
      {busy && <div className="px-5 pt-2 text-[12.5px] text-accent" role="status">{busy}</div>}
      {!editing && <ScheduledBar convId={convId} />}
      {emoji && <div className="flex gap-1 border-b border-line px-3 pt-1.5 text-[13.5px]" role="tablist">{([['emoji', 'Emoji'], ['sticker', 'Çıkartma']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`border-b-2 px-3 pb-2 pt-1 ${tab === k ? 'border-accent text-ink' : 'border-transparent text-muted'}`} onClick={() => setTab(k)}>{l}</button>)}</div>}
      {emoji && tab === 'sticker' && !editing && <div className="anim-fade max-h-72 overflow-y-auto border-b border-line"><StickerPicker onPick={(st) => { setEmoji(false); void e.sendMessage(convId, { sticker: st, replyTo: reply }).catch(toastError); onDone(); }} /></div>}
      {emoji && (tab === 'emoji' || editing) && (
        <div className="anim-fade max-h-64 overflow-y-auto border-b border-line px-2 pb-2">
          {EMOJI.map(([cat, list]) => (
            <div key={cat}>
              <p className="sticky top-0 bg-panel px-2 pb-1 pt-2.5 text-[12px] font-medium text-faint">{cat}</p>
              <div className="grid grid-cols-8 sm:grid-cols-12">{list.split(' ').map((em, i) => <button key={cat + i} className="focus-ring rounded-lg p-1 text-[26px] leading-9 hover:bg-white/6 active:scale-90" onClick={() => setText((t) => t + em)}>{em}</button>)}</div>
            </div>
          ))}
        </div>
      )}
      {sugg.length > 0 && (
        <div className="anim-fade border-b border-line py-1" role="listbox" aria-label="Bahset">
          {sugg.map((c) => <button key={c!.userId} role="option" aria-selected={false} className="row-btn gap-3 py-2" onMouseDown={(x) => x.preventDefault()} onClick={() => mention(c!.username)}><Avatar name={c!.displayName} userId={c!.userId} hasAvatar={c!.hasAvatar} size={32} version={c!.avatarV} /><span className="truncate text-[15px]">{c!.displayName}</span><span className="truncate text-[13px] text-faint">@{c!.username}</span></button>)}
        </div>
      )}
      {poll && <PollComposer convId={convId} onClose={() => setPoll(false)} />}
      {sendMenu && (<>
        <div className="fixed inset-0 z-20" onClick={() => setSendMenu(false)} />
        <div className="anim-pop absolute bottom-[calc(100%+6px)] right-2 z-30 overflow-hidden rounded-xl bg-card py-1.5 shadow-[0_10px_40px_rgba(0,0,0,0.5)]" role="menu"><button role="menuitem" className="row-btn py-2.5 text-[15px]" onClick={() => void send(true)}>Sessiz gönder</button>{!e.isSelf(conv) && <button role="menuitem" className="row-btn py-2.5 text-[15px]" onClick={() => { setSendMenu(false); setSched(true); }}>Mesajı zamanla</button>}</div>
      </>)}
      {sched && <ScheduleDialog onPick={(at) => void schedule(at)} onClose={() => setSched(false)} />}
      {attachMenu && (<>
        <div className="fixed inset-0 z-20" onClick={() => setAttachMenu(false)} />
        <div className="anim-pop absolute bottom-[calc(100%+6px)] left-2 z-30 w-60 overflow-hidden rounded-xl bg-card py-1.5 shadow-[0_10px_40px_rgba(0,0,0,0.5)]" role="menu" style={{ transformOrigin: 'bottom left' }}>
          <button role="menuitem" className="row-btn gap-3.5 py-2.5 text-[15px]" onClick={() => fileDoc.current?.click()}><span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#7C5CFC]/20 text-[#A78BFA]"><IcFile size={17} /></span> Belge</button>
          <button role="menuitem" className="row-btn gap-3.5 py-2.5 text-[15px]" onClick={() => fileMedia.current?.click()}><span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2563EB]/20 text-[#60A5FA]"><IcImage size={17} /></span> Fotoğraf ve video</button>
          <button role="menuitem" className="row-btn gap-3.5 py-2.5 text-[15px]" onClick={() => fileOnce.current?.click()}><span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent/15 text-[13px] font-bold text-accent">1</span> Tek görüntülemelik</button>
          <button role="menuitem" className="row-btn gap-3.5 py-2.5 text-[15px]" onClick={() => { setAttachMenu(false); setPoll(true); }}><span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F59E0B]/20 text-[#FBBF24]"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M5 6h9M5 12h14M5 18h6" /></svg></span> Anket</button>
        </div>
      </>)}
      <input ref={fileDoc} type="file" multiple hidden onChange={(x) => void attach(x.target.files)} />
      <input ref={fileMedia} type="file" multiple hidden accept="image/*,video/*" onChange={(x) => void attach(x.target.files)} />
      <input ref={fileOnce} type="file" hidden accept="image/*,video/*" data-once onChange={(x) => void sendOnce(x.target.files?.[0])} />
      <div className="flex items-end gap-1.5 px-2 py-[7px]">
        {rec ? (
          <>
            <button className="icon-btn h-11 w-11 text-danger" aria-label="Kaydı iptal et" onClick={() => void stopRec(false)}><IcTrash /></button>
            <div className="flex h-11 flex-1 items-center gap-3 rounded-full bg-card px-4 text-[15px] tabular">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger" /> {duration((Date.now() - rec.start) / 1000)}
              <span className="flex h-6 flex-1 items-center justify-end gap-[2px] overflow-hidden">
                {rec.levels.slice(-40).map((l, i) => <span key={i} className="w-[3px] shrink-0 rounded-full bg-ink/50" style={{ height: `${Math.max(12, Math.min(100, l * 380))}%` }} />)}
              </span>
            </div>
            <button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-night active:scale-95" aria-label="Sesli mesajı gönder" onClick={() => void stopRec(true)}><IcSend size={20} /></button>
          </>
        ) : (
          <>
            {!editing && <button className={`icon-btn h-11 w-11 transition-transform ${attachMenu ? 'rotate-45 text-ink' : ''}`} aria-label="Ekle" aria-expanded={attachMenu} onClick={() => setAttachMenu(!attachMenu)} disabled={!!busy}><IcPlus size={24} /></button>}
            <div className="flex min-h-11 min-w-0 flex-1 items-end rounded-[22px] bg-card">
              <button className={`icon-btn h-11 w-11 ${emoji ? 'text-accent' : ''}`} aria-label="Emoji" aria-pressed={emoji} onClick={() => { setEmoji(!emoji); if (!desktop()) ta.current?.blur(); }}><IcSmile size={22} /></button>
              <textarea ref={ta} rows={1} value={text} placeholder="Mesaj" aria-label="Mesaj" enterKeyHint={e.settings.enterToSend && desktop() ? 'send' : 'enter'}
                className="max-h-[150px] min-h-11 min-w-0 flex-1 resize-none bg-transparent py-[11px] pr-4 text-[16px] leading-[22px] outline-none placeholder:text-faint sm:text-[15px]"
                onFocus={() => setEmoji(false)}
                onChange={(x) => { setText(x.target.value); if (!editing) e.sendTyping(convId, !!x.target.value); }}
                onKeyDown={(x) => { if (x.key === 'Enter' && !x.shiftKey && e.settings.enterToSend && desktop() && !x.nativeEvent.isComposing) { x.preventDefault(); void send(); } if (x.key === 'Escape' && ctxMsg) onDone(); }}
                onPaste={(x) => { if (x.clipboardData.files.length) { x.preventDefault(); void attach(x.clipboardData.files); } }} />
            </div>
            {text.trim() || editing
              ? <button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-night transition-transform active:scale-95" aria-label="Gönder" onMouseDown={(x) => x.preventDefault()} onClick={() => { if (lpFired.current) { lpFired.current = false; return; } void send(); }}
                  onContextMenu={(x) => { x.preventDefault(); if (!editing) setSendMenu(true); }}
                  onTouchStart={() => { lpFired.current = false; if (!editing) lp.current = setTimeout(() => { lpFired.current = true; navigator.vibrate?.(12); setSendMenu(true); }, 450); }} onTouchEnd={() => clearTimeout(lp.current)}>{editing ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4.5 4.5L19 7" /></svg> : <IcSend size={20} />}</button>
              : <button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-night transition-transform active:scale-95 disabled:opacity-50" aria-label="Sesli mesaj kaydet" onClick={() => void startRec()} disabled={!!busy}><IcMic size={21} /></button>}
          </>
        )}
      </div>
    </div>
  );
}
