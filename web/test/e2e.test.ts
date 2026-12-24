// Uçtan uca şifreleme testi: gerçek sunucu + gerçek PostgreSQL + gerçek Signal Protocol istemcileri.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import WS from 'ws';
import { buildApp } from '../../server/src/app';
import { createPool, migrate } from '../../server/src/db';
import { Api, Transport } from '../src/lib/api';
import { vaultConfig } from '../src/crypto/vault';
import * as A from '../src/core/account';
import type { Engine } from '../src/core/engine';
import { createBackup, readBackup } from '../src/crypto/backup';

const ORIGIN = 'http://localhost:5173';
const DB = process.env.TEST_DATABASE_URL ?? 'postgres://nexora:nexora_dev@localhost:5432/nexora_test';
let app: any, db: any, base = '';
const engines: Engine[] = [];

function transport(): Transport {
  let cookie = '';
  return {
    base,
    fetch: async (url, init: any = {}) => {
      const headers = { ...(init.headers ?? {}), origin: ORIGIN, ...(cookie ? { cookie } : {}) };
      const res = await fetch(url, { ...init, headers });
      const sc = res.headers.getSetCookie?.() ?? [];
      for (const c of sc) if (c.startsWith('nx=')) cookie = c.split(';')[0];
      return res;
    },
    openSocket: (url) => new WS(url, { headers: { origin: ORIGIN, cookie } }) as unknown as WebSocket,
  };
}
const waitFor = async (fn: () => boolean | Promise<boolean>, ms = 15000) => {
  const t = Date.now();
  while (!(await fn())) { if (Date.now() - t > ms) throw new Error('zaman aşımı'); await new Promise((r) => setTimeout(r, 50)); }
};
let n = 0;
const uname = (p: string) => `${p}${Date.now().toString(36)}${n++}`;

async function newUser(name: string) {
  vaultConfig.dbName = `test-${name}-${n++}`;
  const api = new Api(transport());
  const u = uname(name);
  const e = await A.register(api, { username: u, displayName: name, password: 'test-parolasi-123' });
  await e.start(); engines.push(e);
  await e.updateSettings({ messageRequests: false }); // istek akışı ayrı testte
  return { e, api, username: u };
}
async function allRowsText(): Promise<string> {
  const parts: string[] = [];
  for (const t of ['users', 'devices', 'prekeys', 'envelopes', 'media', 'provisioning', 'reports']) {
    const { rows } = await db.query(`SELECT * FROM ${t}`);
    parts.push(JSON.stringify(rows, (_k, v) => (v?.type === 'Buffer' ? Buffer.from(v.data).toString('latin1') : v)));
  }
  return parts.join('\n');
}

beforeAll(async () => {
  db = createPool(DB);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(db);
  app = await buildApp({ databaseUrl: DB, origin: ORIGIN, cookieSecure: false, logLevel: 'warn', rateLimitMax: 100000, authRateMax: 100000 }, db);
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${app.server.address().port}`;
});
afterAll(async () => { engines.forEach((e) => e.stop()); await new Promise((r) => setTimeout(r, 500)); await app.close(); await new Promise((r) => setTimeout(r, 300)); await db.end(); });

describe('Nexora E2EE', () => {
  let alice: Awaited<ReturnType<typeof newUser>>, bob: Awaited<ReturnType<typeof newUser>>, carol: Awaited<ReturnType<typeof newUser>>;
  let convAB = '';

  it('kayıt ve ilk mesaj: sunucu düz metni hiçbir tabloda görmez', async () => {
    alice = await newUser('alice'); bob = await newUser('bob'); carol = await newUser('carol');
    await waitFor(() => alice.e.connection === 'online' && bob.e.connection === 'online');
    bob.e.stop(); // mesaj sunucuda kuyrukta beklesin
    convAB = await alice.e.startDirect(bob.username);
    const secret = 'GIZLI-MESAJ-merhaba-bob-🔐';
    await alice.e.sendMessage(convAB, { text: secret });
    const dump = await allRowsText();
    expect(dump).not.toContain('GIZLI-MESAJ');
    expect(dump).not.toContain(Buffer.from('GIZLI-MESAJ').toString('base64').slice(0, 12));
    const { rows } = await db.query('SELECT type FROM envelopes');
    expect(rows.some((r: any) => r.type === 3)).toBe(true); // PreKeyWhisperMessage (X3DH)

    await bob.e.start();
    const convBA = `d:${alice.e.account.userId}`;
    await waitFor(async () => (await bob.e.loadMessages(convBA)).some((m) => m.text === secret));
    await waitFor(async () => (await db.query('SELECT count(*)::int AS c FROM envelopes WHERE recipient_id=$1', [bob.e.account.userId])).rows[0].c === 0);
  });

  it('iletildi ve okundu bilgisi, yanıt, düzenleme, silme, tepki', async () => {
    const convBA = `d:${alice.e.account.userId}`;
    await waitFor(async () => (await alice.e.loadMessages(convAB))[0]?.status === 'delivered');
    await bob.e.openConv(convBA);
    await waitFor(async () => (await alice.e.loadMessages(convAB))[0]?.status === 'read');

    const orig = (await bob.e.loadMessages(convBA))[0];
    const reply = await bob.e.sendMessage(convBA, { text: 'Selam Alice', replyTo: orig });
    await waitFor(async () => (await alice.e.loadMessages(convAB)).some((m) => m.id === reply!.id && m.replyTo?.id === orig.id));
    await bob.e.editMessage(reply!, 'Selam Alice (düzenlendi)');
    await waitFor(async () => (await alice.e.getMessage(reply!.id))?.text === 'Selam Alice (düzenlendi)');
    await alice.e.react((await alice.e.getMessage(reply!.id))!, '👍');
    await waitFor(async () => (await bob.e.getMessage(reply!.id))?.reactions?.[alice.e.account.userId] === '👍');
    await bob.e.deleteForEveryone((await bob.e.getMessage(reply!.id))!);
    await waitFor(async () => !!(await alice.e.getMessage(reply!.id))?.deleted);
    expect((await alice.e.getMessage(reply!.id))!.text).toBeUndefined();
  });

  it('sahte düzenleme reddedilir: başkasının mesajı değiştirilemez', async () => {
    const m = (await alice.e.loadMessages(convAB)).find((x) => x.author === alice.e.account.userId)!;
    // Bob, Alice'in mesajını düzenlemeye çalışır (protokol düzeyinde)
    await (bob.e as any).deliver({ type: 'direct', userId: alice.e.account.userId }, { kind: 'edit', id: m.id, dest: { type: 'direct', userId: alice.e.account.userId }, text: 'SAHTE', ts: Date.now() });
    await new Promise((r) => setTimeout(r, 800)); await alice.e.idle();
    expect((await alice.e.getMessage(m.id))!.text).not.toBe('SAHTE');
  });

  it('şifreli medya: sunucu yalnızca şifreli blob tutar, alıcı bütünlüğü doğrulayarak çözer', async () => {
    const plain = new TextEncoder().encode('PDF-ICERIGI-cok-gizli-belge-' + 'x'.repeat(5000));
    const att = await alice.e.uploadAttachment(new Blob([plain]), { mime: 'application/pdf', name: 'rapor.pdf', kind: 'file' });
    await alice.e.sendMessage(convAB, { text: 'belge', attachments: [att] });
    const dump = await allRowsText();
    expect(dump).not.toContain('PDF-ICERIGI');
    const convBA = `d:${alice.e.account.userId}`;
    await waitFor(async () => (await bob.e.loadMessages(convBA)).some((m) => m.attachments?.[0]?.mediaId === att.mediaId));
    const got = await bob.e.fetchAttachment(att);
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(plain);
    // Değiştirilmiş blob reddedilir
    await db.query(`UPDATE media SET data = set_byte(data, 40, (get_byte(data, 40) + 1) % 256) WHERE id=$1`, [att.mediaId]);
    (bob.e as any).mediaCache.clear(); await bob.e.vault.delete(`media:${att.mediaId}`);
    await expect(bob.e.fetchAttachment(att)).rejects.toThrow(/bütünlüğü/);
  });

  it('çoklu cihaz: QR ile eşleştirme, senkronizasyon ve tüm cihazlara iletim', async () => {
    vaultConfig.dbName = `test-alice2-${n++}`;
    const api2 = new Api(transport());
    let qr = '';
    const linking = A.linkAsNewDevice(api2, 'cihaz-parolasi-1', (q) => { qr = q; });
    await waitFor(() => !!qr);
    await A.approveLink(alice.e, qr);
    const alice2 = await linking; engines.push(alice2);
    expect(alice2.account.userId).toBe(alice.e.account.userId);
    expect(alice2.account.deviceId).toBe(2);
    await alice2.start();
    await waitFor(() => alice2.convs.has(convAB)); // sync-state ile sohbet listesi geldi
    // Geçmiş aktarımı: eski mesajlar yeni cihazda; sunucudaki parça şifreli
    await waitFor(async () => (await alice2.loadMessages(convAB)).some((m) => m.text === 'GIZLI-MESAJ-merhaba-bob-🔐'));
    expect((await alice2.loadMessages(convAB)).length).toBe((await alice.e.loadMessages(convAB)).length);
    expect(await allRowsText()).not.toContain('GIZLI-MESAJ');

    const convBA = `d:${alice.e.account.userId}`;
    const m = await bob.e.sendMessage(convBA, { text: 'iki cihaza birden' });
    await waitFor(async () => !!(await alice.e.getMessage(m!.id)) && !!(await alice2.getMessage(m!.id)));
    const own = await alice2.sendMessage(convAB, { text: 'ikinci cihazdan' });
    await waitFor(async () => (await alice.e.getMessage(own!.id))?.author === alice.e.account.userId);
    await waitFor(async () => (await bob.e.getMessage(own!.id))?.text === 'ikinci cihazdan');

    // Cihaz kaldırma: kaldırılan cihaz bağlantıdan atılır
    let kicked = false; alice2.onKicked = () => { kicked = true; };
    await alice.e.api.del('/v1/devices/2');
    await waitFor(() => kicked);
    const m2 = await bob.e.sendMessage(convBA, { text: 'kaldırmadan sonra' });
    await waitFor(async () => (await alice.e.getMessage(m2!.id))?.text === 'kaldırmadan sonra');
  });

  it('grup sohbeti: yalnızca üyeler alır, yönetici olmayan grubu değiştiremez', async () => {
    const g = await alice.e.createGroup('Proje Ekibi', [bob.username, carol.username]);
    await waitFor(() => bob.e.convs.has(g) && carol.e.convs.has(g));
    const m = await carol.e.sendMessage(g, { text: 'gruba merhaba' });
    await waitFor(async () => (await alice.e.getMessage(m!.id))?.text === 'gruba merhaba' && (await bob.e.getMessage(m!.id))?.text === 'gruba merhaba');
    await expect(bob.e.updateGroup(g, { name: 'Ele geçirildi' })).rejects.toThrow(/yönetici/);
    await (bob.e as any).deliver({ type: 'group', groupId: g.slice(2) }, { kind: 'group', groupId: g.slice(2), name: 'Ele geçirildi', members: [bob.e.account.userId], admins: [bob.e.account.userId], action: 'update' });
    await new Promise((r) => setTimeout(r, 800));
    expect(alice.e.convs.get(g)!.name).toBe('Proje Ekibi');
    await alice.e.updateGroup(g, { remove: [carol.e.account.userId] });
    await waitFor(() => !!carol.e.convs.get(g)?.left);
    await expect(carol.e.sendMessage(g, { text: 'x' })).rejects.toThrow(/üyesi değilsiniz/);
  });

  it('mesaj isteği: yabancıya bilgi sızmaz, arama çalmaz; kabul edilince iletildi/okundu gider', async () => {
    const dan = await newUser('dan'), eve = await newUser('eve');
    await dan.e.updateSettings({ messageRequests: true });
    const ce = await eve.e.startDirect(dan.username), cd = `d:${eve.e.account.userId}`;
    let rang = false; dan.e.onCall = () => { rang = true; };
    const m = await eve.e.sendMessage(ce, { text: 'selam yabancı' });
    await waitFor(async () => !!(await dan.e.getMessage(m!.id)));
    expect(dan.e.convs.get(cd)!.request).toBe(true);
    expect(dan.e.isKnown(eve.e.account.userId)).toBe(false);
    await dan.e.openConv(cd); await new Promise((r) => setTimeout(r, 500));
    expect((await eve.e.getMessage(m!.id))!.status).toBe('sent');
    expect(dan.e.statusAudience()).toEqual([]);
    // Yabancının eklediği grup da istektir
    const g = await eve.e.createGroup('Reklam', [dan.username]);
    await waitFor(() => !!dan.e.convs.get(g)?.request);
    await dan.e.acceptRequest(cd);
    await waitFor(async () => ['delivered', 'read'].includes((await eve.e.getMessage(m!.id))!.status!));
    expect(dan.e.convs.get(cd)!.request).toBeUndefined();
    await dan.e.openConv(null); expect(rang).toBe(false);
  });

  it('kendime notlar, anket, bahsetme, sessiz mesaj, kilitli sohbet, klasör', async () => {
    const self = await alice.e.openSelfChat();
    const n = await alice.e.sendMessage(self, { text: 'süt al' });
    expect((await alice.e.getMessage(n!.id))!.status).toBe('read');
    expect(alice.e.titleOf(alice.e.convs.get(self)!)).toBe('Kendime notlar');
    await alice.e.editMessage(n!, 'süt ve ekmek al');
    expect((await alice.e.getMessage(n!.id))!.text).toBe('süt ve ekmek al');
    expect(alice.e.statusAudience()).not.toContain(alice.e.account.userId);

    const g = await alice.e.createGroup('Anket Grubu', [bob.username, carol.username]);
    await waitFor(() => bob.e.convs.has(g) && carol.e.convs.has(g));
    const p = await alice.e.sendMessage(g, { poll: { q: 'GIZLI-ANKET nerede?', options: ['Beşiktaş', ' ', 'Kadıköy'] } });
    await waitFor(async () => !!(await bob.e.getMessage(p!.id)) && !!(await carol.e.getMessage(p!.id)));
    expect((await bob.e.getMessage(p!.id))!.poll!.options).toEqual(['Beşiktaş', 'Kadıköy']);
    await bob.e.vote((await bob.e.getMessage(p!.id))!, [1, 0, 99]); // tek seçimli: yalnızca ilk geçerli oy
    await carol.e.vote((await carol.e.getMessage(p!.id))!, [0]);
    await waitFor(async () => Object.keys((await alice.e.getMessage(p!.id))!.votes ?? {}).length === 2);
    expect((await alice.e.getMessage(p!.id))!.votes).toEqual({ [bob.e.account.userId]: [1], [carol.e.account.userId]: [0] });
    await carol.e.vote((await carol.e.getMessage(p!.id))!, []);
    await waitFor(async () => Object.keys((await alice.e.getMessage(p!.id))!.votes ?? {}).length === 1);
    expect(await allRowsText()).not.toContain('GIZLI-ANKET');

    // Sessize alınmış grupta bahsetme yine de bildirim verir; sessiz mesaj ses istemez
    await bob.e.setConvFlags(g, { muted: true });
    const notes: any[] = []; bob.e.onNotify = (x) => notes.push(x);
    const quiet = await alice.e.sendMessage(g, { text: 'herkese' });
    await waitFor(async () => !!(await bob.e.getMessage(quiet!.id))); await bob.e.idle();
    expect(notes.length).toBe(0);
    await alice.e.sendMessage(g, { text: `@${bob.username} bak`, mentions: [bob.username], silent: true });
    await waitFor(() => notes.length === 1);
    expect(notes[0].silent).toBe(true); expect(bob.e.convs.get(g)!.mentioned).toBe(true);
    // Kilitli sohbet: bildirimde ad ve içerik yok, aramada çıkmaz
    const convBA = `d:${alice.e.account.userId}`;
    await bob.e.setConvFlags(convBA, { locked: true });
    await alice.e.sendMessage(convAB, { text: 'kilitliaranan' });
    await waitFor(() => notes.length === 2);
    expect(notes[1]).toMatchObject({ title: 'Nexora', body: 'Yeni mesaj' });
    expect((await bob.e.search('kilitliaranan')).length).toBe(0);
    expect(await bob.e.vault.verify('test-parolasi-123')).toBe(true);
    expect(await bob.e.vault.verify('baska')).toBe(false);
    await bob.e.setConvFlags(convBA, { locked: false }); bob.e.onNotify = undefined;
    await alice.e.setFolders([{ id: 'f1', name: 'İş', convs: [g] }]);
    expect(alice.e.settings.folders[0].name).toBe('İş');
    const use = await alice.e.storageUsage(); expect(use.text).toBeGreaterThan(0);
  });

  it('zamanlanmış mesaj: sunucu ve alıcı vaktinden önce okuyamaz, gönderen kapalıyken teslim edilir, iptal çalışır', async () => {
    const convBA = `d:${alice.e.account.userId}`;
    await expect(alice.e.scheduleMessage(convAB, { text: 'erken' }, Date.now() + 1000)).rejects.toThrow('İleri bir zaman');
    const sent: string[] = [];
    const it1 = await alice.e.scheduleMessage(convAB, { text: 'GIZLI-ZAMANLI doğum günün kutlu olsun', silent: true }, Date.now() + 40_000);
    const it2 = await alice.e.scheduleMessage(convAB, { text: 'iptal edilecek' }, Date.now() + 40_000);
    await waitFor(async () => (await bob.e.vault.keys('sealed:')).length === 2);
    expect(await allRowsText()).not.toContain('GIZLI-ZAMANLI');
    expect(JSON.stringify(await bob.e.vault.list('sealed:'))).not.toContain('GIZLI-ZAMANLI');
    expect(await bob.e.getMessage(it1.id)).toBeUndefined();
    // Anahtar tek başına alıcıda işe yarar; iptal edilince alıcıdaki kilitli metin silinir
    await alice.e.cancelScheduled(it2.id);
    await waitFor(async () => (await bob.e.vault.keys('sealed:')).length === 1);
    expect((await db.query('SELECT 1 FROM scheduled')).rowCount).toBe(1);
    // Vakti geldi: gönderen çevrimdışıyken sunucu anahtarı bırakır
    alice.e.stop(); bob.e.onNotify = (n) => sent.push(n.body);
    await db.query("UPDATE scheduled SET deliver_at = now() - interval '1 second'");
    await alice.api.put('/v1/scheduled/tetik00001', { recipients: [], key: 'QUJD', deliverAt: Date.now() + 100 }); // zamanlayıcıyı kur
    await waitFor(async () => (await bob.e.getMessage(it1.id))?.text === 'GIZLI-ZAMANLI doğum günün kutlu olsun');
    expect((await bob.e.getMessage(it1.id))!.convId).toBe(convBA);
    bob.e.onNotify = undefined;
    await alice.e.start();
    await waitFor(async () => !!(await alice.e.getMessage(it1.id)) && alice.e.scheduled.size === 0);
    expect((await alice.e.getMessage(it1.id))!.author).toBe(alice.e.account.userId);
  });

  it('kanal ve davet bağlantısı: aboneler birbirini görmez, yazamaz; geçmiş gelir; sır sunucuya gitmez', async () => {
    const ch = await alice.e.createGroup('GIZLI-KANAL', [], true);
    await alice.e.sendMessage(ch, { text: 'ilk duyuru' });
    const link = alice.e.inviteLink(ch, 'https://x')!;
    const [admin, groupId, secret] = link.split('#davet=')[1].split('~');
    expect(await bob.e.requestJoin({ admin, groupId, secret: 'yanlis' })).toBeNull();
    await new Promise((r) => setTimeout(r, 500)); expect(bob.e.convs.has(ch)).toBe(false);
    for (const u of [bob, carol]) { await u.e.requestJoin({ admin, groupId, secret }); await waitFor(async () => (await u.e.convs.has(ch)) && (await u.e.loadMessages(ch)).some((m) => m.text === 'ilk duyuru')); }
    const cb = bob.e.convs.get(ch)!;
    expect(cb.channel).toBe(true); expect(cb.request).toBeUndefined(); expect(cb.unread).toBe(0);
    expect(cb.members).not.toContain(carol.e.account.userId); // diğer aboneyi bilmez
    expect(alice.e.convs.get(ch)!.members!.length).toBe(3);
    await expect(bob.e.sendMessage(ch, { text: 'x' })).rejects.toThrow('yalnızca yöneticiler');
    // Değiştirilmiş istemci yazsa bile alıcılar kabul etmez
    await (bob.e as any).deliver(bob.e.destOf(ch), { kind: 'msg', id: 'sahte-kanal', ts: Date.now(), dest: bob.e.destOf(ch), text: 'spam' });
    const p = await alice.e.sendMessage(ch, { text: 'ikinci' });
    await waitFor(async () => !!(await bob.e.getMessage(p!.id)) && !!(await carol.e.getMessage(p!.id)));
    expect(await alice.e.getMessage('sahte-kanal')).toBeUndefined();
    await bob.e.updateGroup(ch, { leave: true });
    await waitFor(() => alice.e.convs.get(ch)!.members!.length === 2);
    const dump = await allRowsText();
    for (const x of ['GIZLI-KANAL', secret, groupId]) expect(dump).not.toContain(x);
    await alice.e.setInvite(ch); // bağlantı yenilenince eskisi çalışmaz
    await bob.e.requestJoin({ admin, groupId, secret }); await new Promise((r) => setTimeout(r, 500));
    expect(alice.e.convs.get(ch)!.members).not.toContain(bob.e.account.userId);
  });

  it('gruptan ayrılan üye listeden düşer; çıkartma; sessiz grup etiketi', async () => {
    const g = await alice.e.createGroup('Ayrılma', [bob.username, carol.username]);
    await waitFor(() => bob.e.convs.has(g) && carol.e.convs.has(g));
    const st = await alice.e.sendMessage(g, { sticker: { id: 'nx:selam' } });
    await waitFor(async () => (await bob.e.getMessage(st!.id))?.sticker?.id === 'nx:selam');
    expect(await alice.e.sendMessage(g, { sticker: { data: 'data:image/svg+xml;base64,PHN2Zz4=' } })).toBeUndefined();
    await bob.e.setConvFlags(g, { muted: true });
    const tag = await (alice.e as any).pushTag(alice.e.destOf(g), bob.e.account.userId);
    await waitFor(async () => (await db.query('SELECT 1 FROM push_mutes WHERE tag=$1', [tag])).rowCount === 1);
    expect(await (alice.e as any).pushTag(alice.e.destOf(g), carol.e.account.userId)).not.toBe(tag);
    await bob.e.setConvFlags(g, { muted: false });
    await waitFor(async () => (await db.query('SELECT 1 FROM push_mutes WHERE tag=$1', [tag])).rowCount === 0);
    await carol.e.updateGroup(g, { leave: true });
    await waitFor(() => !alice.e.convs.get(g)!.members!.includes(carol.e.account.userId) && !bob.e.convs.get(g)!.members!.includes(carol.e.account.userId));
  });

  it('kaybolan mesajlar süre dolunca yerelden silinir', async () => {
    await alice.e.setTimer(convAB, 1);
    const convBA = `d:${alice.e.account.userId}`;
    await waitFor(() => bob.e.convs.get(convBA)?.timer === 1);
    const m = await alice.e.sendMessage(convAB, { text: 'kendini imha edecek' });
    await waitFor(async () => !!(await bob.e.getMessage(m!.id)));
    await waitFor(async () => !(await bob.e.getMessage(m!.id)) && !(await alice.e.getMessage(m!.id)), 20000);
    await alice.e.setTimer(convAB, 0);
  });

  it('tek görüntülemelik medya: bir kez açılır, sonra anahtar her iki tarafta da silinir', async () => {
    const plain = new TextEncoder().encode('TEK-SEFERLIK-' + 'z'.repeat(2000));
    const att = await alice.e.uploadAttachment(new Blob([plain]), { mime: 'image/jpeg', name: 'x.jpg', kind: 'image', thumb: 'data:image/jpeg;base64,AAAA' }, 14, true);
    expect(await alice.e.vault.get(`media:${att.mediaId}`)).toBeUndefined();
    const m = await alice.e.sendViewOnce(convAB, att);
    expect((await alice.e.getMessage(m!.id))!.attachments![0].key).toBe('');
    await waitFor(async () => !!(await bob.e.getMessage(m!.id)));
    const got = (await bob.e.getMessage(m!.id))!;
    expect(got.viewOnce).toBe(true); expect(got.attachments![0].thumb).toBeUndefined();
    await expect(alice.e.openViewOnce((await alice.e.getMessage(m!.id))!)).rejects.toThrow();
    const blob = await bob.e.openViewOnce(got);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(plain);
    expect(await bob.e.vault.get(`media:${att.mediaId}`)).toBeUndefined(); // diske yazılmadı
    await bob.e.finishViewOnce(got);
    expect((await bob.e.getMessage(m!.id))!.attachments![0].key).toBe('');
    await expect(bob.e.openViewOnce((await bob.e.getMessage(m!.id))!)).rejects.toThrow();
    await waitFor(async () => !!(await alice.e.getMessage(m!.id))?.opened);
    await expect(bob.e.forward((await bob.e.getMessage(m!.id))!, `d:${alice.e.account.userId}`)).rejects.toThrow(/iletilemez/);
    expect(await allRowsText()).not.toContain('TEK-SEFERLIK');
  });

  it('durumlar: yalnızca kişilere şifreli gider, görüntüleyen bildirilir, silinir ve 24 saatte kaybolur', async () => {
    const plain = new TextEncoder().encode('DURUM-FOTO-' + 'y'.repeat(3000));
    const att = await alice.e.uploadStatusMedia(new Blob([plain]), { mime: 'image/jpeg', name: 'durum.jpg', kind: 'image' });
    const { rows: med } = await db.query("SELECT extract(epoch from expires_at - created_at)/3600 AS h FROM media WHERE id=$1", [att.mediaId]);
    expect(Number(med[0].h)).toBeLessThanOrEqual(24.1); // sunucuda en fazla 1 gün
    const id1 = await alice.e.postStatus({ text: 'GIZLI-DURUM-metni', bg: 2 });
    const id2 = await alice.e.postStatus({ attachment: att, caption: 'tatil' });
    expect((await allRowsText())).not.toContain('GIZLI-DURUM');
    expect((await allRowsText())).not.toContain('DURUM-FOTO');
    await waitFor(() => bob.e.statuses.has(id1!) && bob.e.statuses.has(id2!));
    expect(bob.e.statuses.get(id1!)!.text).toBe('GIZLI-DURUM-metni');
    expect(new Uint8Array(await (await bob.e.fetchAttachment(bob.e.statuses.get(id2!)!.attachment!)).arrayBuffer())).toEqual(plain);
    // Birebir sohbeti olmayan grup üyesi (carol) durumu almaz
    await new Promise((r) => setTimeout(r, 600)); await carol.e.idle();
    expect(carol.e.statuses.has(id1!)).toBe(false);
    // Yabancıdan gelen sahte durum yok sayılır
    await (carol.e as any).sendContent(bob.e.account.userId, { kind: 'status', id: 'sahte', ts: Date.now(), text: 'spam' });
    await new Promise((r) => setTimeout(r, 600)); await bob.e.idle();
    expect(bob.e.statuses.has('sahte')).toBe(false);
    const g = bob.e.statusGroups();
    expect(g.recent[0].author).toBe(alice.e.account.userId);
    expect(g.recent[0].unseen).toBe(2);
    await bob.e.markStatusSeen(id1!);
    await waitFor(() => !!alice.e.statuses.get(id1!)?.viewers?.[bob.e.account.userId]);
    await alice.e.deleteStatus(id2!);
    await waitFor(() => !bob.e.statuses.has(id2!));
    // 24 saat dolunca yerelden silinir
    bob.e.statuses.get(id1!)!.expiresAt = Date.now() - 1;
    await (bob.e as any).sweepExpired();
    expect(bob.e.statuses.has(id1!)).toBe(false);
    expect(await bob.e.vault.get(`status:${id1}`)).toBeUndefined();
  });

  it('sohbet araçları: okunmadı işareti, sessize alma süresi, sabit sınırı, yıldız, sabit mesaj, ileti bilgisi, dışa aktarma', async () => {
    const convBA = `d:${alice.e.account.userId}`;
    await bob.e.toggleRead(convBA);
    expect(bob.e.convs.get(convBA)!.markedUnread).toBe(true);
    await bob.e.openConv(convBA);
    expect(bob.e.convs.get(convBA)!.markedUnread).toBe(false);
    await bob.e.openConv(null);
    await bob.e.setConvFlags(convBA, { muted: true, mutedUntil: Date.now() - 1 });
    expect(bob.e.isMuted(bob.e.convs.get(convBA)!)).toBe(false); // süresi dolan sessize alma
    await bob.e.setConvFlags(convBA, { muted: true, mutedUntil: Date.now() + 3600_000 });
    expect(bob.e.isMuted(bob.e.convs.get(convBA)!)).toBe(true);
    await bob.e.setConvFlags(convBA, { muted: false });
    // Arşivlenen sohbet sabitlenemez; sabitleme 5 ile sınırlı
    await bob.e.setConvFlags(convBA, { pinned: true, archived: true });
    expect(bob.e.convs.get(convBA)!.pinned).toBe(false);
    await bob.e.setConvFlags(convBA, { archived: false });

    const m = await alice.e.sendMessage(convAB, { text: 'sabitlenecek mesaj' });
    await waitFor(async () => !!(await bob.e.getMessage(m!.id)));
    await alice.e.pinMessage((await alice.e.getMessage(m!.id))!, true);
    await waitFor(() => bob.e.convs.get(convBA)!.pinnedMsg === m!.id);
    await alice.e.pinMessage((await alice.e.getMessage(m!.id))!, false);
    await waitFor(() => !bob.e.convs.get(convBA)!.pinnedMsg);

    await bob.e.openConv(convBA);
    await waitFor(async () => !!(await alice.e.getMessage(m!.id))?.receiptAt?.[bob.e.account.userId]?.read);
    const at = (await alice.e.getMessage(m!.id))!.receiptAt![bob.e.account.userId];
    expect(at.delivered! <= at.read!).toBe(true);
    await bob.e.openConv(null);

    await alice.e.star((await alice.e.getMessage(m!.id))!, true);
    expect((await alice.e.starredMessages()).some((x) => x.id === m!.id)).toBe(true);
    const txt = await alice.e.exportChat(convAB);
    expect(txt).toContain('sabitlenecek mesaj');
    expect(txt).toContain('Nexora sohbet dışa aktarımı');
  });

  it('kimlik değişikliği: uyarı gösterilir; doğrulanmış kişide onay olmadan gönderim engellenir', async () => {
    const convAC = await alice.e.startDirect(carol.username);
    await alice.e.sendMessage(convAC, { text: 'merhaba carol' });
    await waitFor(async () => (await alice.e.loadMessages(convAC))[0]?.status === 'delivered');
    const before = await alice.e.safetyNumber(carol.e.account.userId);
    expect(before.number).toMatch(/^\d{60}$/);
    await alice.e.setVerified(carol.e.account.userId, true);

    // Carol telefonunu kaybetti: yeni cihazda parola ile girip kimliği sıfırlıyor
    carol.e.stop();
    vaultConfig.dbName = `test-carol-new-${n++}`;
    const api = new Api(transport());
    const s = await A.loginStart(api, carol.username, 'test-parolasi-123');
    const carolNew = await A.loginResetIdentity(api, s.pendingToken, carol.username, 'test-parolasi-123');
    await carolNew.start(); engines.push(carolNew);

    // Carol yeni kimlikle Alice'e yazar → Alice uyarı alır
    const convCA = await carolNew.startDirect(alice.username);
    const hi = await carolNew.sendMessage(convCA, { text: 'yeni telefonum' });
    await waitFor(async () => !!(await alice.e.getMessage(hi!.id)));
    await waitFor(() => !!alice.e.convs.get(convAC)?.identityAlert);
    const sys = (await alice.e.loadMessages(convAC)).find((m) => m.system?.kind === 'identity-changed');
    expect(sys?.system?.text).toMatch(/güvenlik numarası değişti/);
    const after = await alice.e.safetyNumber(carol.e.account.userId);
    expect(after.number).not.toBe(before.number);
    expect(after.verified).toBe(false);

    // Doğrulanmış kişinin anahtarı değişti: kullanıcı onaylayana kadar gönderim engellenir
    const blocked = await alice.e.sendMessage(convAC, { text: 'onaysız gönderilmemeli' });
    expect(blocked!.status).toBe('failed');
    expect(blocked!.failReason).toBe('identity');
    await alice.e.acceptIdentity(carol.e.account.userId);
    await waitFor(async () => (await carolNew.getMessage(blocked!.id))?.text === 'onaysız gönderilmemeli');
  });

  it('şifreli yedek: doğru parolayla açılır, yanlış parolayla açılmaz, Signal anahtarları içermez', async () => {
    const entries = await alice.e.exportEntries();
    expect(entries.some(([k]) => k.startsWith('sig:'))).toBe(false);
    const file = await createBackup(entries, 'yedek-parolasi-9');
    expect(file).not.toContain('merhaba');
    await expect(readBackup(file, 'yanlis')).rejects.toThrow(/hatalı/);
    const back = await readBackup(file, 'yedek-parolasi-9');
    expect(back.length).toBe(entries.length);
  });

  it('açık kal: parola sormadan açılır, anahtar dışa aktarılamaz, kapatılınca iptal olur', async () => {
    const { Vault } = await import('../src/crypto/vault');
    vaultConfig.dbName = `test-remember-${n++}`;
    const v = await Vault.create('dogru-parola'); await v.put('x', 1);
    expect(await Vault.unlockRemembered()).toBeNull();
    await v.remember(true); v.lock();
    const v2 = (await Vault.unlockRemembered())!; expect(await v2.get('x')).toBe(1);
    await expect(crypto.subtle.exportKey('raw', (v2 as any).key)).rejects.toThrow();
    await v2.remember(false); v2.lock();
    expect(await Vault.unlockRemembered()).toBeNull();
  });

  it('kasa: yanlış parola ile açılmaz, diskteki değerler şifrelidir', async () => {
    const { Vault } = await import('../src/crypto/vault');
    vaultConfig.dbName = `test-vault-${n++}`;
    const v = await Vault.create('dogru-parola');
    await v.put('msg:test', { text: 'DISKTE-ACIK-OLMAMALI' });
    v.lock();
    await expect(Vault.unlock('yanlis-parola')).rejects.toThrow(/hatalı/);
    const v2 = await Vault.unlock('dogru-parola');
    expect((await v2.get<any>('msg:test')).text).toBe('DISKTE-ACIK-OLMAMALI');
    const raw: any = await new Promise((res) => { const r = indexedDB.open(vaultConfig.dbName); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('msg:test'); q.onsuccess = () => res(q.result); }; });
    expect(new TextDecoder().decode(raw.ct)).not.toContain('DISKTE');
  });
});
