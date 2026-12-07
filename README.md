# 🫀 EMG Lab

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-MLP-F7931E?logo=scikitlearn&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

**Sirt elektromiogramma (EMG) generatori, real vaqtli filtrlash, PostgreSQL arxivi, MLP neyron tarmog'i va ochiq FastAPI** — bitta sahifali sayt ko'rinishida.

Sayt 8 ta mushakning (biceps, triceps, deltoid, bilak, trapetsiya, quadriceps, hamstring, boldir) haqiqiyga yaqin sun'iy EMG signalini hosil qiladi, uni 3 bosqichli filtrdan o'tkazib ko'rsatadi, hammasini bazaga yozadi va **MLP** yordamida signalning o'zidan qaysi mushak ekanini aniqlaydi.

![Umumiy ko'rinish](docs/img/01-overview.jpg)

> ⚠️ **Eslatma.** Signal **sun'iy** (fiziologik model asosida) va tibbiy tashxis uchun yaroqsiz. Loyiha o'quv maqsadida yaratilgan.

---

## Mundarija
- [Imkoniyatlar](#imkoniyatlar)
- [Tez boshlash](#tez-boshlash)
  - [A) Docker bilan (tavsiya etiladi)](#a-docker-bilan-tavsiya-etiladi)
  - [B) Ilovani o'zingiz yurgizish](#b-ilovani-ozingiz-yurgizish)
- [Saytdan foydalanish](#saytdan-foydalanish)
- [Signal qanday hosil qilinadi](#signal-qanday-hosil-qilinadi)
- [Filtrlash zanjiri](#filtrlash-zanjiri)
- [MLP neyron tarmog'i](#mlp-neyron-tarmogi)
- [API](#api)
- [Sozlamalar (.env)](#sozlamalar-env)
- [Loyiha tuzilishi](#loyiha-tuzilishi)
- [GitHub ga joylash va serverga o'rnatish](#github-ga-joylash-va-serverga-ornatish)
- [Muammolar va yechimlar](#muammolar-va-yechimlar)
- [Rasmlar haqida](#rasmlar-haqida)
- [Litsenziya](#litsenziya)

---

## Imkoniyatlar

| | |
|---|---|
| 🎛 **Dumaloq tanlagich** | 8 ta mushak; strelkalar, scroll, ←/→ tugmalari yoki nomga bosish bilan tanlanadi, har burilishda ovoz chiqadi |
| 📈 **Real vaqtli oscilloskop** | Asl signal → filtr bosqichlari → tozalangan signal, 2000 Hz |
| 🧪 **Filtrlash jarayoni** | Har bir filtr nimani olib tashlagani alohida ko'rsatiladi; spektr va filtr chastota javobi |
| 🧠 **MLP** | Signaldan mushak turini jonli aniqlaydi; tarmoq faollashuvi haqiqiy vaznlar bilan chiziladi |
| 🗄 **PostgreSQL** | To'xtatilganda asl + filtrlangan signal sana, tur va hajm bilan yoziladi |
| 📋 **Jadval paneli** | Yozuvni bossangiz o'ngdan ikkita jadval ochiladi (yuz minglab nuqta ham tez, virtual scroll) |
| 🐢 **Tezlik** | 0.1× / 0.25× / 0.5× / 1× — signalni vizual kuzatish uchun sekinlashtirish |
| 📚 **Ochiq API** | FastAPI + Swagger, avtorizatsiyasiz, 1 soniyada 5 so'rov chegarasi |

---

## Tez boshlash

Kerak bo'ladi: **Docker** (A usul) yoki **Python 3.10+** va Docker (B usul).

### A) Docker bilan (tavsiya etiladi)

Ilova ham, baza ham konteynerlarda — boshqa hech narsa o'rnatish shart emas.

```bash
git clone <repo-manzili> emg-lab
cd emg-lab
docker compose up -d --build
```

Tayyor: **http://localhost:8000** (API hujjati: http://localhost:8000/api/v1/docs).

> Birinchi ishga tushishda MLP fonda o'qitiladi (~15 soniya). Shu vaqtda MLP kartasida "o'qitilmoqda…" yoziladi; keyin model `emglab-cache` volume'iga saqlanadi va keyingi safar darrov yuklanadi.

Foydali buyruqlar:

```bash
docker compose ps                  # holat (app va db "healthy" bo'lishi kerak)
docker compose logs -f app         # ilova loglari
docker compose stop                # to'xtatish
docker compose start               # qayta yoqish
docker compose down                # o'chirish (ma'lumotlar SAQLANADI)
docker compose down -v             # o'chirish + bazani va MLP keshini ham tozalash
docker compose up -d --build       # kod o'zgargach qayta yig'ish
```

Parol va portlarni o'zgartirish: `cp .env.example .env` qilib, `POSTGRES_PASSWORD`, `PORT`, `DB_PORT` ni tahrirlang.

### B) Ilovani o'zingiz yurgizish

Faqat bazani Docker'da, ilovani o'zingizning Python'ingizda ishga tushirasiz (kod ustida ishlash uchun qulay):

```bash
docker compose up -d db                  # PostgreSQL  -> localhost:5442
python -m venv .venv
.venv\Scripts\activate                   # Linux/macOS:  source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env                     # Windows: copy .env.example .env
python -m app                            # http://127.0.0.1:8000
```

Baza ishga tushmagan bo'lsa ham sayt ochiladi (faqat yozuvlar saqlanmaydi); baza yoqilgach ulanish **avtomatik** tiklanadi.

---

## Saytdan foydalanish

### 1. Mushakni tanlash

![Dumaloq](docs/img/02-dial.png)

- **Strelkalar** (`‹` `›`) yoki **sichqoncha g'ildiragi** — halqa aylanadi, tepadagi sariq belgi tanlangan mushakni ko'rsatadi. Har bir burilishda mexanik "klik" ovozi chiqadi (yuqori o'ngdagi 🔊 tugmasi bilan o'chirish mumkin).
- Klaviaturada **←** / **→**; halqadagi nomga bosish ham tanlaydi.
- Markazdagi **mushak rasmini bossangiz** signal boshlanadi, **yana bossangiz** to'xtaydi (dumaloq qizil halqa bilan pulsatsiyalanadi).
- Signal **siz to'xtatmaguningizcha yoki boshqa mushak tanlamaguningizcha** davom etadi. Boshqa mushak tanlansa, oldingi yozuv to'xtatilib saqlanadi, yangisi markazga bosganingizda boshlanadi.

### 2. Ekranda nimani ko'rasiz

| Qism | Ma'nosi |
|---|---|
| **Mushak kartasi** | Anatomik rasm: mushak qisqarganda shishadi va qizaradi; ostida holat ("Qisqarmoqda — tirsak bukilmoqda") |
| **1 · Asl signal** | Datchikdan kelgan filtrlanmagan signal; chiplarda p-p amplituda va 50 Hz shovqin darajasi |
| **2 · Filtrlash jarayoni** | Zanjir: Datchik → 20 Hz → Notch → 450 Hz → PostgreSQL; har bir tugunda real RMS |
| **3 · Tozalangan signal** | Filtrdan o'tgan signal + binafsha RMS konvert; RMS, MAV, pik, MNF, MDF |
| **MLP kartasi** | Jonli bashorat va ehtimollar |
| **Tezlik** | Yuqoridagi 0.1×–1× tugmalari (faqat ko'rinishni sekinlashtiradi, bazaga yoziladigan ma'lumot o'zgarmaydi) |
| **📖 belgisi** | Yuqori o'ngda — API hujjatiga o'tadi |

### 3. Baza va jadval paneli

![Jadval paneli](docs/img/05-table-drawer.jpg)

- Dumaloq ostida bazadagi yozuvlar **signal turi bo'yicha** guruhlangan: yozuvlar soni va umumiy hajmi ko'rinadi.
- Yozuvni bossangiz **o'ngdan panel** chiqadi: yuqorida **asl**, pastda **filtrlangan** signal jadvali (har bir nuqta: indeks, vaqt ms, qiymat mV). Yonga surish uchun scroll / g'ildirak.
- Panel **Esc**, ✕ tugmasi, tashqariga bosish yoki fokus yo'qolganda yopiladi. Signal oqimi bunda **to'xtamaydi**.
- To'xtatilganda yozuv avtomatik saqlanadi (sahifa yopilib qolsa ham).

---

## Signal qanday hosil qilinadi

Generator oddiy tasodifiy shovqin emas, **fiziologik modelga** asoslangan (`app/emg.py`):

- Mushak = **motor birliklar puli** (60–140 ta). Kichik birliklar erta yollanadi va amplitudasi kichik, kattalari kech va kuchli (Genneman o'lcham prinsipi).
- Har bir birlik **uch fazali harakat potensiali** (MUAP) beradi; impuls chastotasi 8–36 Hz, intervallar o'zgaruvchanligi ≈ 18 %.
- Mushak buyrug'i: *dam olish → kuchayish → ushlab turish (fiziologik tremor, sekin dreyf) → bo'shashish*.
- Real o'lchov xalaqitlari: **50 Hz tarmoq shovqini** (+150 Hz), **harakat artefakti** va kabel tortilishi, tana yuqorisidagi mushaklarda **EKG aralashmasi**, kuchaytirgich shovqini.

O'rtacha chastota (MNF) 85–120 Hz — haqiqiy sirt EMG uchun odatiy diapazon.

---

## Filtrlash zanjiri

![Filtrlash](docs/img/03-filtering.png)

| Bosqich | Filtr | Nimani olib tashlaydi |
|---|---|---|
| ① | Butterworth 4-tartib, **yuqori 20 Hz** | sekin siljish, harakat artefakti |
| ② | **Notch** 50 Hz (Q=35) va 150 Hz (Q=30) | elektr tarmog'i shovqini va garmonikasi |
| ③ | Butterworth 4-tartib, **past 450 Hz** | mushak polosasidan yuqori shovqin |

Filtrlar real vaqtda, **holatni saqlagan** holda (SOS) ishlaydi. Har bir qatorda rangli chiziq — bosqich chiqishi, **qizil chiziq — olib tashlangan qism** (kirish − chiqish). O'ngdagi spektrda sariq — asl, yashil — tozalangan, punktir — zanjirning chastota javobi; 50 Hz cho'qqisining necha dB ga pasayganini ko'rasiz.

---

## MLP neyron tarmog'i

![MLP](docs/img/04-mlp.png)

Signalning o'zidan **qaysi mushak** ekanini aniqlaydi.

- **Kirish (13 belgi):** log RMS, nol kesishlar, WL/RMS, kurtozis, MNF, MDF va 7 ta chastota polosasi ulushi (1 soniyalik oyna, 0.5 s qadam).
- **Tuzilma:** `StandardScaler → MLPClassifier(16, 8)` → 8 sinf (softmax).
- **O'qitish:** generatordan 8 mushak × 10 sessiya; faqat faol oynalar (RMS ≥ 0.12 mV). Birinchi ishga tushishda ~15 s, keyin kesh (`.cache/mlp.pkl`).
- **Diagramma:** chiziqlar — haqiqiy vaznlar (sariq musbat, ko'k manfiy); tugun yorqinligi — shu paytdagi faollashuv; to'g'ri sinf yashil, xato — qizil.

**Natija (test to'plami, 628 oyna): umumiy aniqlik ≈ 69 %**

| Mushak | biceps | triceps | deltoid | bilak | trapetsiya | quadriceps | hamstring | boldir |
|---|---|---|---|---|---|---|---|---|
| Aniqlik | 57 % | 79 % | 59 % | 96 % | 96 % | 62 % | **24 %** | 82 % |

Hamstring quadriceps va deltoid bilan chalkashadi — ularning sun'iy signallari o'xshash. Model **sun'iy** ma'lumotda o'qitilgan; haqiqiy datchik signali uchun qayta o'qitish kerak. Tinch mushakda (RMS < 0.12 mV) tasniflash o'tkazilmaydi.

---

## API

![API hujjati](docs/img/06-api-docs.jpg)

Swagger: **`/api/v1/docs`** · ReDoc: `/api/v1/redoc` · OpenAPI: `/api/v1/openapi.json`

> **Avtorizatsiya yo'q** — API o'quv uchun ochiq. **Tezlik cheklovi:** bitta IP dan **1 soniyada 5 ta so'rov** (oshsa `429` + `Retry-After`) va bir vaqtda 5 tagacha jonli oqim.

| Maqsad | So'rov |
|---|---|
| Signal turlari | `GET /api/v1/signals` |
| **To'xtovsiz** jonli oqim (NDJSON), istalgan yoki bitta signal | `GET /api/v1/live/stream?signal=biceps` |
| 4 bosqichdan birini ajratib olish | `GET /api/v1/live/stream?stage=raw\|highpass\|notch\|filtered` |
| To'g'ridan-to'g'ri **asl** / **filtrlangan** | `GET /api/v1/live/raw` · `GET /api/v1/live/filtered` |
| Chekli oyna (N soniya) | `GET /api/v1/live/snapshot?signal=deltoid&seconds=2` |
| Baza statistikasi / ro'yxat | `GET /api/v1/db/summary` · `GET /api/v1/db/records` |
| Yozuv: **to'liq** / **davomiylik** / **vaqt oralig'i** | `/db/records/{id}/data` · `/duration` · `/interval?start_ms=1000&end_ms=3000` |
| Bitta signal turining hamma yozuvi | `GET /api/v1/db/signals/{signal}/data` |
| **MLP**: signal yuborib tur aniqlash | `POST /api/v1/mlp/classify` |
| **MLP**: bazadagi yozuvni tasniflash | `GET /api/v1/db/records/{id}/classify` |
| **MLP**: aniqlik, belgilar, xato matritsasi | `GET /api/v1/mlp/info` |

Jonli oqim paketi (har qatorda bitta JSON, qiymatlar **mV**, 2000 Hz):

```json
{"signal":"biceps","seq":12,"t_ms":600.0,"fs":2000,"n":200,"raw":[…],"filtered":[…],"activation":0.62}
```

### Misollar

```bash
# Biceps signalining tozalangan oqimi (to'xtatguncha, Ctrl+C)
curl -N "http://localhost:8000/api/v1/live/filtered?signal=biceps"

# 5 soniyalik oqim, hamma mushak, to'rtala bosqich
curl -N "http://localhost:8000/api/v1/live/stream?stage=all&seconds=5"

# Bazadagi 12-yozuvning 1–3 soniyasi (faqat filtrlangan)
curl "http://localhost:8000/api/v1/db/records/12/interval?start_ms=1000&end_ms=3000&stage=filtered"

# Yozuv davomiyligi
curl "http://localhost:8000/api/v1/db/records/12/duration"

# MLP bilan bazadagi yozuvni tasniflash
curl "http://localhost:8000/api/v1/db/records/12/classify"
```

Python:

```python
import json, requests

with requests.get("http://localhost:8000/api/v1/live/filtered",
                  params={"signal": "biceps", "seconds": 5}, stream=True) as r:
    for line in r.iter_lines():
        pkt = json.loads(line)
        print(pkt["seq"], len(pkt["filtered"]), pkt["activation"])
```

WebSocket: `ws://localhost:8000/api/v1/ws/live?signal=biceps&stage=filtered`

---

## Sozlamalar (.env)

`cp .env.example .env` (Windows: `copy .env.example .env`). `.env` **GitHub'ga yuborilmaydi** (`.gitignore` da).

| O'zgaruvchi | Standart | Ma'nosi |
|---|---|---|
| `DATABASE_URL` | `postgresql://emg:emg@localhost:5442/emg` | PostgreSQL manzili (`python -m app` uchun) |
| `HOST` / `PORT` | `127.0.0.1` / `8000` | Ilova manzili |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `emg` | Docker Compose'dagi baza |
| `DB_PORT` | `5442` | Bazaning tashqi porti |

---

## Loyiha tuzilishi

```
.
├── app/
│   ├── main.py        FastAPI ilovasi, Swagger tavsifi, statik fayllar
│   ├── api.py         Ochiq REST API (/api/v1/…)
│   ├── live.py        Sayt uchun WebSocket (oqim, yozish, MLP bashorati)
│   ├── emg.py         EMG generatori va filtr zanjiri
│   ├── mlp.py         MLP: o'qitish, bashorat, tasniflash
│   ├── db.py          PostgreSQL qatlami
│   ├── ratelimit.py   1 soniyada 5 so'rov cheklovi
│   ├── schemas.py     Javob sxemalari
│   └── config.py      Sozlamalar
├── static/            Sayt (HTML + CSS + JS, tashqi kutubxonasiz)
│   ├── index.html
│   ├── css/app.css
│   ├── js/            app, dial, figure, charts, dsp, table, audio
│   └── img/           mushak rasmlari
├── docs/img/          README uchun skrinshotlar
├── Dockerfile
├── docker-compose.yml ilova + PostgreSQL
├── requirements.txt
├── .env.example
├── LICENSE
└── .gitignore
```

**Baza sxemasi** (`recordings`): `id`, `signal_key`, `signal_name`, `started_at`, `stopped_at`, `fs`, `n_samples`, `duration_ms`, `size_bytes`, `raw` (BYTEA, float32), `filtered` (BYTEA, float32). Jadval ilova birinchi ulanganda o'zi yaratiladi.

---

## GitHub ga joylash va serverga o'rnatish

```bash
git init
git add .
git status                      # .env va .cache ro'yxatda YO'Q ekanini tekshiring
git commit -m "EMG Lab"
git branch -M main
git remote add origin https://github.com/<foydalanuvchi>/<repo>.git
git push -u origin main
```

> **GitHub Pages bu loyihani ishga tushira olmaydi** — unga Python serveri va PostgreSQL kerak. GitHub'da faqat kod turadi; ishga tushirish uchun Docker o'rnatilgan istalgan server (VPS, Render, Railway, Fly.io va h.k.) yetarli:
>
> ```bash
> git clone <repo-manzili> emg-lab && cd emg-lab
> cp .env.example .env            # POSTGRES_PASSWORD ni albatta o'zgartiring!
> docker compose up -d --build
> ```
>
> Ochiq internetga chiqarsangiz: parolni almashtiring; `docker-compose.yml` dagi `db` ning `ports:` qismini o'chiring (baza tashqariga ochiq bo'lmasin); ilovani Nginx/Caddy orqali HTTPS bilan oching. WebSocket (`/ws/live`) proksi orqali o'tishi uchun `Upgrade` sarlavhalari yoqilgan bo'lishi kerak.

---

## Muammolar va yechimlar

| Muammo | Yechim |
|---|---|
| `port is already allocated` (8000) | `.env` da `PORT=8080` qo'ying yoki 8000 ni band qilgan dasturni to'xtating |
| 5442-port band | `.env` da `DB_PORT=5443` (va `DATABASE_URL` dagi portni ham) |
| Sayt ochiladi, lekin chapda "PostgreSQL ga ulanib bo'lmadi" | `docker compose ps` — `db` healthy bo'lsin; `docker compose up -d db`. Ulanish o'zi tiklanadi |
| MLP kartasida uzoq "o'qitilmoqda…" | Birinchi marta ~15 s (sekin kompyuterda ko'proq). `docker compose logs app` da "MLP o'qitildi" qatorini kuting |
| `429 Too Many Requests` | API 1 soniyada 5 so'rovga cheklangan; `Retry-After` soniya kuting |
| Ovoz chiqmayapti | Brauzer birinchi bosishdan keyin ovozga ruxsat beradi; yuqori o'ngdagi 🔊 holatini tekshiring |
| Windows'da psycopg xatosi | `pip install -r requirements.txt` ni qayta bajaring (`psycopg[binary,pool]` kerak) |

---

## Rasmlar haqida

`static/img/biceps.png` — anatomik darslik tasviri. **Uning mualliflik huquqi sizga tegishli bo'lmasligi mumkin.** Loyihani ommaviy (public) repoga joylashdan oldin uni o'zingiz yaratgan yoki erkin litsenziyali (masalan, Wikimedia Commons) rasm bilan almashtiring. Faylni shunchaki **o'chirsangiz**, sayt avtomatik ichki chizmaga o'tadi. Boshqa mushaklar uchun ham `static/img/<kalit>.png` qo'ysangiz, sayt o'zi oladi (kalitlar: `biceps`, `triceps`, `deltoid`, `forearm`, `trapezius`, `quadriceps`, `hamstrings`, `gastrocnemius`). Rasmdagi mushak qorni markazdan chetda bo'lsa, `static/js/figure.js` dagi `BELLY` ga uning joyini (`cx, cy, rx, ry` — rasm o'lchamiga nisbatan) yozing.

Skrinshotlardagi biceps rasmi ham shu manbadan.

---

## Litsenziya

Dastur kodi [MIT](LICENSE) litsenziyasi ostida tarqatiladi. `static/img/biceps.png` va skrinshotlarda ko'ringan anatomik tasvir bu litsenziyaga **kirmaydi** — u o'z muallifiga tegishli.
