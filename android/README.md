# Nexora Android uygulaması

Trusted Web Activity (TWA): uygulama, Nexora sitesini telefondaki Chrome motoruyla tam ekran açar. Site güncellenince uygulama da güncellenmiş olur; mağazaya yeni sürüm yüklemek yalnızca simge, ad, izin veya hedef Android sürümü değişince gerekir.

- Paket adı: `com.selcukyus.nexora` (Play'de yayımlandıktan sonra **değiştirilemez**)
- Hedef: Android 16 (API 36), en düşük: Android 6 (API 23)
- Site adresi `app/build.gradle` içindeki `siteHost` satırındadır (ayrıca `res/xml/shortcuts.xml`)

## Derleme

`.github/workflows/android.yml` imzasız APK ve AAB üretir (Actions → Android → *nexora-android-unsigned*). İmza anahtarı bilinçli olarak depoda ve GitHub'da tutulmaz.

```bash
# AAB (Google Play)
jarsigner -sigalg SHA256withRSA -digestalg SHA-256 -keystore nexora-upload.jks app-release.aab nexora
# APK (telefona doğrudan kurulum)
java -jar apksigner.jar sign --ks nexora-upload.jks --ks-key-alias nexora --out Nexora.apk app-release-unsigned.apk
```

Yeni sürüm yüklerken `versionCode` değerini artırın.

## Play'e yükledikten sonra (tek sefer)

Google Play, uygulamayı kendi anahtarıyla yeniden imzalar. Play Console'daki **uygulama imzalama anahtarı sertifikasının SHA-256 parmak izini** Render'da `ANDROID_CERT_SHA256` ortam değişkenine ekleyin. Eklenmezse Play'den kurulan uygulama üstte adres çubuğuyla açılır ve bildirimler Chrome adına görünür.

Denetim: `https://nexora-aky0.onrender.com/.well-known/assetlinks.json`
