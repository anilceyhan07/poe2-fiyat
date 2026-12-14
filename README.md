# PoE2 Fiyat – Android uygulaması

Uygulama trade API'ye doğrudan telefondan istek atar, sunucu gerekmez.

## Başlamadan önce
`www/app.js` dosyasının başındaki `UA` satırına kendi mail adresini yaz (GGG tanımlayıcı User-Agent ister).

## APK'yı bulutta derleme (Android Studio gerekmez)
1. github.com'da hesap aç ve yeni bir depo (repository) oluştur.
2. Bu klasörün içindekileri depoya yükle (`.github/workflows/build-apk.yml` dosyası dahil).
3. Depoda Actions sekmesine gir, "Build APK" iş akışını "Run workflow" ile başlat (main'e yükleme de tetikler). Yaklaşık 5-10 dakika sürer.
4. Bittiğinde çalışmanın sayfasında "poe2-fiyat-apk" çıktısını indir, zip'in içinde `app-debug.apk` vardır.
5. APK'yı telefona aktar, "bilinmeyen kaynaklardan yükleme" iznini verip kur.

## Bilgisayarda derleme (Android Studio ile)
    npm install
    npx cap add android
    npx cap sync android
    npx cap open android   # Build > Build APK(s)

## Notlar
- Bu bir debug APK'sıdır; Play Store için imzalı sürüm gerekir.
- Sonuç gelmezse `www/app.js` içinde `STATUS` değerini "securable" yapıp tekrar dene.
- Stat listesi ilk kullanımda indirilir ve telefonda saklanır.
