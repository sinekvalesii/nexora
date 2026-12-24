// Grup araması (3 kişi, gerçek WebRTC), zamanlanmış mesaj, çıkartma, kanal + davet bağlantısı, yönetim paneli.
// Sunucuyu ADMIN_USERNAMES=<BOSS ortam değişkeni> ile başlatın.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const BASE = process.env.BASE ?? 'http://localhost:8080', out = process.env.OUT ?? '.';
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const errors = []; const ok = (n, v) => { console.log(v ? '✓' : '✗ BAŞARISIZ', n); if (!v) errors.push(n); };
const PW = 'guclu-parola-123', sfx = Date.now().toString(36).slice(-5);
async function user(u, d, path = '') {
  const ctx = await browser.newContext({ locale: 'tr-TR', viewport: { width: 393, height: 851 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, permissions: ['camera', 'microphone', 'clipboard-read', 'clipboard-write'] });
  const p = await ctx.newPage(); p.u = u;
  p.on('pageerror', (e) => errors.push(`[${u}] ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text()) || /Content Security/.test(m.text())) errors.push(`[${u}] ${m.text()}`); });
  await p.goto(BASE + path);
  await p.fill('#r-u', u); await p.fill('#r-d', d); await p.fill('#r-p', PW); await p.fill('#r-c', PW); await p.check('[aria-label^="Kullanım Koşulları"]'); await p.click('button:has-text("Hesap oluştur")'); await p.waitForSelector('text=Sohbetler', { timeout: 30000 });
  return p;
}
const boss = process.env.BOSS;
const A = await user(boss ?? `asli_${sfx}`, 'Aslı Tan'), B = await user(`baris_${sfx}`, 'Barış Kurt'), C = await user(`ceren_${sfx}`, 'Ceren Ay');
const menuNew = async (p) => { await p.click('button[aria-label="Menü"]'); await p.click('[role=menuitem]:has-text("Yeni grup")'); };
await menuNew(A); await A.fill('#g-n', 'Proje Ekibi');
for (const p of [B, C]) { await A.fill('#g-m', p.u); await A.click('button:text-is("Ekle")'); await A.waitForSelector(`text=@${p.u}`); }
await A.click('button:has-text("Grubu oluştur")'); await A.waitForSelector('textarea[aria-label="Mesaj"]');
for (const p of [B, C]) { await p.click('button:has-text("Mesaj istekleri")', { timeout: 15000 }); await p.click('text=Proje Ekibi'); await p.click('button:text-is("Kabul et")'); await p.waitForSelector('textarea[aria-label="Mesaj"]'); }

// ---- grup araması ----
await A.click('[aria-label="Görüntülü grup araması"]');
await B.waitForSelector('text=grup araması başlattı', { timeout: 15000 }); await B.waitForSelector('button[aria-label="Katıl"]'); await B.screenshot({ path: `${out}/g01-ring.png` });
await B.click('button[aria-label="Katıl"]'); await C.waitForSelector('button[aria-label="Sesli katıl"]'); await C.click('button[aria-label="Sesli katıl"]'); // aynı anda katılım (çakışma) + yalnızca ses
const playing = (p, n) => p.waitForFunction((n) => { const v = [...document.querySelectorAll('[data-tile]:not([data-tile=self]) video')].filter((x) => x.videoWidth > 0 && x.currentTime > 0); return document.querySelectorAll('[data-tile]').length === 3 && v.length === n && !document.body.innerText.includes('bağlanıyor'); }, n, { timeout: 30000 }).then(() => true, () => false);
ok('A iki kişiyi görüyor, B görüntülü', await playing(A, 1)); ok('B: A görüntülü', await playing(B, 1)); ok('C (sesli): A ve B görüntülü', await playing(C, 2));
ok('ses kanalları canlı', await A.evaluate(() => [...document.querySelectorAll('[data-peer-audio]')].filter((a) => a.srcObject?.getAudioTracks()[0]?.readyState === 'live').length) === 2);
await A.screenshot({ path: `${out}/g02-call.png` });
await A.click('button[aria-label="Ayrıl"]'); await B.waitForFunction(() => document.querySelectorAll('[data-tile]').length === 2, null, { timeout: 10000 });
ok('ayrılan düştü, kalanlar sürüyor', true);
await A.waitForSelector('text=Grup araması sürüyor'); await A.screenshot({ path: `${out}/g03-joinbar.png` });
await A.click('button:has-text("Grup araması sürüyor")'); ok('şeritten geri katılım', await A.waitForFunction(() => document.querySelectorAll('[data-tile]').length === 3, null, { timeout: 20000 }).then(() => true, () => false));
for (const p of [A, B, C]) { await p.click('button[aria-label="Ayrıl"]'); await p.waitForSelector('button[aria-label="Ayrıl"]', { state: 'detached' }); }
await A.waitForTimeout(800); ok('arama bitince şerit kalktı', await A.locator('text=Grup araması sürüyor').count() === 0 && await B.locator('text=Grup araması sürüyor').count() === 0);

// ---- çıkartma ----
await A.click('button[aria-label="Emoji"]'); await A.click('[role=tab]:has-text("Çıkartma")'); await A.waitForTimeout(250); await A.screenshot({ path: `${out}/g04-stickers.png` });
await A.click('[aria-label="Tebrikler çıkartması"]'); await B.waitForSelector('[data-mid] svg[aria-label="Çıkartma: Tebrikler"]', { timeout: 15000 }); ok('yerleşik çıkartma', true);
const png = await A.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#f43f5e'; x.fillRect(0, 0, 400, 300); x.fillStyle = '#fff'; x.fillRect(100, 100, 200, 80); return c.toDataURL('image/png').split(',')[1]; });
writeFileSync('/tmp/nx-sticker.png', Buffer.from(png, 'base64'));
await A.click('button[aria-label="Emoji"]'); await A.setInputFiles('input[data-sticker]', '/tmp/nx-sticker.png'); await A.click('[aria-label="Çıkartmayı gönder"]');
await B.waitForSelector('[data-mid] img[alt="Çıkartma"]', { timeout: 15000 }); await B.locator('[data-mid] img[alt="Çıkartma"]').click({ button: 'right' }); await B.click('text=Çıkartmalarıma ekle'); ok('fotoğraftan çıkartma, alıcı ekledi', true);

// ---- zamanlanmış ----
await A.fill('textarea[aria-label="Mesaj"]', 'Toplantı başlıyor'); await A.locator('button[aria-label="Gönder"]').click({ button: 'right' }); await A.click('text=Mesajı zamanla'); await A.waitForTimeout(250); await A.screenshot({ path: `${out}/g05-schedule.png` });
await A.click('[role=dialog] >> text=1 saat sonra'); await A.waitForSelector('text=1 zamanlanmış mesaj'); await A.waitForTimeout(400); ok('zamanlanan mesaj alıcıda görünmüyor', await B.locator('text=Toplantı başlıyor').count() === 0);
await A.click('text=1 zamanlanmış mesaj'); await A.waitForSelector('text=Zamanlanmış mesajlar'); await A.click('text=Şimdi gönder'); await B.waitForSelector('text=Toplantı başlıyor', { timeout: 15000 }); ok('şimdi gönder', true);
await A.waitForSelector('text=1 zamanlanmış mesaj', { state: 'detached' });
await A.screenshot({ path: `${out}/g06-chat.png` });

// ---- kanal ----
await A.goBack(); await A.waitForTimeout(200); await menuNew(A); await A.click('[role=tab]:text-is("Kanal")'); await A.fill('#g-n', 'Duyurular'); await A.waitForTimeout(150); await A.screenshot({ path: `${out}/g07-newchannel.png` }); await A.click('button:has-text("Kanalı oluştur")');
await A.waitForSelector('textarea[aria-label="Mesaj"]'); await A.fill('textarea[aria-label="Mesaj"]', 'Kanala hoş geldiniz'); await A.click('button[aria-label="Gönder"]'); await A.waitForSelector('[data-mid] >> text=Kanala hoş geldiniz');
await A.click('header button:has-text("Duyurular")'); const link = (await A.textContent('[data-invite]')).trim(); await A.waitForTimeout(250); await A.screenshot({ path: `${out}/g08-channelinfo.png` });
await B.evaluate((h) => { location.hash = h; }, link.split('#')[1]); await B.waitForSelector('text=davet ediyor'); await B.click('[role=dialog] button:text-is("Katıl")'); await B.waitForSelector('[data-mid] >> text=Kanala hoş geldiniz', { timeout: 15000 });
ok('abone yazamıyor', await B.locator('text=Bu kanala yalnızca yöneticiler yazabilir').count() === 1); ok('adres çubuğunda sır kalmadı', !(await B.evaluate(() => location.href)).includes('davet')); await B.screenshot({ path: `${out}/g09-channel-sub.png` });
// Hesabı olmayan kişi: bağlantı kayıttan sonra da geçerli
const D = await user(`deren_${sfx}`, 'Deren Su', '/#' + link.split('#')[1]); await D.waitForSelector('text=davet ediyor'); await D.click('[role=dialog] button:text-is("Katıl")'); await D.waitForSelector('[data-mid] >> text=Kanala hoş geldiniz', { timeout: 15000 }); ok('kayıttan sonra davetle katılım', true);

// ---- yönetim ----
if (boss) {
  await B.click('header button:has-text("Duyurular")'); await B.keyboard.press('Escape'); await B.goBack(); await B.waitForTimeout(200); await B.click('aside >> text=Proje Ekibi'); await B.locator('[data-mid] >> text=Toplantı başlıyor').click({ button: 'right' }); await B.click('[role=menu] >> text=Bildir'); await B.evaluate(() => [...document.querySelectorAll('[role=dialog] label')].find((l) => l.textContent.includes('Kişiyi engelle')).click()); await B.click('[role=dialog] button:text-is("Bildir")'); await B.waitForSelector('text=Bildirildi');
  await A.goBack(); await A.goBack(); await A.waitForTimeout(250); await A.click('button[aria-label="Menü"]'); await A.click('[role=menuitem]:has-text("Ayarlar")'); await A.click('[role=dialog] button:has-text("Yönetim")'); await A.waitForSelector('text=farklı kişi bildirdi'); await A.waitForTimeout(250); await A.screenshot({ path: `${out}/g10-admin.png` });
  await A.locator('button:text-is("İhlal yok")').first().click(); await A.waitForSelector('text=Kapatıldı'); ok('yönetim paneli', true);
}
console.log('HATALAR:', errors.length ? errors.join('\n') : 'yok'); await browser.close(); process.exit(errors.length ? 1 : 0);
