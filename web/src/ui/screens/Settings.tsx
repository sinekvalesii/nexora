import { FormEvent, useCallback, useEffect, useRef, useState , lazy, Suspense } from 'react';
import { useEngine } from '../useEngine';
import { Avatar } from '../components/Avatar';
import { ErrorText, Modal, Toggle } from '../components/Modal';
import { QrScanner } from '../components/QrScanner';
import { TIMERS } from '../components/ConvInfo';
import { IcBack, IcBell, IcDevices, IcDownload, IcEye, IcKey, IcLock, IcLogout, IcQr, IcShield, IcTrash, IcUser } from '../components/icons';
import { approveLink } from '../../core/account';
import { createBackup, readBackup } from '../../crypto/backup';
import { requestNotifications } from '../notify';
import { pushSupported, syncPush } from '../push';
import { useBack } from '../back';
import { bytes } from '../format';
import { WALLPAPERS, type Wallpaper } from '../../core/types';
import { IcImage, IcFile } from '../components/icons';
import { toast, toastError } from '../toast';

type Sec = 'menu' | 'profile' | 'privacy' | 'security' | 'devices' | 'notifications' | 'backup' | 'chats' | 'storage' | 'about' | 'admin';

export default function Settings({ onClose, onLogout, onLock }: { onClose: () => void; onLogout: () => Promise<void>; onLock: () => void }) {
  const e = useEngine();
  const [sec, setSec] = useState<Sec>('menu');
  useBack(true, onClose); useBack(sec !== 'menu', () => setSec('menu'));
  const [me, setMe] = useState<any>();
  const reload = useCallback(() => e.api.get('/v1/auth/session').then((s) => setMe(s.user)).catch(toastError), [e]);
  useEffect(() => { void reload(); }, [reload]);
  const titles: Record<Sec, string> = { menu: 'Ayarlar', profile: 'Profil', privacy: 'Gizlilik', security: 'Güvenlik merkezi', devices: 'Bağlı cihazlar', notifications: 'Bildirimler', backup: 'Şifreli yedekleme', chats: 'Sohbetler', storage: 'Depolama', about: 'Yardım ve hakkında', admin: 'Yönetim' };
  const items: [Sec, string, string, typeof IcUser][] = [
    ['profile', 'Profil', 'Ad, hakkında, profil fotoğrafı', IcUser],
    ['privacy', 'Gizlilik', 'Son görülme, okundu bilgisi, engellenenler', IcEye],
    ['security', 'Güvenlik merkezi', 'İki aşamalı doğrulama, parola, otomatik kilit', IcShield],
    ['devices', 'Bağlı cihazlar', 'QR ile cihaz bağla, cihazları yönet', IcDevices],
    ['notifications', 'Bildirimler', 'Bildirim, önizleme, ses', IcBell],
    ['chats', 'Sohbetler', 'Duvar kâğıdı, yazı boyutu, durum', IcImage],
    ['storage', 'Depolama', 'Yer kaplayan medyayı bulun ve silin', IcFile],
    ['backup', 'Şifreli yedekleme', 'Yedeği dışa aktar veya geri yükle', IcDownload],
    ['about', 'Yardım ve hakkında', 'Koşullar, gizlilik, güvenlik standartları', IcUser],
    ...(e.isAdmin ? [['admin', 'Yönetim', 'Kullanıcı bildirimlerini inceleyin', IcShield] as any] : []),
  ];
  return (
    <div className="fixed inset-0 z-40 flex justify-start bg-black/50" onMouseDown={(x) => { if (x.target === x.currentTarget) onClose(); }}>
      <div className="flex h-full w-full flex-col bg-panel shadow-2xl md:w-[420px]" role="dialog" aria-label={titles[sec]}>
        <header className="flex items-center gap-2 border-b border-line px-2 py-3">
          <button className="icon-btn" aria-label="Geri" onClick={() => (sec === 'menu' ? onClose() : setSec('menu'))}><IcBack /></button>
          <h2 className="font-semibold">{titles[sec]}</h2>
        </header>
        <div className="flex-1 overflow-y-auto safe-bottom">
          {sec === 'menu' && (<>
            <button className="row-btn py-4" onClick={() => setSec('profile')}>
              <Avatar name={me?.displayName ?? e.account.displayName} userId={e.account.userId} hasAvatar={me?.hasAvatar} size={56} version={me?.avatarV} />
              <div className="min-w-0"><div className="truncate font-semibold">{me?.displayName ?? e.account.displayName}</div><div className="truncate text-sm text-muted">@{e.account.username}{me?.about ? ` · ${me.about}` : ''}</div></div>
            </button>
            <div className="border-t border-line">
              {items.map(([k, l, h, Icon]) => (
                <button key={k} className="row-btn" onClick={() => setSec(k)}><Icon className="text-muted" /><div><div className="text-sm">{l}</div><div className="text-xs text-muted">{h}</div></div></button>
              ))}
            </div>
            <div className="border-t border-line">
              <button className="row-btn" onClick={onLock}><IcLock className="text-muted" /><span className="text-sm">Şimdi kilitle</span></button>
              <LogoutRow onLogout={onLogout} />
            </div>
            <p className="px-4 py-6 text-center text-xs text-muted">Nexora · cihaz #{e.account.deviceId}<br />Açık kaynak · Signal Protocol tabanlı uçtan uca şifreleme</p>
          </>)}
          {sec === 'profile' && <Profile me={me} reload={reload} />}
          {sec === 'privacy' && <Privacy me={me} reload={reload} />}
          {sec === 'security' && <Security me={me} reload={reload} onLogout={onLogout} />}
          {sec === 'devices' && <Devices />}
          {sec === 'notifications' && <Notifications />}
          {sec === 'backup' && <Backup />}
          {sec === 'chats' && <Chats />}
          {sec === 'storage' && <StorageSec />}
          {sec === 'about' && <About />}
          {sec === 'admin' && <Suspense fallback={null}><AdminPanel /></Suspense>}
        </div>
      </div>
    </div>
  );
}

function LogoutRow({ onLogout }: { onLogout: () => Promise<void> }) {
  const [c, setC] = useState(false);
  if (!c) return <button className="row-btn text-danger" onClick={() => setC(true)}><IcLogout /><span className="text-sm">Bu cihazdan çıkış yap</span></button>;
  return (
    <div className="m-4 rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm">
      <p className="mb-3">Bu cihazdaki tüm mesajlar ve şifreleme anahtarları silinecek. Diğer cihazlarınız etkilenmez.</p>
      <div className="flex gap-2"><button className="btn-danger flex-1" onClick={() => void onLogout()}>Çıkış yap ve sil</button><button className="btn-ghost flex-1" onClick={() => setC(false)}>Vazgeç</button></div>
    </div>
  );
}

const Section = ({ children, title }: { children: React.ReactNode; title?: string }) => (
  <section className="border-b border-line px-4 py-4">{title && <h3 className="label">{title}</h3>}{children}</section>
);

async function resizeAvatar(f: File): Promise<Blob> {
  const bmp = await createImageBitmap(f);
  const s = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas'); c.width = c.height = 320;
  c.getContext('2d')!.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 320, 320);
  bmp.close();
  return new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.85));
}

function Profile({ me, reload }: { me: any; reload: () => Promise<void> }) {
  const e = useEngine();
  const [f, setF] = useState({ displayName: '', about: '' });
  const [v, setV] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (me) setF({ displayName: me.displayName, about: me.about }); }, [me]);
  const save = async (x: FormEvent) => {
    x.preventDefault();
    try { await e.api.patch('/v1/me', f); e.account.displayName = f.displayName; await e.vault.put('acct', e.account); await reload(); toast('Profil kaydedildi'); } catch (err) { toastError(err); }
  };
  const upload = async (fl: FileList | null) => {
    if (!fl?.[0]) return;
    try { const b = await resizeAvatar(fl[0]); await e.api.req('PUT', '/v1/me/avatar', undefined, { raw: b, contentType: 'image/jpeg' }); setV(Date.now()); await reload(); toast('Fotoğraf güncellendi'); } catch (err) { toastError(err); }
  };
  return (
    <form onSubmit={save}>
      <Section>
        <div className="flex flex-col items-center gap-3">
          <Avatar name={f.displayName || '?'} userId={e.account.userId} hasAvatar={me?.hasAvatar} size={112} version={v} />
          <div className="flex gap-2">
            <button type="button" className="btn-ghost border border-line" onClick={() => file.current?.click()}>Fotoğraf seç</button>
            {me?.hasAvatar && <button type="button" className="btn-ghost text-danger" onClick={() => void e.api.del('/v1/me/avatar').then(reload)}>Kaldır</button>}
          </div>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(x) => void upload(x.target.files)} />
          <p className="text-center text-xs text-muted">Profil adı, hakkında ve fotoğraf, sizi kullanıcı adınızla bulan kişilerce görülebilir.</p>
        </div>
      </Section>
      <ShareLink />
      <Section>
        <label className="label" htmlFor="p-n">Ad</label>
        <input id="p-n" className="input mb-4" maxLength={48} required value={f.displayName} onChange={(x) => setF({ ...f, displayName: x.target.value })} />
        <label className="label" htmlFor="p-a">Hakkında</label>
        <input id="p-a" className="input mb-4" maxLength={140} value={f.about} onChange={(x) => setF({ ...f, about: x.target.value })} />
        <p className="mb-4 text-sm text-muted">Kullanıcı adı: <span className="text-ink">@{e.account.username}</span></p>
        <button className="btn-primary w-full">Kaydet</button>
      </Section>
    </form>
  );
}

const AdminPanel = lazy(() => import('../components/AdminPanel'));
function ShareLink() {
  const e = useEngine();
  const url = `${location.origin}/u/${e.account.username}`;
  const [qr, setQr] = useState('');
  const share = async () => { try { if (navigator.share) await navigator.share({ title: 'Nexora', text: 'Nexora\'da bana yaz:', url }); else { await navigator.clipboard.writeText(url); toast('Bağlantı kopyalandı'); } } catch (x: any) { if (x?.name !== 'AbortError') toastError(x); } };
  return (
    <Section title="Profil bağlantım">
      <p className="break-all text-[14.5px]">{url}</p>
      <div className="mt-3 flex gap-2"><button type="button" className="btn-primary flex-1" onClick={() => void share()}>Paylaş</button>
        <button type="button" className="btn-ghost flex-1 border border-line" onClick={() => void (qr ? setQr('') : import('qrcode').then(({ default: Q }) => Q.toDataURL(url, { margin: 1, width: 220 })).then(setQr))}>{qr ? 'QR gizle' : 'QR göster'}</button></div>
      {qr && <div className="mt-3 flex justify-center rounded-xl bg-white p-3"><img src={qr} alt="Profil QR kodu" width={220} height={220} /></div>}
    </Section>
  );
}

const WP_NAMES: Record<Wallpaper, string> = { pattern: 'Desen', plain: 'Düz', forest: 'Orman', ocean: 'Okyanus', dusk: 'Alacakaranlık', ember: 'Köz' };
function Chats() {
  const e = useEngine(); const s = e.settings;
  return (<>
    <Section title="Yazı boyutu">
      <input type="range" min={13} max={22} step={1} value={s.textSize} onChange={(x) => void e.updateSettings({ textSize: Number(x.target.value) })} className="w-full accent-[#22C55E]" aria-label="Mesaj yazı boyutu" />
      <div className="chat-bg mt-3 rounded-xl p-3"><span className="msg-text inline-block rounded-[10px] bg-card px-3 py-1.5">Mesajlarınız böyle görünecek.</span></div>
    </Section>
    <Section title="Duvar kâğıdı">
      <div className="grid grid-cols-3 gap-2">{WALLPAPERS.map((w) => <button key={w} data-wp={w} className={`chat-bg focus-ring flex h-24 w-full items-end justify-center rounded-xl border-2 pb-2 text-[13px] ${s.wallpaper === w ? 'border-accent' : 'border-transparent'}`} aria-pressed={s.wallpaper === w} onClick={() => void e.updateSettings({ wallpaper: w })}>{WP_NAMES[w]}</button>)}</div>
    </Section>
    <Section>
      <Toggle label="Enter ile gönder" hint="Yalnızca fiziksel klavyede." checked={s.enterToSend} onChange={(v) => void e.updateSettings({ enterToSend: v })} />
      <Toggle label="Durum bölümünü gizle" hint="Başkalarının durumları alınmaz ve sekme görünmez." checked={s.hideStatus} onChange={(v) => void e.updateSettings({ hideStatus: v })} />
    </Section>
    <Section title="Mesaj biçimlendirme"><p className="text-[14px] leading-7 text-muted">*kalın* · _italik_ · ~üstü çizili~<br />`kod` · ```kod bloğu``` · ||gizli metin||</p></Section>
  </>);
}

function StorageSec() {
  const e = useEngine();
  const [u, setU] = useState<Awaited<ReturnType<typeof e.storageUsage>>>(); const [open, setOpen] = useState<string>(); const [ids, setIds] = useState<Set<string>>(new Set());
  const load = useCallback(() => e.storageUsage().then(setU).catch(toastError), [e]);
  useEffect(() => { void load(); }, [load]);
  if (!u) return <Section><p className="text-sm text-muted">Hesaplanıyor…</p></Section>;
  const drop = async (l: string[]) => { await e.dropMedia(l); setIds(new Set()); await load(); toast('Medya bu cihazdan silindi'); };
  return (<>
    <Section>
      <p className="text-[26px] font-semibold tabular">{bytes(u.media + u.text)}</p>
      <p className="text-[13px] text-muted">Medya {bytes(u.media)} · Mesajlar {bytes(u.text)}</p>
      <p className="mt-3 text-xs leading-relaxed text-muted">Sildiğiniz medya yalnızca bu cihazdan kalkar. Şifreli kopyası sunucuda en fazla 30 gün durur; sonrasında yeniden indirilemez.</p>
    </Section>
    {!u.byConv.length && <Section><p className="text-sm text-muted">Bu cihazda saklanan medya yok.</p></Section>}
    {u.byConv.map((g) => (
      <div key={g.conv.id} className="border-b border-line">
        <button className="row-btn" onClick={() => { setOpen(open === g.conv.id ? undefined : g.conv.id); setIds(new Set()); }} aria-expanded={open === g.conv.id}><span className="min-w-0 flex-1 truncate text-[15px]">{g.conv.locked ? 'Kilitli sohbet' : e.titleOf(g.conv)}</span><span className="text-[13px] text-muted tabular">{bytes(g.bytes)}</span></button>
        {open === g.conv.id && !g.conv.locked && <div className="pb-3">
          {g.items.slice(0, 100).map(({ m, a, bytes: b }) => <label key={a.mediaId} className="flex cursor-pointer items-center gap-3 px-5 py-1.5 text-[14px]"><input type="checkbox" className="h-[18px] w-[18px] accent-[#22C55E]" checked={ids.has(a.mediaId)} onChange={(x) => { const n = new Set(ids); if (x.target.checked) n.add(a.mediaId); else n.delete(a.mediaId); setIds(n); }} /><span className="min-w-0 flex-1 truncate">{a.name || a.kind}</span><span className="text-xs text-faint tabular">{new Date(m.ts).toLocaleDateString('tr-TR')} · {bytes(b)}</span></label>)}
          <div className="mt-2 flex gap-2 px-5"><button className="btn-danger flex-1" onClick={() => void drop(ids.size ? [...ids] : g.items.map((i) => i.a.mediaId))}>{ids.size ? `${ids.size} öğeyi sil` : 'Tümünü sil'}</button></div>
        </div>}
      </div>
    ))}
  </>);
}

function About() {
  return (<div>
    {[['/kosullar', 'Kullanım Koşulları'], ['/gizlilik', 'Gizlilik Politikası'], ['/cocuk-guvenligi', 'Güvenlik ve çocuk güvenliği standartları'], ['/hesap-silme', 'Hesap ve veri silme'], ['https://github.com/sinekvalesii/nexora', 'Kaynak kod'], ['https://github.com/sinekvalesii/nexora/issues', 'Sorun bildir']].map(([h, l]) => <a key={h} href={h} target="_blank" rel="noopener noreferrer" className="row-btn text-[15px]">{l}</a>)}
    <p className="px-5 py-5 text-center text-xs text-muted">selcukyus</p>
  </div>);
}

function Privacy({ me, reload }: { me: any; reload: () => Promise<void> }) {
  const e = useEngine();
  const s = e.settings;
  const blocked = [...e.blocked];
  return (
    <>
      <Section title="Görünürlük">
        <Toggle label="Son görülme ve çevrimiçi" hint="Kapalıysa kimse son görülmenizi ve çevrimiçi durumunuzu göremez." checked={me?.lastSeenVisibility !== 'nobody'}
          onChange={(v) => void e.api.patch('/v1/me', { lastSeenVisibility: v ? 'everyone' : 'nobody' }).then(reload).catch(toastError)} />
        <Toggle label="Okundu bilgisi" hint="Kapalıysa okundu bilgisi göndermezsiniz." checked={s.readReceipts} onChange={(v) => void e.updateSettings({ readReceipts: v })} />
        <Toggle label="Yazıyor göstergesi" checked={s.typingIndicators} onChange={(v) => void e.updateSettings({ typingIndicators: v })} />
      </Section>
      <Section title="Mesaj istekleri">
        <Toggle label="Tanımadıklarım önce istek göndersin" hint="Kabul edene kadar bildirimde ad görünmez, okundu bilgisi gitmez, arama çalmaz ve sizi ekledikleri gruplar bekletilir." checked={s.messageRequests} onChange={(v) => void e.updateSettings({ messageRequests: v })} />
      </Section>
      <StatusPrivacySection />
      <Section title="Kaybolan mesajlar">
        <label className="flex items-center justify-between gap-3 text-sm">Yeni sohbetler için varsayılan süre
          <select className="input w-auto py-1.5" value={s.defaultTimer} onChange={(x) => void e.updateSettings({ defaultTimer: Number(x.target.value) })}>{TIMERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
      </Section>
      <Section title="Ekran gizliliği">
        <Toggle label="Gizlilik perdesi" hint="Uygulama arka plana geçtiğinde veya odak kaybolduğunda içerik bulanıklaştırılır. Not: Tarayıcılar ekran görüntüsünü engellemeye izin vermez." checked={s.privacyShield} onChange={(v) => void e.updateSettings({ privacyShield: v })} />
      </Section>
      <Section title={`Engellenenler (${blocked.length})`}>
        {blocked.length === 0 ? <p className="text-sm text-muted">Engellenen kişi yok.</p> : blocked.map((u) => (
          <div key={u} className="flex items-center justify-between py-2 text-sm"><span>{e.nameOf(u)}</span><button className="btn-ghost px-2 py-1 text-xs" onClick={() => void e.setBlocked(u, false).catch(toastError)}>Engeli kaldır</button></div>
        ))}
      </Section>
    </>
  );
}

function StatusPrivacySection() {
  const e = useEngine();
  const p = e.settings.statusPrivacy;
  const people = [...e.convs.values()].filter((c) => c.type === 'direct' && c.peer).map((c) => c.peer!);
  const set = (np: typeof p) => void e.updateSettings({ statusPrivacy: np });
  return (
    <Section title="Durum gizliliği">
      <p className="mb-2 text-xs text-muted">Durumlarınızı kimler görebilir? Değişiklik yeni paylaşacağınız durumlar için geçerlidir.</p>
      {([['contacts', 'Kişilerim'], ['except', 'Kişilerim, şunlar hariç…'], ['only', 'Yalnızca şunlarla paylaş…']] as const).map(([k, l]) => (
        <label key={k} className="flex cursor-pointer items-center gap-3 py-2 text-[15px]">
          <input type="radio" name="sp" className="h-4 w-4 accent-[#22C55E]" checked={p.mode === k} onChange={() => set({ ...p, mode: k })} /> {l}
        </label>
      ))}
      {p.mode !== 'contacts' && (
        <div className="mt-2 max-h-60 overflow-y-auto rounded-lg bg-card/60 p-1">
          {people.length === 0 && <p className="p-3 text-sm text-muted">Henüz kişiniz yok.</p>}
          {people.map((u) => (
            <label key={u} className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-[14.5px] hover:bg-white/5">
              <input type="checkbox" className="h-4 w-4 accent-[#22C55E]" checked={p.list.includes(u)} onChange={(x) => set({ ...p, list: x.target.checked ? [...p.list, u] : p.list.filter((y) => y !== u) })} />
              {e.nameOf(u)}
            </label>
          ))}
        </div>
      )}
    </Section>
  );
}

function Security({ me, reload, onLogout }: { me: any; reload: () => Promise<void>; onLogout: () => Promise<void> }) {
  const e = useEngine();
  const [totp, setTotp] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState(''); const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [disablePw, setDisablePw] = useState(''); const [delPw, setDelPw] = useState(''); const [err, setErr] = useState('');
  const [verified, setVerified] = useState<{ id: string; v: boolean }[]>([]);
  useEffect(() => { void (async () => {
    const out = [];
    for (const c of e.convs.values()) if (c.type === 'direct' && c.peer) { const r = await e.store.getIdentity(c.peer); if (r) out.push({ id: c.peer, v: r.verified }); }
    setVerified(out);
  })(); }, [e]);

  const startTotp = async () => { const r = await e.api.post('/v1/me/totp/setup'); const { default: QRCode } = await import('qrcode'); setTotp({ secret: r.secret, qr: await QRCode.toDataURL(r.uri, { margin: 1, width: 200 }) }); };
  const enableTotp = async (x: FormEvent) => { x.preventDefault(); setErr(''); try { await e.api.post('/v1/me/totp/enable', { code }); setTotp(null); setCode(''); await reload(); toast('İki aşamalı doğrulama açıldı'); } catch (er: any) { setErr(er.message); } };
  const changePw = async (x: FormEvent) => {
    x.preventDefault(); setErr('');
    if (pw.next !== pw.confirm) return setErr('Yeni parolalar eşleşmiyor');
    try {
      await e.api.post('/v1/me/password', { current: pw.current, next: pw.next });
      await e.vault.changePasscode(pw.current, pw.next).catch(() => toast('Hesap parolası değişti; bu cihazın kasa parolası farklı olduğu için aynı kaldı.'));
      setPw({ current: '', next: '', confirm: '' }); toast('Parola değiştirildi. Diğer oturumlar kapatıldı.');
    } catch (er: any) { setErr(er.message); }
  };
  return (
    <>
      <Section title="Şifreleme">
        <div className="flex gap-3 rounded-lg bg-accent/10 p-3 text-sm"><IcShield className="mt-0.5 shrink-0 text-accent" />
          <div className="space-y-1 text-xs text-ink/80">
            <p className="text-sm font-semibold text-accent">Uçtan uca şifreleme etkin</p>
            <p>Mesajlar X3DH anahtar anlaşması ve Double Ratchet (Signal Protocol) ile şifrelenir; her mesaj yeni bir anahtar kullanır (ileri gizlilik).</p>
            <p>Dosyalar AES-256-GCM ile cihazınızda şifrelenir. Bu cihazdaki veriler Argon2id ile korunan şifreli kasada tutulur.</p>
          </div>
        </div>
        {verified.length > 0 && <div className="mt-4"><p className="label">Kişi doğrulamaları</p>
          {verified.map((x) => <div key={x.id} className="flex justify-between py-1.5 text-sm"><span>{e.nameOf(x.id)}</span><span className={x.v ? 'text-accent' : 'text-muted'}>{x.v ? 'Doğrulandı ✓' : 'Doğrulanmadı'}</span></div>)}</div>}
      </Section>
      <Section title="Kilit">
        <Toggle label="Bu cihazda açık kal" hint="Uygulama parola sormadan açılır. Şifreleme anahtarı bu tarayıcıda dışa aktarılamaz biçimde saklanır; telefonunuzun kilidini açabilen biri mesajlarınızı görebilir." checked={e.settings.stayUnlocked} onChange={(v) => void e.setStayUnlocked(v).catch(toastError)} />
      </Section>
      {!e.settings.stayUnlocked && <Section title="Otomatik kilit">
        <label className="flex items-center justify-between gap-3 text-sm">Hareketsizlikten sonra kilitle
          <select className="input w-auto py-1.5" value={e.settings.autoLockMinutes} onChange={(x) => void e.updateSettings({ autoLockMinutes: Number(x.target.value) })}>
            {[[1, '1 dakika'], [5, '5 dakika'], [15, '15 dakika'], [60, '1 saat'], [0, 'Asla']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></label>
        <p className="mt-2 text-xs text-muted">Kilitlendiğinde şifreleme anahtarı bellekten silinir.</p>
      </Section>}
      <Section title="İki aşamalı doğrulama">
        {me?.totpEnabled ? (
          <div className="space-y-3"><p className="text-sm text-accent">Etkin ✓ — yeni cihazdan parola ile girişte kod istenir.</p>
            <div className="flex gap-2"><input className="input" type="password" placeholder="Parola" value={disablePw} onChange={(x) => setDisablePw(x.target.value)} aria-label="Parola" />
              <button className="btn-danger" onClick={() => void e.api.post('/v1/me/totp/disable', { password: disablePw }).then(() => { setDisablePw(''); return reload(); }).catch(toastError)}>Kapat</button></div></div>
        ) : totp ? (
          <form onSubmit={enableTotp} className="space-y-3">
            <p className="text-sm text-muted">Kimlik doğrulayıcı uygulamanızla (Aegis, 2FAS, Google Authenticator vb.) tarayın:</p>
            <div className="flex justify-center rounded-lg bg-white p-2"><img src={totp.qr} alt="TOTP QR" width={200} height={200} /></div>
            <p className="break-all text-center font-mono text-xs text-muted">{totp.secret}</p>
            <input className="input text-center tracking-[0.4em]" inputMode="numeric" maxLength={6} placeholder="000000" value={code} onChange={(x) => setCode(x.target.value.replace(/\D/g, ''))} aria-label="Doğrulama kodu" />
            <button className="btn-primary w-full">Etkinleştir</button>
          </form>
        ) : <button className="btn-primary w-full" onClick={() => void startTotp().catch(toastError)}><IcKey size={18} /> Etkinleştir</button>}
      </Section>
      <Section title="Parola değiştir">
        <form onSubmit={changePw} className="space-y-3">
          <input className="input" type="password" autoComplete="current-password" placeholder="Mevcut parola" required value={pw.current} onChange={(x) => setPw({ ...pw, current: x.target.value })} aria-label="Mevcut parola" />
          <input className="input" type="password" autoComplete="new-password" placeholder="Yeni parola (en az 10 karakter)" minLength={10} required value={pw.next} onChange={(x) => setPw({ ...pw, next: x.target.value })} aria-label="Yeni parola" />
          <input className="input" type="password" autoComplete="new-password" placeholder="Yeni parola (tekrar)" required value={pw.confirm} onChange={(x) => setPw({ ...pw, confirm: x.target.value })} aria-label="Yeni parola tekrar" />
          <button className="btn-ghost w-full border border-line">Parolayı değiştir</button>
        </form>
        <ErrorText>{err}</ErrorText>
      </Section>
      <Section title="Hesabı sil">
        <p className="mb-3 text-xs text-muted">Hesabınız, profiliniz, cihazlarınız ve sunucudaki bekleyen şifreli mesajlarınız kalıcı olarak silinir.</p>
        <div className="flex gap-2"><input className="input" type="password" placeholder="Parola" value={delPw} onChange={(x) => setDelPw(x.target.value)} aria-label="Hesap silme parolası" />
          <button className="btn-danger" disabled={!delPw} onClick={() => void e.api.del('/v1/me', { password: delPw }).then(onLogout).catch(toastError)}><IcTrash size={18} /> Sil</button></div>
      </Section>
    </>
  );
}

function Devices() {
  const e = useEngine();
  const [list, setList] = useState<{ current: number; devices: { deviceId: number; name: string; createdAt: string; lastActive: string }[] }>();
  const [scan, setScan] = useState(false); const [confirm, setConfirm] = useState<number | null>(null);
  const load = useCallback(() => e.api.get('/v1/devices').then(setList).catch(toastError), [e]);
  useEffect(() => { void load(); }, [load]);
  const onScan = useCallback(async (s: string) => {
    setScan(false);
    try { await approveLink(e, s); toast('Cihaz bağlanıyor…'); setTimeout(() => void load(), 4000); } catch (x) { toastError(x); }
  }, [e, load]);
  const fmt = (d: string) => new Date(d).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <>
      <Section>
        <button className="btn-primary w-full" onClick={() => setScan(true)}><IcQr size={18} /> Cihaz bağla</button>
        <p className="mt-2 text-xs text-muted">Yeni cihazda Nexora'yı açıp "Cihaz bağla" sekmesindeki QR kodu tarayın. En fazla 6 cihaz.</p>
      </Section>
      <Section title="Cihazlar">
        {list?.devices.map((d) => (
          <div key={d.deviceId} className="flex items-center gap-3 py-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-card text-muted"><IcDevices size={18} /></span>
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{d.name} {d.deviceId === list.current && <span className="text-xs text-accent">(bu cihaz)</span>}</div>
              <div className="text-xs text-muted">Bağlandı: {fmt(d.createdAt)} · Son etkin: {fmt(d.lastActive)}</div></div>
            {d.deviceId !== list.current && (confirm === d.deviceId
              ? <button className="btn-danger px-3 py-1.5 text-xs" onClick={() => void e.api.del(`/v1/devices/${d.deviceId}`).then(() => { setConfirm(null); toast('Cihaz kaldırıldı'); return load(); }).catch(toastError)}>Onayla</button>
              : <button className="btn-ghost px-3 py-1.5 text-xs text-danger" onClick={() => setConfirm(d.deviceId)}>Kaldır</button>)}
          </div>
        ))}
        <p className="mt-2 text-xs text-muted">Tanımadığınız bir cihaz görürseniz hemen kaldırın ve parolanızı değiştirin.</p>
      </Section>
      {scan && <Modal title="Cihaz bağla" onClose={() => setScan(false)}><QrScanner onResult={onScan} hint="Yeni cihazdaki QR kodu çerçeveye hizalayın" /></Modal>}
    </>
  );
}

function Notifications() {
  const e = useEngine(); const s = e.settings;
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  return (
    <Section>
      {perm !== 'granted' && perm !== 'unsupported' && <button className="btn-primary mb-3 w-full" onClick={() => void requestNotifications().then((p) => { setPerm(p as any); return syncPush(e); }).catch(toastError)}>Bildirimlere izin ver</button>}
      {perm === 'denied' && <p className="mb-3 text-xs text-warn">Bildirim izni reddedilmiş. Telefonunuzun veya tarayıcınızın ayarlarından açabilirsiniz.</p>}
      <Toggle label="Bildirimler" checked={s.notifications} onChange={(v) => void e.updateSettings({ notifications: v }).then(() => syncPush(e)).catch(toastError)} />
      <Toggle label="Mesaj önizlemesi" hint="Uygulama açıkken gelen bildirimlerde gönderen ve içerik gösterilir. Kapalıyken yalnızca 'Yeni mesaj' yazar." checked={s.notificationPreview} onChange={(v) => void e.updateSettings({ notificationPreview: v })} />
      <Toggle label="Ses" checked={s.sound} onChange={(v) => void e.updateSettings({ sound: v })} />
      <p className="mt-2 text-xs leading-relaxed text-muted">{pushSupported() ? 'Uygulama kapalıyken bildirimler Google, Mozilla veya Apple\'ın bildirim servisiyle gelir. Bu servise mesaj içeriği ve gönderen iletilmez. Sessize aldığınız sohbetler kapalıyken de bildirim vermez; grupta sizden bahsedilirse verir.' : 'Bu tarayıcı kapalıyken bildirimi desteklemiyor. iPhone\'da önce Paylaş → Ana Ekrana Ekle ile yükleyin.'}</p>
    </Section>
  );
}

function Backup() {
  const e = useEngine();
  const [p, setP] = useState({ a: '', b: '' }); const [rp, setRp] = useState(''); const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const exp = async (x: FormEvent) => {
    x.preventDefault(); setErr('');
    if (p.a.length < 12) return setErr('Yedek parolası en az 12 karakter olmalı');
    if (p.a !== p.b) return setErr('Parolalar eşleşmiyor');
    setBusy('Yedek şifreleniyor…');
    try {
      const text = await createBackup(await e.exportEntries(), p.a);
      const u = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
      const a = document.createElement('a'); a.href = u; a.download = `nexora-yedek-${new Date().toISOString().slice(0, 10)}.nxbak`; a.click();
      setTimeout(() => URL.revokeObjectURL(u), 10_000); setP({ a: '', b: '' }); toast('Yedek indirildi');
    } catch (er: any) { setErr(er.message); } finally { setBusy(''); }
  };
  const imp = async () => {
    const f = file.current?.files?.[0]; if (!f) return setErr('Yedek dosyası seçin');
    setErr(''); setBusy('Yedek çözülüyor…');
    try { await e.importEntries(await readBackup(await f.text(), rp)); setRp(''); toast('Yedek geri yüklendi'); } catch (er: any) { setErr(er.message); } finally { setBusy(''); }
  };
  return (
    <>
      <Section title="Dışa aktar">
        <form onSubmit={exp} className="space-y-3">
          <p className="text-xs text-muted">Sohbetler, mesajlar, kişiler ve ayarlar Argon2id + AES-256-GCM ile şifrelenmiş tek bir dosyaya aktarılır. Dosya yalnızca cihazınıza iner; sunucuya gönderilmez. Şifreleme oturum anahtarları güvenlik gereği yedeğe alınmaz.</p>
          <input className="input" type="password" autoComplete="new-password" placeholder="Yedek parolası (en az 12 karakter)" value={p.a} onChange={(x) => setP({ ...p, a: x.target.value })} aria-label="Yedek parolası" />
          <input className="input" type="password" autoComplete="new-password" placeholder="Yedek parolası (tekrar)" value={p.b} onChange={(x) => setP({ ...p, b: x.target.value })} aria-label="Yedek parolası tekrar" />
          <button className="btn-primary w-full" disabled={!!busy}><IcDownload size={18} /> Şifreli yedek indir</button>
        </form>
      </Section>
      <Section title="Geri yükle">
        <div className="space-y-3">
          <input ref={file} type="file" accept=".nxbak,application/octet-stream" className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-card file:px-3 file:py-2 file:text-ink" aria-label="Yedek dosyası" />
          <input className="input" type="password" placeholder="Yedek parolası" value={rp} onChange={(x) => setRp(x.target.value)} aria-label="Geri yükleme parolası" />
          <button className="btn-ghost w-full border border-line" disabled={!!busy} onClick={() => void imp()}>Geri yükle</button>
        </div>
      </Section>
      {busy && <p className="px-4 pt-3 text-sm text-accent">{busy}</p>}
      <div className="px-4"><ErrorText>{err}</ErrorText></div>
    </>
  );
}
