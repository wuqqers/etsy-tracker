# Etsy Tracker

Arkadaşının tek bağlantıyla canlı takip edebileceği, senin de kendi bilgisayarından tek tıkla güncellediğin paket takip sistemi. Sunucu ya da sürekli açık bir cihaz gerekmez: panel değişikliği `docs/` altına yazar, kendi bilgisayarındaki git oturumuyla GitHub'a gönderir, GitHub Pages birkaç saniye içinde yayına alır.

- **Arkadaş sayfası:** <https://wuqqers.github.io/etsy-tracker/p-drvxax8p5twifi0b9xg5c8io/>
- **Depo:** <https://github.com/wuqqers/etsy-tracker> (herkese açık; sayfa yalnızca tahmin edilemeyen bağlantıyla bulunur, ayrıca `noindex` ve `robots.txt` ile arama motorlarına kapalıdır)
- **Kök sayfa:** <https://wuqqers.github.io/etsy-tracker/> (nötr tanıtım; slug içermez)

> Gizlilik notu: Bağlantıdaki rastgele slug bir şifre değildir, sadece adresin tahmin edilmesini zorlaştırır. Adresi yalnızca görmesini istediğin kişiyle paylaş. İstersen **Ayarlar → Gizlilik** bölümünden sayfa PIN’i koyabilirsin; PIN arkadaş sayfasını açar ama `data.json` dosyasını doğrudan okuyan teknik birini durdurmaz. PIN’in düz hali yalnızca yerel `panel/config.json` içinde tutulur; gönderdiğin WhatsApp mesajına otomatik eklenir, siteye yalnızca özeti gider. WhatsApp numaran ve panel ayarların siteye hiçbir zaman gönderilmez.

## Günlük kullanım

1. Masaüstündeki **Etsy Tracker** kısayoluna çift tıkla. Panel, Edge/Chrome'da ayrı bir uygulama penceresinde açılır; arkada görünmez bir Node yardımcısı çalışır.
2. Ürün yükledikçe **+1**, **+5**, **+10** düğmelerine bas. Yanlış olduysa **Bugünkü toplamı düzelt** kutusuna doğru sayıyı yazıp **Uygula**'ya bas ya da **Son işlemi geri al** ile son kaydı geri al.
3. İstersen **Bugüne kısa bir not** bırak. Arkadaş sayfasında en son 3 not görünür.
4. Her değişiklik kendiliğinden kaydedilir ve birkaç saniye içinde yayınlanır. Sağ üstteki durum göstergesi **Yayında** olduğunda canlı sayfa doğrulanmış demektir.
5. **Paylaş** kartına WhatsApp numaranı kaydet. **WhatsApp'tan bildir** düğmesi mesajı hazır şekilde `wa.me` sohbetini açar; mesajı sen gönderirsin. Bu düğme her zaman hazırdır.
6. Paket hedefe ulaşınca panelde kutlama penceresi açılır: **WhatsApp'tan bildir** ve **Yeni paket başlat**. Yeni paket başlatıldığında hedefe ulaşmış eski paket otomatik olarak arşive taşınır.
7. Panel penceresini kapatman yeterli; yardımcı yaklaşık 3 dakika sessiz kalınca kendiliğinden kapanır.

Kısayol çalışmazsa proje klasöründeki `Etsy Tracker.vbs` dosyasına çift tıklayabilir ya da terminalde `npm start` çalıştırabilirsin (pencere açmamak için `node panel/server.js --no-open`).

## Arkadaş sayfası

- İlerleme etiketi: yüklenen / hedef, yüzde, kazanç ve paket değeri, son 7 günün temposuna göre tahmini bitiş.
- **Son 7 gün** çubukları ve günlük ortalama.
- **Ürün rafı:** her `Ürün N` klasöründen `1.jpg` otomatik olarak 760 px webp'ye çevrilir. Paket aralığındaki yüklenen ürünler sıcak ve parlak, kalanlar soluk ve kilitli görünür. Yüklenen bir kareye tıklayınca büyük görsel (lightbox) açılır; oklarla gezilir, `Esc` ile kapanır.
- **Biten paketler:** arşivdeki paketler fiş görünümünde listelenir (yüklenen ürün, ürün başı fiyat, toplam).
- Birden fazla mağaza varsa üstte sekme olarak görünür. Açık tema varsayılandır; koyu tema sağ üstteki düğmeyle seçilir ve tarayıcıda hatırlanır.
- PIN koyduysan sayfa önce “Atölye kapısı” ekranını gösterir; PIN aynı tarayıcıda oturum boyunca bir kez girilir.
- Sayfa 60 saniyede bir `data.json` dosyasını yoklar; sen yayınladıktan sonra arkadaşının sayfası da kendiliğinden güncellenir.

Para her yerde **kazanç** ve **paket değeri** olarak gösterilir; ödendi ödenmedi bilgisi içermez. Paket açılırken ürün başı fiyat o pakete sabitlenir; sonradan değiştirdiğin varsayılan fiyat eski paketleri etkilemez.

## Paketler, arşiv ve ayarlar

- **Yeni paket başlat:** ürün aralığı ve ad, bir önceki paketin hedefinden devam edecek şekilde önceden dolar (ör. `Ürün 1–116` bitince `Ürün 117–232`). Aralık, hedef veya ad alanlarından birini değiştirince diğerleri uyumlu şekilde güncellenir.
- **Düzenle:** aktif ya da arşivdeki bir paketin adı, aralığı, hedefi, ürün başı fiyatı ve tarihi değiştirilebilir.
- **Manuel arşiv kaydı:** sistemden önce biten paketleri (yüklenen ürün, hedef, ürün başı fiyat, bitiş tarihi) elle arşive ekleyebilirsin. Manuel kayıtlar düzenlenip silinebilir.
- **Ayarlar (dişli simgesi):** sayfa başlığı, varsayılan ürün başı fiyat, para birimi simgesi, ürün klasörü yolu, sayfa PIN’i; mağaza ekleme, adını değiştirme ve silme. Silinen mağazanın paketleri de silinir.

## Ürün görselleri

- Kaynak klasör `panel/config.json` içindeki `productDir` değeridir (şu an `C:\Users\omere\Downloads\duzenli`).
- Yalnızca adı `Ürün N` (veya `Urun N`) olan klasörler taranır; `k-product-saver` gibi diğer klasörler yok sayılır.
- Her klasörden önce `1.jpg` alınır; yoksa ilk görsel kullanılır. Görsel en fazla 760 px'e küçültülüp kalite 75 webp olarak `docs/<slug>/products/<N>.webp` altına yazılır (116 görsel takımı yaklaşık 10,5 MB).
- Panel açılışında klasör sessizce taranır; yeni eklenen klasörlerin görselleri üretilir ve yayınlanır. Kaynak dosyanın değişiklik zamanı ve boyutu aynıysa görsel yeniden üretilmez (`panel/.cache/images.json`).
- Paneldeki **Ürün görselleri** kartından elle tarama başlatılabilir. İlk kurulumda tüm görselleri üretmek için: `npm run sync-images`.

## Yayın nasıl çalışıyor?

- Panel `docs/<slug>/data.json` dosyasını atomik olarak yazar ve ~1 saniye sonra yayın kuyruğunu başlatır.
- `git add` yalnızca `docs/<slug>/data.json` ve `docs/<slug>/products` yollarıyla sınırlıdır; başka bir dosyaya dokunmaz.
- Değişiklik varsa `panel: MarryHome · Ürün 1–116: 8/116` gibi bir mesajla commit atılır, `origin main` dalına push edilir (kimlik doğrulama için bu bilgisayardaki Git Credential Manager oturumu kullanılır; GitHub token dosyada tutulmaz).
- Push'tan sonra canlı `data.json` adresi yoklanır; yeni `updatedAt` görülünce durum **Yayında** olur. Birkaç dakika içinde yansımazsa kartta **Tekrar dene** çıkar.
- Yayın sırasında yeni bir değişiklik gelirse kuyruk son turun bitmesini bekleyip onu da yayınlar.
- GitHub Pages ilk yayında 1–2 dakika gecikebilir. `main` dalına `/docs` klasöründen yayın yapacak şekilde ayarlanmıştır.

## Klasör düzeni

```
Etsy Tracker.vbs        Masaüstü kısayolunun çalıştırdığı sessiz başlatıcı
panel/                  Yerel panel (siteye yayınlanmaz)
  server.js             127.0.0.1:4780 üzerinde API, yayın kuyruğu, boşta kapanma
  product-sync.js       Ürün klasörü → webp senkronu (sharp)
  sync-images-cli.js    Elle görsel senkronu
  index.html, panel.css, panel.js
  config.json           Yerel ayarlar (git dışı): slug, siteUrl, productDir, WhatsApp numarası
  .cache/images.json    Görsel önbelleği (git dışı)
docs/                   GitHub Pages'in yayınladığı klasör
  index.html            Nötr kök sayfa
  robots.txt            Arama motorlarına kapalı
  assets/               tokens.css, base.css, app.css, app.js, tracker-core.js, yazı tipleri
  <slug>/index.html     Arkadaş sayfası kabuğu
  <slug>/data.json      Canlı durum (panel tarafından yazılır)
  <slug>/products/      Ürün görselleri (1.webp … 116.webp)
scripts/seed.js         Açılış verilerini yeniden yazar (dikkat: mevcut durumu sıfırlar)
```

## Yapılandırma

`panel/config.json` (git tarafından yok sayılır):

```json
{
  "repo": "wuqqers/etsy-tracker",
  "branch": "main",
  "slug": "p-drvxax8p5twifi0b9xg5c8io",
  "siteUrl": "https://wuqqers.github.io/etsy-tracker/p-drvxax8p5twifi0b9xg5c8io/",
  "productDir": "C:\\Users\\omere\\Downloads\\duzenli",
  "whatsappNumber": "",
  "pagePin": "",
  "port": 4780
}
```

- **Slug'ı değiştirmek istersen:** `docs/<eski-slug>` klasörünü yeni rastgele adla kopyala, `panel/config.json` içindeki `slug` ve `siteUrl` alanlarını güncelle, eski klasörü sil ve değişikliği commit'leyip push et. Eski bağlantı yayından kalkar.
- **Port doluysa:** yardımcı zaten çalışan paneli açar ve kendisi çıkar.
- **Ortam değişkenleri:** `ET_PORT` portu, `ET_IDLE_MS` boşta kapanma süresini (ms; `0` kapatır) geçici olarak değiştirir.

## Sorun giderme

- **Panel açılmıyor:** `panel/server.log` dosyasına bak; Node kurulu mu diye kontrol et (`node -v`). Gerekirse proje klasöründe `npm install` çalıştır.
- **Yayın hatası:** Yayın kartındaki hata metnini oku. Kimlik doğrulama hatasıysa terminalde bir kez `git push` çalıştırıp GitHub oturumunu tazele. Uzak depo ilerideyse `git pull --rebase` gerektiğini hatırlatan bir mesaj görürsün.
- **Görsel görünmüyor:** Kaynak klasörde ilgili `Ürün N` klasörünün var olduğundan ve paneldeki klasör yolunun doğru olduğundan emin ol; ardından **Taramayı başlat**'a bas. Görseli olmayan karelerde “Görsel yok / Görsel bekleniyor” yazar.
- **Yanlış ürün sayısı girdim:** **Son işlemi geri al** ya da bugünkü toplamı düzelt. Geçmiş bir günü düzeltmek için paketi düzenleyip arşiv/manuel kayıt kullanılabilir.

## Komutlar

```bash
npm install            # sharp dahil bağımlılıkları kurar
npm start              # paneli açar (varsayılan olarak uygulama penceresi)
npm run sync-images    # ürün görsellerini elle senkronlar
npm run seed           # açılış verisini sıfırlar (mevcut durumu ezer)
node panel/server.js --no-open   # pencere açmadan başlatır
```
