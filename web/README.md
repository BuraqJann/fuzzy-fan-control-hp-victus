# HP Victus — Bulanık Sugeno Fan Kontrol (Web Arayüzü)

Bu klasör, ana proje notebook'unun (`../BulanıkMantık_Proje.ipynb`) **interaktif web arayüzüdür**.

## Tek Doğru Kaynak: Notebook

Bu web uygulamasının özelliği: **bulanık mantık kodu burada tekrarlanmamıştır**. Sunucu açılırken `app.py`, notebook'u doğrudan okur ve şu hücreleri çalıştırır:

- **Cell 2** → `trimf`, `trapmf` (üyelik fonksiyonu primitifleri)
- **Cell 6** → `fuzzify_cpu`, `fuzzify_gpu`, `fuzzify_load`, `sugeno_inference` (çıkarım motoru)
- **Cell 12** → 5 test senaryosu (AST ile `senaryolar` listesi çıkarılır)

Notebook'taki algoritmayı değiştirirsen web arayüzü de otomatik güncellenir. Üyelik fonksiyonu varsayılan değerleri (DEFAULT_PARAMS) AST ile `fuzzify_*` fonksiyonlarının gövdesinden çıkarılır — yani notebook'taki sayıyı değiştirirsen burada da değişir.

> **Web arayüzünün tek "ekstra" mantığı**: kullanıcı MF köşelerini sürüklediğinde, notebook'taki `fuzzify_*` fonksiyonları geçici olarak monkey-patch edilir ve notebook'un `sugeno_inference`'ı bu özel parametrelerle çağrılır. Çıkarım algoritmasının kendisine **dokunulmaz**.

## Özellikler

- **Anlık girişler:** CPU °C, GPU °C, Yük %, Güç Modu (Eco/Balanced/Performance)
- **Sürüklenebilir üyelik fonksiyonları:** Üçgen ve yamukların köşelerini fareyle yakala, yatayda sürükle, sistem anlık olarak yeniden hesaplasın
- **Aktif kurallar (Sugeno çıkış diyagramı):** Hangi kurallar tetiklendi, ağırlıkları (w) ve katkıları (z)
- **3B karar yüzeyi:** CPU × GPU × Fan RPM topolojisi, mouse ile döndürülebilir
- **5 hazır test senaryosu:** Notebook Cell 12'deki sensitivity analiz senaryoları (otomatik yüklenir)
- **Klavye kısayolları:** `R` = Sıfırla, `1-5` = senaryolar, `Esc` = modal kapat

## Kurulum

Gereksinim: Python 3.9+

```bash
pip install -r requirements.txt
```

## Çalıştırma

```bash
python app.py
```

Beklenen çıktı:
```
================================================================
  HP Victus Bulanık Sugeno - Web Arayüzü
  Algoritma kaynağı: BulanıkMantık_Proje.ipynb
  Yüklenen MF set sayısı: 11
  Yüklenen test senaryosu: 5
  Sanity (CPU=40,GPU=85,Yük=90,Balanced): 3400 RPM (notebook ile uyumlu)
================================================================
  Tarayıcı: http://127.0.0.1:5000
  Durdur:   Ctrl+C
================================================================
```

Tarayıcıdan aç: **http://127.0.0.1:5000**. Durdurmak için terminalde `Ctrl + C`.

## Dosya Yapısı

```
Kodlar/
├── BulanıkMantık_Proje.ipynb    ← Algoritmanın TEK kaynağı (web buradan okur)
└── web/
    ├── app.py                   Notebook yükleyici + Flask sunucu (5 endpoint)
    ├── requirements.txt         Bağımlılıklar (flask, numpy)
    ├── README.md                Bu dosya
    └── static/
        ├── index.html           Tek sayfalı web arayüzü
        ├── style.css            Karanlık dashboard teması
        └── app.js               Plotly grafikleri + drag etkileşimi
```

## Mimari

```
┌──────────────────────────────┐    HTTP/JSON    ┌──────────────────────────────┐
│ Tarayıcı (Plotly.js + JS)    │ <-------------> │ Flask backend (app.py)       │
│ - Slider, MF köşesi sürükle  │                 │ - notebook'u runtime'da yükler │
│ - Görselleştirme             │                 │ - fuzzify_* monkey-patch     │
└──────────────────────────────┘                 └──────────────┬───────────────┘
                                                                │ exec
                                                                ▼
                                                 ┌──────────────────────────────┐
                                                 │ ../BulanıkMantık_Proje.ipynb │
                                                 │ - Cell 2: trimf, trapmf      │
                                                 │ - Cell 6: sugeno_inference   │
                                                 │ - Cell 12: senaryolar        │
                                                 └──────────────────────────────┘
```

## Notebook ile Senkronizasyon

Notebook'ta bir şey değiştirirsen ne olur:

| Notebook'ta değişiklik | Web sonucu |
|---|---|
| `trimf` veya `trapmf` matematiği değiştirilirse | Web otomatik kullanır |
| `sugeno_inference` mantığı değiştirilirse | Web otomatik kullanır |
| `fuzzify_cpu` içindeki sayı değiştirilirse (örn. CPU Sıcak'ı `[70,75,80,90]` → `[65,70,75,85]`) | DEFAULT_PARAMS otomatik güncellenir, web yeni varsayılanlarla açılır |
| Yeni bir senaryo eklenirse (Cell 12) | Web otomatik 6. senaryo butonu üretir |

Tek istisna: notebook'a yeni bir dilsel etiket eklenirse (örn. CPU'ya "Çok Sıcak"), `LABEL_META` güncellenmesi gerekir (renk + harf etiketi tanımı için, [static/app.js:18](static/app.js#L18)).

## Sunum Senaryosu Önerisi

1. **Aç** → CPU=56, GPU=59, Yük=23, Balanced
2. **Senaryo 5 → "Cehennem"** → tüm grafikler 5800'e doğru hareket eder
3. **Eco** moduna geç → 4000'de clamp, sarı uyarı
4. **CPU Kritik yamuğunun sol köşesini (a=85) sürükle** → 75'e çek; aktif kurallar ve RPM anlık değişir
5. **`R`** → MF değerleri default'a döner
6. **3B yüzeyi mouse ile çevir**, yük slider'ını oynat
7. **`ℹ Bilgi`** → 48 kural ve mimari diyagramı

## Teknik Notlar

- **Lokal sunucu:** Sadece `127.0.0.1`'de dinler, dış ağa açık değildir
- **"Hazır web tabanlı bulanık sistem aracı" kullanılmamıştır:** Flask sadece HTTP framework. Bulanık matematik notebook'taki özgün koddan gelir; `app.py` sadece HTTP sarmalayıcısıdır.
- **Plotly.js CDN'den yüklenir.** Offline gerekirse `plotly.min.js` indirilip `static/`'e konup `index.html`'deki script `src` güncellenir.
