// Durum, tek görüntülemelik medya ve görüntülü arama için tarayıcı testi (Playwright, sahte kamera/mikrofon).
// Kullanım: BASE=http://localhost:8080 node tools/ui-features.mjs
import { chromium } from 'playwright';
const BASE = process.env.BASE ?? 'http://localhost:8080';
const out = process.env.OUT ?? '.';
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
async function user(name, viewport) {
  const ctx = await browser.newContext({ viewport, locale: 'tr-TR', permissions: ['camera', 'microphone'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/409|Failed to load resource/.test(m.text())) errors.push(`[${name}] ${m.text()}`); });
  await page.goto(BASE);
  return page;
}
const sfx = Date.now().toString(36).slice(-5);
async function register(p, u, d) {
  await p.fill('#r-u', u); await p.fill('#r-d', d); await p.fill('#r-p', 'guclu-parola-123'); await p.fill('#r-c', 'guclu-parola-123');
  await p.check('[aria-label^=\"Kullanım Koşulları\"]'); await p.click('button:has-text("Hesap oluştur")'); await p.waitForSelector('text=Sohbetler', { timeout: 30000 });
}
const A = await user('alice', { width: 1280, height: 800 });
const B = await user('bob', { width: 390, height: 844 });
await register(A, `ayse_${sfx}`, 'Ayşe Kaya'); await register(B, `burak_${sfx}`, 'Burak Şen');
await A.click('button[aria-label="Yeni sohbet"]:visible'); await A.fill('#nc-u', `burak_${sfx}`); await A.click('[role=dialog] button:text-is("Başlat")');
await A.fill('textarea[aria-label="Mesaj"]', 'Selam Burak'); await A.keyboard.press('Enter');
await B.click('button:has-text("Mesaj istekleri")', { timeout: 15000 }); await B.click('text=Ayşe Kaya'); await B.waitForSelector('[data-mid] >> text=Selam Burak'); await B.click('button:text-is("Kabul et")');
await B.fill('textarea[aria-label="Mesaj"]', 'Selam Ayşe'); await B.click('button[aria-label="Gönder"]');
await A.waitForSelector('text=Selam Ayşe');

// --- Durum ---
await A.click('button[aria-label="Durum"]:visible');
await A.click('button[aria-label="Yazılı durum"]:visible');
await A.fill('textarea[aria-label="Durum metni"]', 'Bugün harika bir gün ☀️');
await A.screenshot({ path: `${out}/f01-status-compose.png` });
await A.click('button[aria-label="Paylaş"]');
await A.waitForSelector('text=Durumum');
await B.click('button[aria-label="Geri"]');
await B.click('nav button:has-text("Durum")');
await B.waitForSelector('text=Son güncellemeler', { timeout: 15000 });
await B.screenshot({ path: `${out}/f02-status-list.png` });
await B.click('button:has-text("Ayşe Kaya")');
await B.waitForSelector('text=Bugün harika bir gün');
await B.waitForTimeout(1500);
await B.screenshot({ path: `${out}/f03-status-view.png` });
await B.click('button[aria-label="Kapat"]');
await B.waitForSelector('text=Görülen güncellemeler');
await A.waitForSelector('text=/1 görüntüleme/', { timeout: 15000 });
await A.screenshot({ path: `${out}/f04-my-status.png` });

// --- Tek görüntülemelik ---
await A.click('button[aria-label="Sohbetlere dön"]');
await A.click('text=Burak Şen');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGAAAABICAIAAACGBWc0AAABaElEQVR4Xu2aUUoDMRgGU/FOgldTEB88nIfxDj4EykLt1u6f+ULDzHuTZnbSXbo5vb/+NLnOk3L2UZCCaliQBdWwIAuqYUEWVMOCLKiGBVlQDQuyoBrPtY+P4ePr5dpAn2/fY+Y4ymniH2Y7Xi6ZZWqOoLvUbMlrSgs6rGaWpuhdbIid1oaN8x9ygkbZ6YwdbYeQIGI9xJiXJARxK+FGPoMLotdAj88Kor994PeIFbQAoKBMPnREoKA1oAQl80EjogQtg4JugAjK7y9ulyGCVkJBM7bYSliQBdWwIAuqYUEzCsq/nOkQ81rQjIJWgiqIqH0faEZK0DKAgqBL+ifcXKCgNWAFcRd2CzoLKwh6NonZaY0XhDpC2+ngBXHPuAE7OUHDO8rYiQoa6Chmp7X4EbzO4dceSTWd9BnFLXdpyquZL+iM56QfmNBt/nFR0A0UpKAaFmRBNSzIgmpYkAXVsCALqmFBFlTjFyc2WKP7UOKHAAAAAElFTkSuQmCC', 'base64');
await A.setInputFiles('input[data-once]', { name: 'gizli.png', mimeType: 'image/png', buffer: png });
await B.click('nav button:has-text("Sohbetler")'); await B.click('text=Ayşe Kaya');
await B.waitForSelector('text=Görüntülemek için dokunun', { timeout: 15000 });
await B.screenshot({ path: `${out}/f05-viewonce-bubble.png` });
await B.click('text=Görüntülemek için dokunun');
await B.waitForSelector('[aria-label="Tek görüntülemelik medya"] img');
await B.click('[aria-label="Tek görüntülemelik medya"] button[aria-label="Kapat"]');
await B.waitForSelector('[data-mid] >> text=Açıldı');
await A.waitForSelector('[data-mid] >> text=Açıldı', { timeout: 15000 });

// --- Görüntülü arama ---
await A.click('button[aria-label="Görüntülü arama"]');
await B.waitForSelector('text=Gelen görüntülü arama', { timeout: 20000 });
await B.screenshot({ path: `${out}/f06-incoming.png` });
await B.click('button[aria-label="Yanıtla"]');
const active = /^\d+:\d\d$/;
await A.waitForFunction((re) => [...document.querySelectorAll('[role=dialog] p')].some((p) => new RegExp(re).test(p.textContent.trim())), active.source, { timeout: 20000 });
await B.waitForFunction((re) => [...document.querySelectorAll('[role=dialog] p')].some((p) => new RegExp(re).test(p.textContent.trim())), active.source, { timeout: 20000 });
await A.waitForTimeout(2500);
const remoteOk = await A.evaluate(() => { const v = [...document.querySelectorAll('video')].find((x) => !x.muted); return !!v && v.videoWidth > 0; });
await A.screenshot({ path: `${out}/f07-call-desktop.png` }); await B.screenshot({ path: `${out}/f08-call-mobile.png` });
await B.click('button[aria-label="Sessiz"]');
await A.click('button[aria-label="Kapat"]');
await A.waitForSelector('text=/Giden görüntülü arama/', { timeout: 15000 });
await B.waitForSelector('text=/Gelen görüntülü arama ·/', { timeout: 15000 });
// Sesli arama reddedilir
await B.click('button[aria-label="Sesli arama"]');
await A.waitForSelector('text=Gelen sesli arama', { timeout: 20000 });
await A.click('button[aria-label="Reddet"]');
await B.waitForSelector('text=/Sesli arama · Reddedildi/', { timeout: 15000 });
await B.screenshot({ path: `${out}/f09-call-log.png` });
console.log('UZAK VİDEO:', remoteOk ? 'alındı' : 'YOK');
console.log('HATALAR:', errors.length ? errors.join('\n') : 'yok');
await browser.close();
