// Tarayıcı duman testi (Playwright). Kullanım: npx playwright install chromium && BASE=http://localhost:8080 node tools/ui-smoke.mjs
import { chromium } from 'playwright';
const BASE = process.env.BASE ?? 'http://localhost:8080';
const out = process.env.OUT ?? '.';
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const errors = [];
async function user(name, viewport) {
  const ctx = await browser.newContext({ viewport, locale: 'tr-TR' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' || /Content Security Policy/.test(m.text())) errors.push(`[${name}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${name}] pageerror ${e.message}`));
  await page.goto(BASE);
  return { ctx, page };
}
const suffix = Date.now().toString(36).slice(-5);
const A = await user('alice', { width: 1280, height: 800 });
await A.page.screenshot({ path: `${out}/01-register.png` });
await A.page.fill('#r-u', `alice_${suffix}`); await A.page.fill('#r-d', 'Alice Yılmaz');
await A.page.fill('#r-p', 'alice-guclu-parola'); await A.page.fill('#r-c', 'alice-guclu-parola');
await A.page.check('[aria-label^=\"Kullanım Koşulları\"]'); await A.page.click('button:has-text("Hesap oluştur")');
await A.page.waitForSelector('text=Henüz sohbetiniz yok', { timeout: 30000 });

const B = await user('bob', { width: 390, height: 844 });
await B.page.fill('#r-u', `bob_${suffix}`); await B.page.fill('#r-d', 'Bob Demir');
await B.page.fill('#r-p', 'bob-guclu-parola-1'); await B.page.fill('#r-c', 'bob-guclu-parola-1');
await B.page.check('[aria-label^=\"Kullanım Koşulları\"]'); await B.page.click('button:has-text("Hesap oluştur")');
await B.page.waitForSelector('text=Henüz sohbetiniz yok', { timeout: 30000 });

await A.page.click('button[aria-label="Yeni sohbet"]:visible');
await A.page.fill('#nc-u', `bob_${suffix}`); await A.page.click('[role=dialog] button:text-is("Başlat")');
await A.page.waitForSelector('textarea[aria-label="Mesaj"]');
await A.page.fill('textarea[aria-label="Mesaj"]', 'Merhaba Bob! Bu mesaj uçtan uca şifreli 🔐 https://example.com');
await A.page.keyboard.press('Enter');
await B.page.click('button:has-text("Mesaj istekleri")', { timeout: 15000 });
await B.page.waitForSelector('text=Alice Yılmaz', { timeout: 15000 });
await B.page.screenshot({ path: `${out}/02-mobile-list.png` });
await B.page.click('text=Alice Yılmaz');
await B.page.waitForSelector('[data-mid] >> text=Merhaba Bob!'); await B.page.screenshot({ path: `${out}/02b-request.png` });
await B.page.click('button:text-is("Kabul et")'); await B.page.waitForSelector('textarea[aria-label="Mesaj"]');
await B.page.fill('textarea[aria-label="Mesaj"]', 'Selam Alice, mesajın geldi.');
await B.page.keyboard.press('Enter');
await A.page.waitForSelector('[data-mid] >> text=Selam Alice, mesajın geldi.', { timeout: 15000 });
await A.page.waitForSelector('[aria-label="okundu"]', { timeout: 15000 });
// Dosya gönderimi
await A.page.setInputFiles('input[type=file]:not([accept])', { name: 'not.txt', mimeType: 'text/plain', buffer: Buffer.from('gizli dosya içeriği') });
await B.page.waitForSelector('text=not.txt', { timeout: 15000 });
// Görsel
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAV0lEQVR4Xu3RAQkAIQAEQTXKB7OtveRTLMJMgjt2fmePl62Xx/8cqClQU6CmQE2BmgI1BWoK1BSoKVBToKZATYGaAjUFagrUFKgpUFOgpkBNgZoCNQVqF95mAaVMQJu5AAAAAElFTkSuQmCC', 'base64');
await A.page.setInputFiles('input[type=file][accept]', { name: 'foto.png', mimeType: 'image/png', buffer: png });
await B.page.waitForSelector('[aria-label="Fotoğrafı aç"] img:not(.blur-lg)', { timeout: 15000 }).catch(async (e) => { await B.page.screenshot({ path: out + '/fail-b.png' }); await A.page.screenshot({ path: out + '/fail-a.png' }); console.log('HATALAR:', errors.join('\n')); throw e; });
await A.page.waitForTimeout(800);
await A.page.screenshot({ path: `${out}/03-desktop-chat.png` });
await B.page.screenshot({ path: `${out}/04-mobile-chat.png` });
// Mesaj menüsü
await B.page.locator('[data-mid] p:has-text("Merhaba Bob")').first().click({ button: 'right' });
await B.page.screenshot({ path: `${out}/05-menu.png` });
await B.page.click('button[aria-label="👍 tepkisi"]');
await A.page.waitForSelector('text=👍', { timeout: 10000 });
// Ayarlar / güvenlik
await A.page.click('button[aria-label="Menü"]'); await A.page.click('[role=menuitem]:has-text("Ayarlar")');
await A.page.click('text=Güvenlik merkezi'); await A.page.waitForTimeout(300);
await A.page.screenshot({ path: `${out}/06-security.png` });
await A.page.click('[role=dialog] button[aria-label="Geri"]'); await A.page.click('text=Bağlı cihazlar'); await A.page.waitForTimeout(500);
await A.page.screenshot({ path: `${out}/07-devices.png` });
await A.page.click('[role=dialog] button[aria-label="Geri"]'); await A.page.click('[role=dialog] button[aria-label="Geri"]');
// Güvenlik numarası
await A.page.click('header button:has-text("Bob Demir")');
await A.page.click('text=Güvenlik numarasını doğrula');
await A.page.waitForSelector('[aria-label="Güvenlik numarası"]').catch(async (e) => { await A.page.screenshot({ path: out + '/fail-a.png' }); console.log('HATALAR:', errors.join('|')); throw e; });
await A.page.screenshot({ path: `${out}/08-safety.png` });
await A.page.keyboard.press('Escape');
// Kilit
await A.page.click('button[aria-label="Menü"]'); await A.page.click('[role=menuitem]:has-text("Kilitle")');
await A.page.waitForSelector('text=Nexora kilitli');
await A.page.fill('input[aria-label="Parola"]', 'yanlis'); await A.page.click('button:has-text("Kilidi aç")');
await A.page.waitForSelector('text=Parola hatalı');
await A.page.fill('input[aria-label="Parola"]', 'alice-guclu-parola'); await A.page.click('button:has-text("Kilidi aç")');
await A.page.waitForSelector('text=Bob Demir', { timeout: 20000 });
await A.page.screenshot({ path: `${out}/09-unlocked.png` });
// Grup
await A.page.click('button[aria-label="Menü"]'); await A.page.click('[role=menuitem]:has-text("Yeni grup")');
await A.page.fill('#g-n', 'Nexora Ekibi'); await A.page.fill('#g-m', `bob_${suffix}`); await A.page.click('button:has-text("Ekle")');
await A.page.waitForSelector(`text=@bob_${suffix}`); await A.page.click('button:has-text("Grubu oluştur")');
await A.page.waitForSelector('textarea[aria-label="Mesaj"]');
await A.page.fill('textarea[aria-label="Mesaj"]', 'Gruba hoş geldiniz'); await A.page.keyboard.press('Enter');
await B.page.click('button[aria-label="Geri"]').catch(() => {});
await B.page.waitForSelector('text=Nexora Ekibi', { timeout: 15000 });
await B.page.click('text=Nexora Ekibi'); await B.page.waitForSelector('text=Gruba hoş geldiniz');
await B.page.screenshot({ path: `${out}/10-mobile-group.png` });
// Cihaz eşleştirme (UI): yeni cihaz QR gösterir, Alice kodu girer
const C = await user('alice2', { width: 1280, height: 800 });
await C.page.click('[role=tab]:has-text("Cihaz bağla")');
await C.page.fill('#k-a', 'cihaz-parola-1'); await C.page.fill('#k-b', 'cihaz-parola-1');
await C.page.click('button:has-text("QR kodu göster")');
await C.page.waitForSelector('img[alt="Cihaz eşleştirme QR kodu"]', { timeout: 15000 });
await C.page.screenshot({ path: `${out}/11-link-qr.png` });
await C.page.click('summary:has-text("Kamera yok mu?")');
const code = await C.page.inputValue('input[aria-label="Eşleştirme kodu"]');
await A.page.click('button[aria-label="Menü"]'); await A.page.click('[role=menuitem]:has-text("Ayarlar")'); await A.page.click('text=Bağlı cihazlar');
await A.page.click('button:has-text("Cihaz bağla")');
await A.page.click('summary:has-text("Kodu elle gir")');
await A.page.fill('input[aria-label="Kod"]', code); await A.page.click('[role=dialog] button:text-is("Tamam")');
await C.page.waitForSelector('text=Bob Demir', { timeout: 30000 });
await C.page.screenshot({ path: `${out}/12-linked-device.png` });
await B.page.fill('textarea[aria-label="Mesaj"]', 'iki cihaza mesaj'); await B.page.keyboard.press('Enter');
await C.page.waitForSelector('text=Nexora Ekibi', { timeout: 15000 });
await C.page.click('text=Nexora Ekibi'); await C.page.waitForSelector('text=iki cihaza mesaj', { timeout: 15000 });
console.log('HATALAR:', errors.length ? errors.join('\n') : 'yok');
await browser.close();
