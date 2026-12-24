# Nexora Güvenlik Modeli

> **Durum:** Nexora bağımsız bir güvenlik denetiminden **geçmemiştir**. Signal ile eşdeğer güvenlik iddiasında bulunmaz. Aşağıdaki belge neyin korunduğunu ve neyin korunmadığını açıkça listeler.

## Kriptografik yapı

| Katman | Kullanılan yöntem | Uygulama |
|---|---|---|
| Anahtar anlaşması | X3DH (X25519, imzalı ön anahtar + tek kullanımlık ön anahtar) | `@privacyresearch/libsignal-protocol-typescript` |
| Mesaj şifreleme | Double Ratchet, AES-256-CBC + HMAC-SHA256 (Signal v3 mesaj biçimi) | aynı kütüphane |
| İleri gizlilik | Her mesajda yeni zincir anahtarı; DH ratchet her tur yenilenir | aynı kütüphane |
| İmza | XEdDSA (Curve25519) — imzalı ön anahtarlar | aynı kütüphane |
| Medya / dosya | Dosya başına rastgele AES-256-GCM anahtarı + SHA-256 özeti | WebCrypto |
| İçerik uzunluğu gizleme | 160 baytlık bloklara dolgu | `web/src/crypto/protocol.ts` |
| Yerel depo (IndexedDB) | AES-256-GCM, ana anahtar Argon2id (m=64 MiB, t=3) ile sarmalanır | libsodium + WebCrypto |
| Cihaz eşleştirme | X25519 "sealed box" (libsodium `crypto_box_seal`) | libsodium |
| Şifreli yedek | Argon2id + AES-256-GCM | libsodium + WebCrypto |
| Güvenlik numarası | Signal NumericFingerprint v0 (5200 tur SHA-512, 60 hane) | WebCrypto; referans uygulamayla testte birebir doğrulanır |
| Sunucu parolaları | Argon2id (m=46 MiB, t=2, p=1) | `argon2` (Node) |
| 2FA | TOTP (RFC 6238) | `otpauth` |
| Taşıma | TLS 1.3 — barındırma sağlayıcısı (Render/Cloudflare/Caddy) tarafından | — |

Hiçbir kriptografik temel öğe sıfırdan yazılmamıştır. Kendi yazdığımız kısımlar yalnızca protokol birleştirme (dolgu, fan-out, eşleştirme akışı) ve güvenlik numarası gösterimidir.

**Önemli:** Resmi `libsignal` (Rust) tarayıcıda çalışan bir paket olarak yayımlanmamaktadır. Kullanılan TypeScript kütüphanesi, Signal'in eski `libsignal-protocol-javascript` uygulamasının topluluk portudur ve **bağımsız denetimden geçmemiştir**. PQXDH (kuantum sonrası) ve Sesame'in tamamı uygulanmamıştır.

## Durum, tek görüntüleme ve aramalar

- **Durumlar** kişilere birebir Signal oturumları üzerinden ayrı ayrı şifrelenerek gönderilir; medya bir kez AES-256-GCM ile şifrelenip sunucuda en fazla 1 gün tutulur. Sunucu bir zarfın durum mu mesaj mı olduğunu ayırt edemez. Yalnızca birebir sohbetiniz olan kişilerden gelen durumlar kabul edilir.
- **Tek görüntülemelik medya** alıcıda yalnızca bellekte çözülür, diske yazılmaz; görüntüleme bitince medya anahtarı iki tarafta da silinir. Şifreli blob sunucuda en fazla 14 gün kalır. Sınırlama: tarayıcılar ekran görüntüsünü veya başka bir cihazla fotoğraf çekilmesini engelleyemez; değiştirilmiş bir istemci medyayı saklayabilir.
- **Aramalar** WebRTC DTLS-SRTP ile şifrelenir. SDP teklif/yanıtları (DTLS sertifika parmak izleri dahil) Signal Protocol ile şifreli iletildiği için sunucu veya ağ, kendi sertifikasını araya sokamaz. Varsayılan STUN sunucuları (Cloudflare, Google) IP adresinizi görür; TURN kullanılmazsa medya doğrudan eşler arasında akar ve karşı taraf IP adresinizi öğrenir. Grup aramaları yoktur.

## Sunucunun gördükleri / göremedikleri

Sunucu **göremez:** mesaj metni, dosya/fotoğraf/ses içeriği, dosya adları ve türleri, yanıt/düzenleme/silme/tepki içerikleri, yazıyor göstergesi, okundu bilgisi, grup adı ve grup üyeliği, kaybolan mesaj ayarı, özel anahtarlar.

Sunucu **görür (meta veri):**
- Hangi kullanıcının hangi kullanıcıya, ne zaman mesaj gönderdiği (Signal'deki "sealed sender" henüz yok).
- Şifreli zarfların yaklaşık boyutu (160 bayt dolgu ile yuvarlanır) ve medya boyutları.
- Kullanıcı adı, görünen ad, "hakkında" metni ve profil fotoğrafı (kullanıcı adını bilen herkese açık profil bilgisidir; şifrelenmez).
- IP adresleri (istek günlüğünde), cihaz adları, son etkinlik zamanı, son görülme (gizlilik ayarı kapalı değilse).
- Engelleme ve bildirim kayıtları. Bildirilen mesajın metni yalnızca bildiren kişi açıkça eklerse gönderilir ve o zaman sunucuda okunabilir.
- Zarfın türü hakkında bir ipucu: kapalı uygulamayı uyandırmak için "mesaj" veya "arama" işareti. Okundu bilgisi, tepki, durum gibi içerikler işaretsizdir. Sessiz gönderilen mesaj da işaretsizdir.
- Bildirim açıksa cihazın push aboneliği adresi.

## Uygulanan korumalar

- **XSS:** React çıktı kaçışı, `dangerouslySetInnerHTML` kullanılmaz; katı CSP (`script-src 'self' 'wasm-unsafe-eval'`, `style-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`); bağlantılar yalnızca `https?://` ile; profil fotoğrafları sihirli bayt kontrolüyle PNG/JPEG/WEBP'ye sınırlı ve `sandbox` CSP ile sunulur; çözülen dosyalar tehlikeli MIME türlerinde `application/octet-stream` olarak işlenir.
- **CSRF:** `SameSite=Strict` + `HttpOnly` çerez (HTTPS'te `__Host-` önekli, `Secure`), durum değiştiren her istekte oturuma bağlı CSRF belirteci ve `Origin` doğrulaması.
- **SQL enjeksiyonu:** Tüm sorgular parametreli; tüm girdiler `zod` şemalarıyla doğrulanır.
- **Kaba kuvvet:** IP başına hız sınırı (kimlik doğrulama uçları 10/dk), 5 hatalı denemede 15 dk hesap kilidi, kullanıcı yokken de Argon2 süresi harcanır (kullanıcı adı numaralandırma zorlaşır).
- **MITM:** Güvenlik numarası + QR doğrulama; kimlik anahtarı değişince sohbette uyarı; doğrulanmış kişinin anahtarı değişirse kullanıcı onaylayana kadar gönderim engellenir.
- **Tekrar (replay):** Double Ratchet sayaçları + mesaj kimliği tekrar kontrolü; sunucu aynı zarfı aynı sokete yeniden göndermez.
- **Yetkilendirme:** Tüm kaynaklar oturumdaki kullanıcı/cihaz ile sınırlandırılır (başkasının zarfını ack ile silemez, başkasının cihazını kaldıramaz). Düzenleme/silme yalnızca yazar tarafından; grup değişiklikleri yalnızca yöneticilerden kabul edilir (alıcı tarafında doğrulanır).
- **Oturum yönetimi:** Belirteçler sunucuda yalnızca SHA-256 özetiyle saklanır; cihaz kaldırıldığında oturum, WebSocket ve bekleyen zarflar silinir; parola değişince diğer oturumlar kapanır.
- **Günlükler:** İstek gövdeleri asla loglanmaz; çerez ve CSRF başlıkları maskelenir. Testler şifreli metnin, parolanın ve oturum belirtecinin loglara düşmediğini doğrular.
- **Yerel güvenlik:** Otomatik kilitlemede ana anahtar bellekten atılır; görsellerdeki EXIF/konum verisi yeniden kodlamayla temizlenir; bildirim önizlemesi varsayılan olarak kapalıdır.

## Bilinen sınırlamalar (dürüst liste)

1. **Web uygulaması güven sorunu:** Tarayıcı tabanlı her E2EE uygulamasında olduğu gibi, kodu sunan sunucu ele geçirilirse kullanıcılara kötü amaçlı JavaScript gönderebilir. Azaltma: kendi sunucunuzda barındırın, PWA olarak kurun, sürüm etiketli kaynak kodunu inceleyin.
2. **Sealed sender yok:** Gönderen–alıcı ilişkisi sunucuda görünür.
3. **Gruplar:** İstemci tarafı ikili (pairwise) yayılım kullanılır (Signal'in eski grup modeli gibi). Sender Keys ve sunucu tarafı grup kimlik bilgileri (zkgroup) yoktur; grup yöneticiliği istemcilerde doğrulanır.
4. **Geçmiş aktarımı:** Yeni bağlanan cihaza en yeni mesajlar (yaklaşık 60 MB metin) aktarılır. Parçalar rastgele AES-256-GCM anahtarıyla şifrelenir, anahtar Signal kanalından gider, sunucudaki kopya en fazla 1 gün durur. Kimliği sıfırlayarak giriş yapan cihaz geçmiş alamaz.
5. **Arka plan bildirimi:** Google/Mozilla/Apple/Microsoft push servisi, cihazınıza ne zaman bildirim geldiğini görür; gönderen ve içerik verilmez. Bildirim isteyen her mesaj, sohbetin alıcıya özel karma etiketini taşır; sunucu, cihazın sessize aldığı etiketleri bildirimsiz bırakır. Etiketten grubun kimliği veya üyeleri çıkarılamaz, ancak sunucu bir alıcıya gelen iki mesajın aynı gruptan olduğunu görebilir.
6. **Ekran görüntüsü engeli:** Tarayıcılar buna izin vermez; yalnızca "gizlilik perdesi" (odak kaybında bulanıklaştırma) sunulur.
7. **TOTP gizli anahtarı** sunucu veritabanında düz saklanır (sunucu zaten parola doğrulayıcısıdır; ayrı bir anahtar kasası ücretsiz katmanda yoktur).
8. **İletildi bilgisi** her zaman gönderilir; okundu bilgisi kapatılabilir.
9. **Bu cihazda açık kal** (varsayılan kapalı): kasa anahtarı dışa aktarılamayan bir `CryptoKey` olarak tarayıcı deposunda tutulur. Cihazın kilidini açabilen veya tarayıcı profiline erişen biri mesajları okuyabilir. Elle kilitlemek anahtarı siler.
10. **Kilitli sohbetler** arayüz korumasıdır; ayrı bir anahtarla şifrelenmez, ana kasanın anahtarını paylaşır.
11. **Bağımsız denetim yapılmamıştır.** Üretim kullanımı öncesinde profesyonel kriptografi ve uygulama güvenliği denetimi önerilir.

## Açık bildirimi

Bir güvenlik açığı bulursanız lütfen herkese açık issue açmak yerine depo sahibine GitHub üzerinden özel güvenlik bildirimi (Security Advisory) ile ulaşın.

## Zamanlanmış mesaj, kanal ve grup araması

- **Zamanlanmış mesaj:** Metin rastgele bir AES-256-GCM anahtarıyla kilitlenir. Kilitli metin alıcıya Signal kanalından hemen gider; anahtar sunucuda durur ve vakti gelince bırakılır. Sunucu anahtarı görür ama metni göremez; alıcı metni tutar ama anahtarı yoktur. İkisi anlaşırsa mesaj erken okunabilir. Sunucu, zamanlanmış mesajın kime ve ne zaman gideceğini bilir; değiştirilmiş bir istemci kilitli bir mesajın geldiğini fark edebilir.
- **Kanal:** Sunucu kanalı bilmez; mesaj her aboneye ayrı ayrı şifrelenir. Yöneticiler abone listesini ve oyları görür; abonelere yalnızca yöneticiler ve toplam sayı bildirilir.
- **Davet bağlantısı:** Bağlantıyı ele geçiren herkes katılabilir. Yöneticinin cihazı sırrı doğrular; bağlantı yenilenince eskisi geçersiz olur.
- **Grup araması:** Her kişi çifti ayrı DTLS-SRTP bağlantısı kurar, parmak izleri Signal kanalından gider. Doğrudan bağlantıda katılımcılar birbirinin IP adresini görebilir.
- **TURN:** Yapılandırılırsa aktarıcı sağlayıcı IP adreslerini ve trafik hacmini görür, içeriği göremez.
