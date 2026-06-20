# Bulanık Mantık Tabanlı Akıllı Fan Kontrol Sistemi

> HP Victus R1028NT dizüstü bilgisayarı için **Tip-0 Sugeno** bulanık çıkarım sistemiyle tasarlanmış, gerçek zamanlı ve interaktif bir fan kontrol projesi.
>
> *A from-scratch Type-0 Sugeno fuzzy inference system that controls laptop fan speed from CPU/GPU temperature and load — with an interactive web dashboard where you can drag membership-function corners and watch the output update live.*

---

## 🎯 Proje Hakkında

Dizüstü bilgisayarların fabrika fan profilleri genellikle kademeli (lookup-table) çalışır: bir sıcaklık eşiği aşıldığı anda fan bir üst devire atlar. Bu da yük dalgalandığında rahatsız edici "fan av" (hunting) davranışına yol açar.

Bu proje, fan hızını **üç giriş değişkenini birlikte** değerlendirerek yumuşak geçişlerle belirleyen bir bulanık mantık kontrolörü sunar:

| | Değişken | Evren | Dilsel Etiketler |
|---|---|---|---|
| **Giriş** | CPU Sıcaklığı | 30–100 °C | Serin, Normal, Sıcak, Kritik |
| **Giriş** | GPU Sıcaklığı | 30–90 °C | Serin, Normal, Sıcak, Kritik |
| **Giriş** | CPU Yükü | 0–100 % | Boşta, Orta, Ağır |
| **Çıkış** | Fan Hızı | 2300–5800 RPM | 48 Sugeno singleton |

Üyelik fonksiyonları (`trimf`, `trapmf`) **hazır kütüphane kullanılmadan** sıfırdan NumPy ile kodlanmıştır. 48 kuralın tamamı, her dilsel etikete bir ağırlık katsayısı atayan "toplamsal şiddet" matrisi ile sistematik olarak üretilmiştir:

```
z = 2300 + (w_CPU + w_GPU + w_Yük) × 100   RPM
```

Ayrıca **Eco / Balanced / Performance** güç modları, çıkış uzayında bir "output clamping" katmanı olarak entegre edilmiştir (Eco ≤ 4000 RPM, Performance ≥ 4000 RPM).

---

## 🖥️ İnteraktif Web Arayüzü

`web/` klasöründeki Flask + Plotly.js uygulaması, notebook'taki algoritmayı **çalışma zamanında doğrudan okuyup** tarayıcıda canlı bir dashboard olarak sunar:

- **Sürüklenebilir üyelik fonksiyonları** — üçgen/yamuk köşelerini fareyle yakala, RPM çıkışı ve aktif kurallar anında güncellensin
- **Aktif kurallar diyagramı** — hangi kurallar ateşlendi, ağırlıkları (w) ve katkıları (z) ile
- **3B karar yüzeyi** — CPU × GPU × RPM topolojisi, mouse ile döndürülebilir
- **Test senaryoları & parametre hassasiyet analizi** — 5 sınır senaryosu ve MF parametre süpürmesi

> Önemli: Bulanık matematik tamamen Python tarafındadır. Frontend yalnızca görselleştirir — hiçbir çıkarım JavaScript'te tekrar yazılmaz. Tek doğru kaynak notebook'tur.

---

## 🚀 Çalıştırma

```bash
cd web
pip install -r requirements.txt
python app.py
```

Ardından tarayıcıda: **http://127.0.0.1:5000**

Çekirdek algoritmayı doğrudan incelemek için kök dizindeki [`BulanıkMantık_Proje.ipynb`](BulanıkMantık_Proje.ipynb) notebook'unu açabilirsiniz — üyelik fonksiyonu grafikleri, çıkarım motoru, 3B yüzey ve test senaryoları adım adım açıklanmıştır.

---

## 🏗️ Mimari

```
[Tarayıcı: Plotly.js]  ⇄  HTTP/JSON  ⇄  [Flask: app.py]  ──exec──►  [BulanıkMantık_Proje.ipynb]
   Slider / MF drag                       4 REST endpoint            trimf · trapmf
   Görselleştirme                         numpy serileştirme         sugeno_inference (48 kural)
```

```
fuzzy-fan-control-hp-victus/
├── BulanıkMantık_Proje.ipynb     Çekirdek algoritma (tek doğru kaynak)
└── web/
    ├── app.py                    Flask sunucu + notebook yükleyici
    ├── requirements.txt          flask, numpy
    ├── README.md                 Web arayüzü detayları
    └── static/                   index.html · style.css · app.js
```

---

## 🧠 Neden Sugeno?

| | Sugeno (kullanılan) | Mamdani (alternatif) |
|---|---|---|
| Durulaştırma | Ağırlıklı ortalama (< 1 ms) | Centroid (sayısal entegrasyon) |
| Donanım uyumu | Keskin sayı → snap-to-100 doğal | Kesirli centroid, ek yuvarlama |
| Analiz | Türevlenebilir, kararlılık analizine uygun | Daha zor |

Fan kontrolü gömülü bir EC chip'te saniyede onlarca kez çalışacağından, Sugeno'nun düşük hesaplama maliyeti belirleyici oldu.

---

## 🛠️ Teknolojiler

`Python` · `NumPy` · `Flask` · `Plotly.js` · `Jupyter`

---

## 📌 Not

Bu depo, bir üniversite dönem projesinin portföy sürümüdür. Çekirdek bulanık mantık algoritması ve interaktif arayüzü içerir.
