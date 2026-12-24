// Sohbet listesi eylemleri: sağ tık menüsü, seçim modu, kaydırma, yıldız/sabit/ileti bilgisi (Playwright)
import { chromium } from 'playwright';
const BASE = process.env.BASE ?? 'http://localhost:8080', out = process.env.OUT ?? '.';
const browser = await chromium.launch();
const errors = [];
async function user(name, opts) {
  const ctx = await browser.newContext({ locale: 'tr-TR', ...opts }); const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`)); await p.goto(BASE); return p;
}
const sfx = Date.now().toString(36).slice(-5);
async function register(p, u, d) { await p.fill('#r-u', u); await p.fill('#r-d', d); await p.fill('#r-p', 'guclu-parola-123'); await p.fill('#r-c', 'guclu-parola-123'); await p.check('[aria-label^=\"Kullanım Koşulları\"]'); await p.click('button:has-text("Hesap oluştur")'); await p.waitForSelector('text=Sohbetler', { timeout: 30000 }); }
const A = await user('a', { viewport: { width: 1280, height: 800 } });
const B = await user('b', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const C = await user('c', { viewport: { width: 1280, height: 800 } });
await register(A, `ali_${sfx}`, 'Ali Veli'); await register(B, `bora_${sfx}`, 'Bora Can'); await register(C, `cem_${sfx}`, 'Cem Ak');
for (const [p, peer] of [[A, `bora_${sfx}`], [C, `bora_${sfx}`], [A, `cem_${sfx}`]]) {
  await p.click('button[aria-label="Yeni sohbet"]:visible'); await p.fill('#nc-u', peer); await p.click('[role=dialog] button:text-is("Başlat")');
  await p.fill('textarea[aria-label="Mesaj"]', `merhaba ${peer.split('_')[0]}`); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
}
for (const n of ['Ali Veli', 'Cem Ak']) { await B.click('button:has-text("Mesaj istekleri")', { timeout: 15000 }); await B.click(`text=${n}`); await B.click('button:text-is("Kabul et")'); await B.waitForSelector('textarea[aria-label="Mesaj"]'); await B.click('button[aria-label="Geri"]:visible'); await B.waitForSelector(`aside >> text=${n}`); }

// Masaüstü: sağ tık menüsü → sabitle, sessize al (süre), arşivle + geri al
await A.click('aside >> text=Cem Ak', { button: 'right' });
await A.screenshot({ path: `${out}/l01-row-menu.png` });
await A.click('[role=menuitem]:has-text("Sohbeti sabitle")');
await A.click('aside >> text=Cem Ak', { button: 'right' });
await A.click('[role=menuitem]:has-text("Bildirimleri sessize al")'); await A.click('text=1 hafta'); await A.click('[role=dialog] button:has-text("Sessize al")');
await A.click('aside >> text=Bora Can', { button: 'right' });
await A.click('[role=menuitem]:has-text("Arşivle")');
await A.waitForSelector('text=Sohbet arşivlendi'); await A.waitForSelector('aside >> text=Arşivlenmiş');
await A.click('button:has-text("Geri al")');
await A.waitForSelector('aside >> text=Bora Can');
// Okunmadı olarak işaretle
await A.click('aside >> text=Bora Can', { button: 'right' });
await A.click('[role=menuitem]:has-text("Okunmadı olarak işaretle")');
await A.waitForSelector('[aria-label="okunmadı olarak işaretli"]');
await A.screenshot({ path: `${out}/l02-list-flags.png` });

// Mobil: uzun bas → seçim modu → arşivle
const touch = async (sel, steps) => B.evaluate(([sel, steps]) => new Promise(async (res) => {
  const el = document.evaluate(sel, document, null, 9, null).singleNodeValue.closest('button');
  const r = el.getBoundingClientRect(); const mk = (x) => new Touch({ identifier: 1, target: el, clientX: r.left + x, clientY: r.top + r.height / 2 });
  let x = 60; el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [mk(x)], changedTouches: [mk(x)] }));
  for (const s of steps) { await new Promise((z) => setTimeout(z, s.wait ?? 16)); if (s.dx !== undefined) { x += s.dx; el.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [mk(x)], changedTouches: [mk(x)] })); } }
  el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [mk(x)] })); res();
}), [sel, steps]);
await touch("//span[text()='Ali Veli']", [{ wait: 600 }]);
await B.waitForSelector('text=1', { timeout: 5000 });
await B.screenshot({ path: `${out}/l03-select-mode.png` });
await B.click('button[aria-label="Arşivle"]');
await B.waitForSelector('text=Arşivlenmiş');
// Kaydırma: sola kaydır → arşivle
await touch("//span[text()='Cem Ak']", Array.from({ length: 8 }, () => ({ dx: -18 })));
await B.waitForSelector('text=Sohbet arşivlendi', { timeout: 5000 });
const visible = await B.locator('aside >> text=Cem Ak').count();
console.log('kaydırarak arşivlendi:', visible === 0);

// Mesaj: yıldız, sabitle, bilgi
await A.click('aside >> text=Bora Can');
await A.click('[data-mid] p:has-text("merhaba bora")', { button: 'right' });
await A.click('button:has-text("Yıldızla")');
await A.click('[data-mid] p:has-text("merhaba bora")', { button: 'right' });
await A.click('button:has-text("Sabitle")');
await A.waitForSelector('text=Sabitlenmiş mesaj');
await A.click('[data-mid] p:has-text("merhaba bora")', { button: 'right' });
await A.click('button:has-text("Bilgi")');
await A.waitForSelector('text=İleti bilgisi');
await A.screenshot({ path: `${out}/l04-msg-info.png` });
await A.keyboard.press('Escape');
await A.click('button[aria-label="Menü"]'); await A.click('[role=menuitem]:has-text("Yıldızlı mesajlar")');
await A.waitForSelector('aside >> text=merhaba bora');
await A.screenshot({ path: `${out}/l05-starred.png` });
console.log('HATALAR:', errors.length ? errors.join('\n') : 'yok');
await browser.close();
