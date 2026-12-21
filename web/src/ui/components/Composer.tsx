import { useEffect, useRef, useState } from 'react';
import { useEngine } from '../useEngine';
import type { Attachment, ConvId, Message } from '../../core/types';
import { IcClip, IcClose, IcEdit, IcMic, IcReply, IcSend, IcSmile, IcTrash } from './icons';
import { duration } from '../format';
import { toast, toastError } from '../toast';

const EMOJI = '😀 😁 😂 🤣 😊 😍 😘 😎 🤔 😐 😴 😢 😭 😡 🥳 😅 🙃 😉 🤗 🤩 😇 🥲 😬 🙄 😮 😱 👍 👎 👏 🙌 🙏 💪 🤝 ✌️ 👋 👀 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 🔥 ✨ 🎉 🎂 ☕ 🍕 ⚽ 🏆 ✅ ❌ ⚠️ 💯 🔐 📎 📷 🎤'.split(' ');

async function prepareImage(f: File): Promise<{ blob: Blob; width: number; height: number; thumb: string }> {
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

export function Composer({ convId, reply, editing, onDone }: { convId: ConvId; reply?: Message; editing?: Message; onDone: () => void }) {
  const e = useEngine();
  const conv = e.convs.get(convId)!;
  const [text, setText] = useState(editing?.text ?? conv.draft ?? '');
  const [emoji, setEmoji] = useState(false);
  const [busy, setBusy] = useState<string>('');
  const [rec, setRec] = useState<{ start: number; mr: MediaRecorder; chunks: Blob[] } | null>(null);
  const [, tick] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { if (editing) setText(editing.text ?? ''); ta.current?.focus(); }, [editing, reply]);
  useEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = Math.min(160, el.scrollHeight) + 'px'; } }, [text]);
  useEffect(() => () => { void e.saveDraft(convId, editing ? '' : ta.current?.value ?? '').catch(() => {}); }, [convId]); // eslint-disable-line
  useEffect(() => { if (!rec) return; const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, [rec]);

  const blocked = conv.peer ? e.blocked.has(conv.peer) : false;
  if (conv.left) return <div className="border-t border-line bg-panel p-4 text-center text-sm text-muted safe-bottom">Bu grubun üyesi değilsiniz.</div>;
  if (blocked) return <div className="border-t border-line bg-panel p-4 text-center text-sm text-muted safe-bottom">Bu kişiyi engellediniz. Mesaj göndermek için engeli kaldırın.</div>;

  const send = async () => {
    const t = text.trim(); if (!t) return;
    try {
      if (editing) await e.editMessage(editing, t);
      else { setText(''); e.sendTyping(convId, false); await e.sendMessage(convId, { text: t, replyTo: reply }); }
      setText(''); onDone();
    } catch (x: any) { setBusy(''); toastError(x); }
  };

  const attach = async (files: FileList | null) => {
    if (!files?.length) return;
    const atts: Attachment[] = [];
    try {
      for (const f of Array.from(files).slice(0, 10)) {
        setBusy(`Şifreleniyor: ${f.name}`);
        const p = f.type.startsWith('image/') && f.type !== 'image/gif' ? await prepareImage(f).catch(() => null) : null;
        if (p) {
          atts.push(await e.uploadAttachment(p.blob, { mime: 'image/jpeg', name: f.name.replace(/\.\w+$/, '.jpg'), kind: 'image', width: p.width, height: p.height, thumb: p.thumb }));
        } else {
          const kind = f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : f.type === 'image/gif' ? 'image' : 'file';
          atts.push(await e.uploadAttachment(f, { mime: f.type || 'application/octet-stream', name: f.name.slice(0, 200), kind }));
        }
      }
      await e.sendMessage(convId, { attachments: atts, text: text.trim() || undefined, replyTo: reply });
      setText(''); onDone();
    } catch (x: any) { toastError(x); }
    finally { setBusy(''); if (file.current) file.current.value = ''; }
  };

  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
      const chunks: Blob[] = [];
      mr.ondataavailable = (ev) => chunks.push(ev.data);
      mr.start(250);
      setRec({ start: Date.now(), mr, chunks });
    } catch { toast('Mikrofon erişimi reddedildi', 'error'); }
  };
  const stopRec = async (sendIt: boolean) => {
    if (!rec) return;
    const { mr, chunks, start } = rec; setRec(null);
    await new Promise<void>((r) => { mr.onstop = () => r(); mr.stop(); });
    mr.stream.getTracks().forEach((t) => t.stop());
    const dur = (Date.now() - start) / 1000;
    if (!sendIt || dur < 0.7) return;
    setBusy('Sesli mesaj şifreleniyor…');
    try {
      const type = (mr.mimeType || 'audio/webm').split(';')[0];
      const blob = new Blob(chunks, { type });
      const att = await e.uploadAttachment(blob, { mime: type, name: `sesli-mesaj.${type.split('/')[1]}`, kind: 'audio', duration: Math.round(dur) });
      await e.sendMessage(convId, { attachments: [att], replyTo: reply }); onDone();
    } catch (x: any) { toastError(x); } finally { setBusy(''); }
  };

  return (
    <div className="border-t border-line bg-panel safe-bottom">
      {(reply || editing) && (
        <div className="flex items-center gap-3 border-b border-line px-4 py-2">
          {editing ? <IcEdit className="text-accent" size={18} /> : <IcReply className="text-accent" size={18} />}
          <div className="min-w-0 flex-1 border-l-4 border-accent pl-2">
            <div className="text-xs font-semibold text-accent">{editing ? 'Mesajı düzenle' : e.nameOf(reply!.author)}</div>
            <div className="truncate text-xs text-muted">{e.previewOf((editing ?? reply)!)}</div>
          </div>
          <button className="icon-btn h-8 w-8" aria-label="İptal" onClick={() => { if (editing) setText(''); onDone(); }}><IcClose size={18} /></button>
        </div>
      )}
      {busy && <div className="px-4 pt-2 text-xs text-accent" role="status">{busy}</div>}
      {emoji && (
        <div className="grid max-h-48 grid-cols-8 gap-1 overflow-y-auto border-b border-line p-2 sm:grid-cols-12">
          {EMOJI.map((em) => <button key={em} className="focus-ring rounded-lg p-1.5 text-2xl hover:bg-card" onClick={() => { setText((t) => t + em); ta.current?.focus(); }}>{em}</button>)}
        </div>
      )}
      <div className="flex items-end gap-1 px-2 py-2">
        {rec ? (
          <>
            <button className="icon-btn text-danger" aria-label="Kaydı iptal et" onClick={() => void stopRec(false)}><IcTrash /></button>
            <div className="flex flex-1 items-center gap-2 px-3 py-2.5 text-sm"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger" /> Kaydediliyor {duration((Date.now() - rec.start) / 1000)}</div>
            <button className="icon-btn bg-accent text-night hover:bg-accent-strong hover:text-night" aria-label="Sesli mesajı gönder" onClick={() => void stopRec(true)}><IcSend /></button>
          </>
        ) : (
          <>
            <button className={`icon-btn ${emoji ? 'text-accent' : ''}`} aria-label="Emoji" aria-pressed={emoji} onClick={() => setEmoji(!emoji)}><IcSmile /></button>
            {!editing && <button className="icon-btn" aria-label="Dosya ekle" onClick={() => file.current?.click()} disabled={!!busy}><IcClip /></button>}
            <input ref={file} type="file" multiple hidden onChange={(x) => void attach(x.target.files)} />
            <textarea ref={ta} rows={1} value={text} placeholder="Mesaj yazın" aria-label="Mesaj"
              className="focus-ring max-h-40 min-h-[42px] flex-1 resize-none rounded-2xl bg-card px-4 py-2.5 text-[15px] leading-snug placeholder:text-muted"
              onChange={(x) => { setText(x.target.value); if (!editing) e.sendTyping(convId, !!x.target.value); }}
              onKeyDown={(x) => { if (x.key === 'Enter' && !x.shiftKey && e.settings.enterToSend && !x.nativeEvent.isComposing) { x.preventDefault(); void send(); } }}
              onPaste={(x) => { if (x.clipboardData.files.length) { x.preventDefault(); void attach(x.clipboardData.files); } }} />
            {text.trim() || editing
              ? <button className="icon-btn bg-accent text-night hover:bg-accent-strong hover:text-night" aria-label="Gönder" onClick={() => void send()}><IcSend /></button>
              : <button className="icon-btn" aria-label="Sesli mesaj kaydet" onClick={() => void startRec()} disabled={!!busy}><IcMic /></button>}
          </>
        )}
      </div>
    </div>
  );
}
