# Gezi Planlayıcı

Tarayıcıda çalışan, ücretsiz bir gezi planlayıcı. Şehir, gün sayısı ve bütçe seçerek günlük rota oluşturur ve haritada gösterir.

## Kullanım

`index.html` dosyasını tarayıcıda açın. Plan, tarayıcının yerel depolamasına kaydedilir.

## Veri

Yerler `data/places.json` dosyasında tutulur. Her kayıt şu alanları içerir: `id`, `name`, `city`, `category`, `lat`, `lng`, `duration_min`, `price_try`, `description`.

## Yol haritası

1. Veri hazırlığı: tek şehir için 15-20 yer.
2. Plan formu ve günlük liste.
3. Harita ve yerel kaydetme.
4. Mobil uyum, bütçe özeti, GitHub Pages yayını.

## Teknoloji

HTML, CSS, JavaScript ve harita için Leaflet (OpenStreetMap). Ücretli API kullanılmaz.
