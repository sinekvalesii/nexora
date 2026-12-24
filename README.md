# NEXORA

**Uçtan uca şifreli, açık kaynak web mesajlaşma platformu.** WhatsApp Web kadar sade bir arayüz, Signal Protocol tabanlı şifreleme ve sıfır lisans/barındırma maliyeti hedefiyle geliştirildi.

> Nexora bağımsız bir güvenlik denetiminden geçmemiştir ve Signal ile eşdeğer olduğunu iddia etmez. Neyin korunduğu ve bilinen sınırlamalar için **[SECURITY.md](SECURITY.md)** dosyasını okuyun.

## Özellikler

**Mesajlaşma**
- Birebir ve grup sohbetleri, WebSocket ile gerçek zamanlı iletim
- Gönderildi ✓ / iletildi ✓✓ / okundu (mavi ✓✓) bilgileri, yazıyor göstergesi, çevrimiçi / son görülme
- Yanıtlama, iletme, düzenleme (15 dk), herkesten silme (48 saat), benden silme, emoji tepkileri
- Fotoğraf (EXIF temizlenir), video, sesli mesaj, belge gönderimi ve önizleme — hepsi cihazda şifrelenir
- Sohbet ve mesaj içi arama (yerel, şifre çözülmüş veride), arşivleme, sabitleme, sessize alma, taslaklar
- Engelleme ve bildirme, tarayıcı bildirimleri (önizleme isteğe bağlı), profil fotoğrafı ve "hakkında"
- Çevrimdışı giden kutusu: bağlantı gelince otomatik gönderim

**Sohbet listesi ve mesaj araçları**
- Sohbete uzun basınca (masaüstünde sağ tık veya satırdaki ok) menü: arşivle, sabitle (en fazla 5), sessize al (8 saat / 1 hafta / her zaman), okundu/okunmadı işaretle, engelle, gruptan çık, temizle, sil
- Çoklu seçim modu: birden fazla sohbeti birlikte sabitle, sessize al, arşivle, sil
- Mobilde kaydırma: sola kaydır arşivle, sağa kaydır okundu/okunmadı; arşivlemede "Geri al"
- Yıldızlı mesajlar, sohbette herkes için sabitlenmiş mesaj, ileti bilgisi (iletilme/okunma saatleri, gruplarda kişi kişi)
- Kişi/grup bilgisinde ortak medya, belgeler ve bağlantılar; sohbeti metin olarak dışa aktarma; tümünü okundu sayma
- Bu ayarlar bağlı cihazlarınız arasında şifreli olarak eşitlenir

**Mesaj istekleri, anketler ve düzen**
- Mesaj istekleri: tanımadığınız kişiler (ve sizi ekledikleri gruplar) önce istek kutusuna düşer; kabul edene kadar iletildi/okundu bilgisi gitmez, arama çalmaz, fotoğraf kendiliğinden inmez
- Anket (tek/çok seçimli), grupta @bahsetme (sessize alınmış grupta da bildirir), sessiz gönderme (gönder düğmesine uzun basın)
- Biçimlendirme: `*kalın*` `_italik_` `~çizili~` `` `kod` `` `||gizli||`
- Sohbet klasörleri, parolayla açılan kilitli sohbetler, Kendime notlar, çoklu mesaj seçimi, duvar kâğıdı ve yazı boyutu
- Profil bağlantısı ve QR kodu (`/u/kullanici`), depolama yönetimi (sohbete ve boyuta göre), art arda sesli mesaj çalma
- Uygulama kapalıyken bildirim (Web Push): bildirim servisine içerik ve gönderen verilmez
- Yeni bağlanan cihaza şifreli mesaj geçmişi aktarımı; isteğe bağlı "bu cihazda açık kal"; çevrimdışıyken sohbetleri okuma

**Grup araması, kanal, zamanlama, çıkartma**
- Sesli/görüntülü grup araması: en fazla 6 kişi, kişiler birbirine doğrudan bağlanır; süren aramaya sonradan katılma
- Kanal: yalnızca yöneticiler yazar, aboneler birbirini görmez; en fazla 256 abone
- Grup ve kanal davet bağlantısı + QR; sır adresin `#` kısmındadır, sunucuya gitmez. Katılımı yöneticinin cihazı onaylar
- Zamanlanmış mesaj: telefon kapalıyken de gider; vakti gelene kadar alıcı da sunucu da okuyamaz
- Çıkartmalar: yerleşik özgün paket + kendi fotoğrafınızdan çıkartma; GIF dosyaları hareketli gönderilir
- Sessize alınan sohbet uygulama kapalıyken de bildirim vermez
- Arama sırasında ağ değişirse (Wi-Fi ↔ mobil) yeniden bağlanma

**Android uygulaması**
- `android/`: sitenin kendisini tam ekran açan Trusted Web Activity. Siteye gelen her yenilik uygulamaya mağaza güncellemesi olmadan ulaşır. Ayrıntı: [android/README.md](android/README.md)

**Durum, tek görüntüleme ve aramalar**
- Durum (hikâye): metin, fotoğraf ve video; 24 saat sonra kaybolur, görüntüleyenler listesi, duruma yanıt, gizlilik (kişilerim / hariç tutulanlar / yalnızca seçilenler). Durumlar kişilere uçtan uca şifreli dağıtılır; istenirse tümüyle gizlenebilir.
- Tek görüntülemelik fotoğraf ve video: alıcı bir kez açar, medya cihaza yazılmaz, kapatılınca anahtarı her iki tarafta da silinir; iletilemez.
- Birebir sesli ve görüntülü arama (WebRTC): DTLS-SRTP ile uçtan uca şifreli; DTLS parmak izleri Signal kanalıyla taşındığı için sunucu araya giremez. Sessize alma, kamera aç/kapat, ön/arka kamera, sesli aramayı görüntülüye yükseltme, çoklu cihazda çalma, meşgul/reddedildi/cevapsız kayıtları.

**Güvenlik**
- Signal Protocol: X3DH + Double Ratchet (ileri gizlilik), 160 bayt dolgu
- Güvenlik numarası (60 hane) ve QR ile doğrulama; anahtar değişikliği uyarısı; doğrulanmış kişide onaysız gönderim engeli
- QR ile cihaz eşleştirme (en fazla 6 cihaz), bağlı cihazları görme ve kaldırma
- İki aşamalı doğrulama (TOTP), Argon2id parolalar, hesap kilitleme, hız sınırı
- Argon2id + AES-256-GCM ile şifreli yerel kasa, otomatik kilitleme, gizlilik perdesi
- Kaybolan mesajlar (5 dk – 90 gün), şifreli yedek dışa/içe aktarma
- Katı CSP, CSRF belirteci + `SameSite=Strict` çerez, parametreli SQL, loglarda içerik yok

**Arayüz**
- NEXORA markalı koyu, yüksek kontrastlı, mobil öncelikli tasarım; mobil, tablet ve masaüstü
- Sanal listeleme, kod bölme, kriptografi kütüphanelerinin tembel yüklenmesi (ilk ekran ~80 KB), Brotli ön sıkıştırma, PWA
- Mesaj gruplama ve balon kuyrukları, kaydırırken yüzen tarih, okunmamış mesaj ayırıcısı, en alta git düğmesi
- Dokunmatik: sağa kaydırarak yanıtla, uzun basarak menü, çift dokunarak ❤️; gerçek dalga formlu sesli mesaj oynatıcı

## Mimari

```
Tarayıcı (React + TS)                              Sunucu (Node 22 + Fastify)        PostgreSQL
┌─────────────────────────────┐   HTTPS + WSS     ┌──────────────────────────┐     ┌───────────────┐
│ Arayüz                      │◄────────────────►│ Kimlik doğrulama (Argon2id│────►│ users, devices│
│ Motor (fan-out, senkron)    │  yalnızca şifreli │ TOTP, oturum, CSRF)      │     │ prekeys       │
│ Signal Protocol (X3DH/DR)   │  zarflar ve       │ Ön anahtar dağıtımı      │     │ envelopes     │
│ AES-GCM medya şifreleme     │  şifreli bloblar  │ Zarf rölesi + WebSocket  │     │ media (şifreli│
│ Şifreli kasa (IndexedDB)    │                   │ Şifreli medya deposu     │     │  blob)        │
└─────────────────────────────┘                   └──────────────────────────┘     └───────────────┘
```

- **Tek origin:** Sunucu derlenmiş istemciyi de sunar. Böylece çerezler `SameSite=Strict` kalır, CORS gerekmez ve tek bir ücretsiz servis yeterli olur.
- **Çoklu cihaz (Sesame benzeri):** Hesabın tek kimlik anahtarı vardır; her cihazın kendi kayıt kimliği ve ön anahtarları bulunur. Gönderici her mesajı alıcının ve kendisinin diğer cihazlarının her biri için ayrı şifreler. Sunucu eksik/fazla cihazı `409`, eskimiş oturumu `410` ile bildirir.
- **Gruplar:** Grup adı ve üyeliği yalnızca üyelerin cihazlarında tutulur; sunucu grupların varlığını bilmez.
- **Gerçek zamanlı dağıtım:** Tek örnekte bellek içi; birden çok örnekte `PUBSUB=postgres` ile PostgreSQL `LISTEN/NOTIFY` (ek servis gerekmez).

### Dizinler

```
server/   Fastify API, WebSocket, şema ve testler (node:test)
web/      React istemcisi
  src/crypto/   vault (şifreli kasa), signal-store, protocol, media, provision, backup
  src/core/     engine (mesajlaşma motoru), account (kayıt/giriş/eşleştirme)
  src/ui/       ekranlar ve bileşenler
  test/         gerçek sunucu + PostgreSQL ile uçtan uca şifreleme testleri (vitest)
tools/    Playwright tarayıcı duman testi
```

## Yerelde çalıştırma

Gereksinimler: **Node.js 22+**, **PostgreSQL 14+**.

```bash
git clone https://github.com/sinekvalesii/nexora.git
cd nexora
npm run install:all

# Veritabanı
createdb nexora            # veya: psql -c "CREATE DATABASE nexora"
cp .env.example .env       # DATABASE_URL'i düzenleyin

# Geliştirme (iki terminal)
npm run dev:server         # http://localhost:8080 (API + WebSocket)
npm run dev:web            # http://localhost:5173 (Vite, /v1 isteklerini sunucuya yönlendirir)
```

> Geliştirmede `ORIGIN=http://localhost:5173` ayarlayın (istemci Vite üzerinden açıldığı için).

Üretim derlemesi:

```bash
npm run build
DATABASE_URL=... ORIGIN=http://localhost:8080 npm start   # istemci + API aynı adreste
```

Sunucu açılışta şemayı otomatik oluşturur/günceller.

### Ortam değişkenleri

| Değişken | Zorunlu | Açıklama |
|---|---|---|
| `DATABASE_URL` | evet | PostgreSQL bağlantısı (Neon için *direct* bağlantı) |
| `ORIGIN` | evet | Uygulamanın tam adresi, ör. `https://nexora.onrender.com`. `https://` ise `Secure` çerez + HSTS açılır |
| `PORT` | hayır | Varsayılan `8080` |
| `TRUST_PROXY` | hayır | Ters vekil arkasında `true` |
| `PUBSUB` | hayır | `memory` (tek örnek, varsayılan) veya `postgres` |
| `MEDIA_QUOTA_MB` | hayır | Kullanıcı başına şifreli medya kotası, varsayılan 100 |
| `MEDIA_TTL_DAYS` | hayır | Medyanın sunucuda tutulma süresi, varsayılan 30 |
| `ICE_SERVERS` | hayır | Aramalar için STUN/TURN listesi (JSON), ör. `[{"urls":"turn:ornek.com:3478","username":"u","credential":"p"}]`. Varsayılan: ücretsiz Cloudflare ve Google STUN |
| `METERED_TURN_URL` | hayır | Metered Open Relay kimlik bilgisi adresi (gizli tutun). Mobil ağlarda aramaların bağlanması için |
| `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_TOKEN` | hayır | Metered yerine Cloudflare TURN |
| `ADMIN_USERNAMES` | hayır | Şikâyetleri uygulama içinden (Ayarlar → Yönetim) inceleyebilecek kullanıcı adları, virgülle. Önce hesabı açın, sonra ekleyin |
| `CONTACT_EMAIL` | hayır | Yasal sayfalarda GitHub yerine gösterilecek e-posta |
| `ANDROID_CERT_SHA256` | hayır | Google Play'in uygulama imzalama anahtarının SHA-256 parmak izi (virgülle birden çok). Play'den kurulan uygulamanın tam ekran açılması için gerekir |
| `LOG_LEVEL` | hayır | `info`, `warn`… (gövdeler hiçbir seviyede loglanmaz) |

Gizli bilgileri kaynak koduna yazmayın; `.env` dosyası `.gitignore` içindedir.

## Ücretsiz dağıtım (0 TL)

Önerilen kombinasyon kredi kartı gerektirmez:

| Bileşen | Servis | Ücretsiz plan (Aralık 2026 itibarıyla) |
|---|---|---|
| Uygulama (API + istemci + WebSocket) | **Render** Free Web Service | Çalışma alanı başına ayda 750 saat; 15 dk trafik yoksa uyur, ilk istekte ~1 dk'da uyanır; WebSocket mesajları da servisi uyanık tutar |
| Veritabanı + şifreli medya | **Neon** Free | Proje başına 1 GB depolama, ayda 100 CU-saat işlem, 5 GB dış trafik; 5 dk boşta kalınca uyur |
| Kaynak kod / CI | **GitHub** + Actions | Herkese açık depolarda ücretsiz |

Render'ın kendi ücretsiz Postgres'i 30 gün sonra silindiği için veritabanı Neon'da tutulur. Planlar değişebilir; dağıtımdan önce sağlayıcıların fiyat sayfalarını kontrol edin.

**Adımlar**

1. [neon.com](https://neon.com) üzerinde ücretsiz proje açın, **Connection string → Direct connection** adresini kopyalayın (`?sslmode=require` ile).
2. [render.com](https://render.com) → **New → Blueprint** → bu depoyu seçin. `render.yaml` servisi otomatik tanımlar.
3. Ortam değişkenlerine `DATABASE_URL` (Neon adresi) ve `ORIGIN` (ör. `https://nexora.onrender.com`) girin.
4. Dağıtım bitince adrese gidin. `/v1/health` `{"ok":true}` dönmelidir.

**Uyku sorunu:** `.github/workflows/keepalive.yml` her 10 dakikada veritabanına dokunmayan `/v1/ping` ucunu çağırır; böylece servis uyumaz ve Neon gereksiz yere uyanmaz. Farklı bir adres kullanıyorsanız depo ayarlarında `NEXORA_URL` değişkenini tanımlayın.

**Ücretsiz katmanın gerçekleri:** Uygulama 15 dk kullanılmazsa uyur; ilk açılış yaklaşık bir dakika sürebilir. Neon'da 100 CU-saat, en küçük işlem boyutunda (0,25 CU) yaklaşık 400 aktif saat eder; sürekli kullanımda ay sonunda sınır dolabilir. Medya kotası bu yüzden `render.yaml` içinde 50 MB'tır.

**Aramalar ve ağ engelleri:** Ücretsiz STUN sunucuları çoğu ev ve iş ağında doğrudan bağlantı kurar. Bazı mobil operatörler (CGNAT) ve kurumsal güvenlik duvarları bunu engeller; o zaman bir TURN aktarıcısı gerekir. Kart istemeyen ücretsiz yol: [Metered Open Relay](https://www.metered.ca/tools/openrelay/) hesabı açıp verdiği `https://<ad>.metered.live/api/v1/turn/credentials?apiKey=<anahtar>` adresini Render'da `METERED_TURN_URL` olarak ekleyin. Aktarıcı yalnızca şifreli paket görür.

**Alternatif — kendi sunucunuz:** Elinizdeki bir bilgisayar veya Raspberry Pi üzerinde:

```bash
POSTGRES_PASSWORD=guclu-bir-parola ORIGIN=https://alan-adiniz docker compose up -d
```

HTTPS için önüne ücretsiz **Caddy** (otomatik Let's Encrypt) veya **Cloudflare Tunnel** koyun ve `TRUST_PROXY=true` ayarlayın.

**Cloudflare Pages hakkında:** İstemci statik olarak Pages'e konabilir; ancak `*.pages.dev` ile `*.onrender.com` farklı siteler olduğundan `SameSite=Strict` çerezler çalışmaz. Pages kullanmak istiyorsanız ikisini aynı alan adının alt alan adlarına bağlayın (ör. `app.ornek.com` + `api.ornek.com`). Önerilen yol tek origin'dir.

## Bildirimleri inceleme ve hesap askıya alma

En kolayı: `ADMIN_USERNAMES` değişkenine kendi kullanıcı adınızı ekleyin; Ayarlar'da **Yönetim** bölümü açılır. Alternatif olarak bildirimler `reports` tablosundadır. Neon panelindeki **SQL Editor**'de:

```sql
-- Son bildirimler (çocuk güvenliği önce)
SELECT r.created_at, r.reason, u.username AS bildirilen, r.message, r.note
FROM reports r JOIN users u ON u.id = r.reported_id
ORDER BY (r.reason = 'child_safety') DESC, r.created_at DESC LIMIT 50;

-- Hesabı askıya al (geri almak için FALSE)
UPDATE users SET suspended = TRUE WHERE username = 'kullanici';
DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = 'kullanici');
```

## Testler

```bash
# PostgreSQL'de test veritabanı: nexora_test (TEST_DATABASE_URL ile değiştirilebilir)
npm test
```

- **Sunucu (26 test):** zamanlanmış anahtar, sessiz sohbet etiketi, yönetim yetkisi, TURN, push uç noktası kısıtı (SSRF), kapalı/donmuş cihaza bildirim, koşul onayı, bildirme ve askıya alma, assetlinks, kayıt/giriş, çerez bayrakları, kaba kuvvet kilidi, CSRF/Origin, yetkilendirme, SQL enjeksiyonu, CSP/XSS başlıkları ve SVG reddi, ön anahtar tüketimi, cihaz uyuşmazlığı (409/410), WebSocket kimlik doğrulama ve başkasının zarfını silememe, engelleme, TOTP, QR eşleştirme ve cihaz kaldırma, medya erişimi, **loglara şifreli içerik/parola/belirteç sızmaması**, parola değişikliği.
- **İstemci (28 test):** zamanlı mesaj, kanal ve davet bağlantısı, çıkartma, mesaj istekleri, anket, bahsetme, kilitli sohbet, geçmiş aktarımı, biçimlendirme, gerçek sunucu + gerçek Signal Protocol istemcileriyle: **sunucunun hiçbir tablosunda düz metin bulunmaması**, X3DH ön anahtar mesajı, iletildi/okundu, yanıt/düzenleme/silme/tepki, sahte düzenlemenin reddi, şifreli medya ve değiştirilmiş blobun reddi, çoklu cihaz eşleştirme ve senkronizasyon, grup yetkileri, kaybolan mesajlar, kimlik değişikliği uyarısı ve doğrulanmış kişide gönderim engeli, şifreli yedek, şifreli kasa; güvenlik numarasının referans libsignal uygulamasıyla birebir aynı olması.
- **Tarayıcı duman testi:** `tools/ui-smoke.mjs` iki tarayıcıda kayıt, mesaj, dosya, fotoğraf, tepki, güvenlik numarası, kilit/açma, grup ve QR koduyla cihaz eşleştirmeyi uçtan uca dener.

- **Grup araması:** `tools/ui-group.mjs` üç kişiyle gerçek WebRTC grup araması, zamanlama, çıkartma, kanal ve yönetim panelini dener.
- **Mobil görünüm:** `tools/ui-mobile.mjs` yeni özellikleri, geri tuşunu ve service worker bildirimlerini telefon boyutunda dener.

CI (`.github/workflows/ci.yml`) her push'ta tip denetimi, iki pub/sub modunda sunucu testleri, istemci testleri, derleme ve `npm audit` çalıştırır.

## Lisans

GPL-3.0 — şifreleme kütüphanesi `@privacyresearch/libsignal-protocol-typescript` GPL-3.0 lisanslıdır. Ayrıntılar: [LICENSE](LICENSE).

---

Geliştirici: **selcukyus**
