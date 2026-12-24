// Yeni özellikler, mobil görünüm (Android uygulamasının gösterdiği ekran): istek, anket, bahsetme, biçim, çoklu seçim, klasör,
// kilitli sohbet, kendime notlar, açık kal, geri tuşu, profil bağlantısı, bildirim, yasal sayfalar.
import { chromium } from 'playwright';
const BASE = process.env.BASE ?? 'http://localhost:8080', out = process.env.OUT ?? '.';
const browser = await chromium.launch();
const errors = [];
const ok = (n, v) => { console.log(v ? '✓' : '✗ BAŞARISIZ', n); if (!v) errors.push(n); };
async function user(name, opts, perms = []) {
  const ctx = await browser.newContext({ locale: 'tr-TR', permissions: perms, ...opts }); const p = await ctx.newPage(); p.nxCtx = ctx;
  p.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
  p.on('console', (m) => { if ((m.type() === 'error' || /Content Security/.test(m.text())) && !/Failed to load resource|incognito/.test(m.text())) errors.push(`[${name}] ${m.text()}`); });
  await p.goto(BASE); return p;
}
const sfx = Date.now().toString(36).slice(-5), PW = 'guclu-parola-123';
async function register(p, u, d) { await p.fill('#r-u', u); await p.fill('#r-d', d); await p.fill('#r-p', PW); await p.fill('#r-c', PW); await p.click('button:has-text("Hesap oluştur")'); await p.waitForSelector('text=/kabul edin/'); await p.check('[aria-label^="Kullanım Koşulları"]'); await p.click('button:has-text("Hesap oluştur")'); await p.waitForSelector('text=Sohbetler', { timeout: 30000 }); }
const phone = { viewport: { width: 393, height: 851 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const A = await user('a', phone, ['notifications', 'clipboard-read', 'clipboard-write']), B = await user('b', phone);
const ua = `zeynep_${sfx}`, ub = `mert.${sfx}`;
await register(A, ua, 'Zeynep Ak'); await register(B, ub, 'Mert Can');
await B.screenshot({ path: `${out}/m00-empty.png` });
const say = async (p, t) => { await p.fill('textarea[aria-label="Mesaj"]', t); await p.click('button[aria-label="Gönder"]'); };
const menu = async (p, t) => { await p.locator(`[data-mid]:has-text("${t}") p, [data-mid]:has-text("${t}") code`).first().click({ button: 'right' }); };

// Profil bağlantısı (kullanıcı adında nokta) → sohbet
await A.goto(`${BASE}/u/${ub}`); await A.fill('input[aria-label="Parola"]', PW); await A.check('text=Bu cihazda açık kal'); await A.click('button:has-text("Kilidi aç")');
await A.waitForSelector('textarea[aria-label="Mesaj"]', { timeout: 30000 });
ok('profil bağlantısı sohbeti açtı', await A.locator('header >> text=Mert Can').count() > 0);
await say(A, 'Selam! *Kalın*, _italik_, ~çizik~, `kod` ve ||sürpriz parti|| https://example.com');
await B.click('button:has-text("Mesaj istekleri")', { timeout: 15000 }); await B.click('text=Zeynep Ak');
await B.waitForSelector('strong:has-text("Kalın")'); await B.screenshot({ path: `${out}/m01-request.png` });
ok('gizli metin örtülü', await B.locator('[aria-label^="Gizli metin"]').count() === 1);
await B.click('button:text-is("Kabul et")'); await B.waitForSelector('textarea[aria-label="Mesaj"]');
await B.click('[aria-label^="Gizli metin"]'); ok('gizli metin açıldı', await B.locator('[aria-label^="Gizli metin"]').count() === 0);
await say(B, 'Merhaba Zeynep'); await A.waitForSelector('text=Merhaba Zeynep');

// Geri tuşu: menü → sohbet → liste
await menu(A, 'Merhaba Zeynep'); await A.waitForSelector('[role=menu]'); await A.goBack(); await A.waitForSelector('[role=menu]', { state: 'detached' });
ok('geri tuşu menüyü kapattı, sohbet açık', await A.locator('textarea[aria-label="Mesaj"]').isVisible());
await A.goBack(); await A.waitForSelector('nav >> text=Sohbetler'); ok('geri tuşu sohbeti kapattı', !(await A.locator('textarea[aria-label="Mesaj"]').isVisible()));

// Açık kal: yenileyince parola yok
await A.reload(); await A.waitForSelector('aside >> text=Mert Can', { timeout: 20000 }); ok('açık kal: parola sorulmadı', true);

// Grup, bahsetme, anket
await A.click('button[aria-label="Menü"]'); await A.click('[role=menuitem]:has-text("Yeni grup")');
await A.fill('#g-n', 'Hafta Sonu'); await A.fill('#g-m', ub); await A.click('button:text-is("Ekle")'); await A.waitForSelector(`text=@${ub}`); await A.click('button:has-text("Grubu oluştur")');
await A.waitForSelector('textarea[aria-label="Mesaj"]');
await A.fill('textarea[aria-label="Mesaj"]', 'Hey @me'); await A.click('[role=listbox] >> text=Mert Can');
ok('bahsetme tamamlandı', (await A.inputValue('textarea[aria-label="Mesaj"]')) === `Hey @${ub} `);
await A.locator('button[aria-label="Gönder"]').click({ button: 'right' }); await A.click('text=Sessiz gönder');
await A.waitForSelector('[aria-label="sessiz"]');
await A.click('button[aria-label="Ekle"]'); await A.click('[role=menuitem]:has-text("Anket")');
await A.fill('#pl-q', 'Nerede buluşalım?'); await A.fill('[aria-label="Seçenek 1"]', 'Kadıköy'); await A.fill('[aria-label="Seçenek 2"]', 'Beşiktaş'); await A.fill('[aria-label="Seçenek 3"]', 'Moda sahili');
await A.click('[role=dialog] button:text-is("Gönder")');
await B.goBack(); await B.waitForSelector('[aria-label="sizden bahsedildi"]', { timeout: 15000 }); await B.screenshot({ path: `${out}/m02-list-mention.png` });
await B.click('text=Hafta Sonu'); await B.click('button:has-text("Moda sahili")'); await A.waitForSelector('text=1 kişi oy verdi', { timeout: 15000 });
await A.click('button:has-text("Kadıköy")'); await B.waitForSelector('text=2 kişi oy verdi', { timeout: 15000 });
await A.click('text=2 kişi oy verdi'); await A.waitForSelector('text=Anket sonuçları'); await A.goBack(); await A.waitForSelector('text=Anket sonuçları', { state: 'detached' });
await A.waitForTimeout(300); await A.screenshot({ path: `${out}/m03-poll.png` });

// Çoklu seçim → ilet
await A.goBack(); await A.click('aside >> text=Mert Can'); await menu(A, 'Merhaba Zeynep'); await A.screenshot({ path: `${out}/m04-menu.png` });
await A.click('[role=menu] >> text=Seç'); await A.locator('[aria-label="Mesajı seç"]').first().click(); await A.screenshot({ path: `${out}/m05-select.png` });
await A.click('[aria-label="Seçilenleri ilet"]'); await A.click('[role=dialog] >> text=Hafta Sonu'); await A.waitForSelector('text=İletildi');
await B.waitForSelector('[data-mid]:has-text("İletildi")', { timeout: 15000 }); ok('çoklu iletme', await B.locator('[data-mid]:has-text("İletildi")').count() === 2);

// Kendime notlar, klasör, kilitli sohbet
await A.goBack(); await A.waitForTimeout(150);
await A.click('button[aria-label="Menü"]'); await A.click('[role=menuitem]:has-text("Kendime notlar")'); await say(A, 'Süt al'); await A.waitForSelector('[data-mid] [aria-label="okundu"]'); ok('kendime notlar', true); await A.goBack();
await A.click('[aria-label="Klasörleri düzenle"]'); await A.fill('#fd-n', 'Arkadaşlar'); await A.check('[role=dialog] label:has-text("Mert Can") input'); await A.click('button:text-is("Kaydet")');
await A.click('[role=tab]:has-text("Arkadaşlar")'); await A.waitForSelector('aside >> text=Hafta Sonu', { state: 'detached' }); ok('klasör filtresi', await A.locator('aside >> text=Mert Can').count() === 1);
await A.screenshot({ path: `${out}/m06-folder.png` }); await A.click('[role=tab]:has-text("Tümü")');
await A.click('aside >> text=Mert Can', { button: 'right' }); await A.click('[role=menuitem]:has-text("Sohbeti kilitle")'); await A.waitForSelector('text=Sohbet kilitlendi');
await A.waitForTimeout(200); ok('kilitli sohbet listede yok', await A.locator('aside >> text=Mert Can').count() === 0);
await A.click('button[aria-label="Menü"]'); await A.click('[role=menuitem]:has-text("Kilitli sohbetler")');
await A.fill('[aria-label="Kilit parolası"]', 'yanlis'); await A.click('[role=dialog] button:text-is("Aç")'); await A.waitForSelector('text=Parola hatalı');
await A.fill('[aria-label="Kilit parolası"]', PW); await A.click('[role=dialog] button:text-is("Aç")'); await A.waitForSelector('aside >> text=Mert Can'); ok('parola ile açıldı', true);
await A.goBack();

// Ayarlar
const go = async (t) => { await A.click('button[aria-label="Menü"]'); await A.click('[role=menuitem]:has-text("Ayarlar")'); await A.click(`[role=dialog] button:has-text("${t}")`); await A.waitForTimeout(300); };
await go('Sohbetler'); await A.click('button:text-is("Okyanus")'); await A.locator('[aria-label="Mesaj yazı boyutu"]').fill('18'); await A.screenshot({ path: `${out}/m07-look.png` });
await A.goBack(); await A.waitForSelector('[role=dialog] >> text=Gizlilik'); await A.goBack(); await A.waitForSelector('[role=dialog]', { state: 'detached' }); ok('geri tuşu ayarları kapattı', true);
await go('Depolama'); await A.waitForSelector('text=/Medya .* Mesajlar/'); await A.goBack(); await A.goBack(); await A.waitForTimeout(150);
await A.click('button[aria-label="Menü"]'); await A.click('[role=menuitem]:has-text("Ayarlar")'); await A.click('[role=dialog] button:has-text("Zeynep Ak")'); await A.click('text=QR göster'); await A.waitForSelector('img[alt="Profil QR kodu"]'); await A.waitForTimeout(300); await A.screenshot({ path: `${out}/m08-profile.png` }); await A.goBack(); await A.goBack();
await A.click('aside >> text=Hafta Sonu'); await A.waitForTimeout(300); await A.screenshot({ path: `${out}/m09-wallpaper.png` });

// Bildir
await menu(B, 'Hey @'); await B.click('[role=menu] >> text=Bildir'); await B.click('text=Çocuk güvenliği'); await B.waitForTimeout(250); await B.screenshot({ path: `${out}/m10-report.png` });
await B.uncheck('[role=dialog] label:has-text("Kişiyi engelle") input', { force: true }); await B.click('[role=dialog] button:text-is("Bildir")'); await B.waitForSelector('text=Bildirildi'); ok('bildirim gönderildi', true);

// Service worker push: kapalıyken bildirim (DevTools üzerinden gerçek push olayı)
const cdp = await A.nxCtx.newCDPSession(A); await cdp.send('ServiceWorker.enable').catch(() => {});
let regId; cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { regId = e.registrations[0]?.registrationId ?? regId; });
await cdp.send('ServiceWorker.disable'); await cdp.send('ServiceWorker.enable'); await A.waitForTimeout(500);
const blank = await A.nxCtx.newPage(); await blank.goto('about:blank'); await blank.bringToFront();
await A.evaluate(() => { Object.defineProperty(document, 'x', { value: 1 }); });
for (const t of ['msg', 'call']) await cdp.send('ServiceWorker.deliverPushMessage', { origin: BASE, registrationId: regId, data: JSON.stringify({ t }) }).catch((e) => errors.push(e.message));
await A.waitForTimeout(800);
const notes = await A.evaluate(async () => (await (await navigator.serviceWorker.getRegistration()).getNotifications()).map((n) => [n.tag, n.body]));
console.log('bildirimler:', JSON.stringify(notes)); await blank.close();

// Yasal sayfalar
const L = await A.nxCtx.newPage(); L.on('console', (m) => { if (m.type() === 'error') errors.push('[yasal] ' + m.text()); });
for (const p of ['gizlilik', 'kosullar', 'cocuk-guvenligi', 'hesap-silme']) { const r = await L.goto(`${BASE}/${p}`); ok(`/${p}`, r.status() === 200 && (await L.locator('h1').count()) === 1); }
await L.goto(`${BASE}/gizlilik`); await L.screenshot({ path: `${out}/m11-privacy.png` });
await L.goto(BASE); ok('yasal sayfa kabuk önbelleğini bozmadı', await L.waitForSelector('#root *', { timeout: 10000 }).then(() => true, () => false));
console.log('HATALAR:', errors.length ? errors.join('\n') : 'yok');
await browser.close(); process.exit(errors.length ? 1 : 0);
