# 🫀 EMG Lab

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-MLP-F7931E?logo=scikitlearn&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

<a href="https://buymeacoffee.com/axmatov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="48"></a>

**A surface electromyography (EMG) signal generator with real-time filtering, a PostgreSQL archive, an MLP neural network and a public FastAPI**, all in a single-page web app.

The app generates realistic synthetic EMG signals for 8 muscles (biceps, triceps, deltoid, forearm flexors, trapezius, quadriceps, hamstrings, calf), shows them passing through a 3-stage filter chain, stores everything in a database and uses an **MLP** to recognise the muscle from the signal alone.

![Overview](docs/img/01-overview.jpg)

> ⚠️ **Disclaimer.** The signals are **synthetic** (based on a physiological model) and must not be used for medical diagnosis. This is an educational project.

> 🌐 **Language note.** The web interface and the Swagger descriptions are in Uzbek.

---

## Table of contents
- [Features](#features)
- [Quick start](#quick-start)
  - [Option A: Docker (recommended)](#option-a-docker-recommended)
  - [Option B: Run the app locally](#option-b-run-the-app-locally)
- [Using the app](#using-the-app)
- [How the signal is generated](#how-the-signal-is-generated)
- [Filter chain](#filter-chain)
- [MLP neural network](#mlp-neural-network)
- [API](#api)
- [Configuration (.env)](#configuration-env)
- [Project structure](#project-structure)
- [Deploying to a server](#deploying-to-a-server)
- [Troubleshooting](#troubleshooting)
- [About the images](#about-the-images)
- [Support](#support)
- [License](#license)

---

## Features

| Feature | Description |
|---|---|
| 🎛 **Rotary selector** | 8 muscles; pick with arrows, scroll, ←/→ keys or by clicking a name, with a sound on every step |
| 📈 **Real-time oscilloscope** | Raw signal → filter stages → clean signal at 2000 Hz |
| 🧪 **Filtering view** | Shows what each filter removes, plus the spectrum and the filter frequency response |
| 🧠 **MLP** | Live muscle classification; network activations are drawn with the real weights |
| 🗄 **PostgreSQL** | On stop, the raw and filtered signals are saved with date, type and size |
| 📋 **Data drawer** | Click a recording to open two tables (virtual scrolling handles hundreds of thousands of samples) |
| 🐢 **Playback speed** | 0.1× / 0.25× / 0.5× / 1×, to slow the signal down for visual inspection |
| 📚 **Public API** | FastAPI + Swagger, no authentication, limited to 5 requests per second |

---

## Quick start

You need **Docker** (option A), or **Python 3.10+** and Docker (option B).

### Option A: Docker (recommended)

Both the app and the database run in containers, so nothing else has to be installed.

```bash
git clone <repository-url> emg-lab
cd emg-lab
docker compose up -d --build
```

Open **http://localhost:8000** (API docs: http://localhost:8000/api/v1/docs).

> On the first start the MLP is trained in the background (about 15 seconds). The model is then cached in the `emglab-cache` volume and loads immediately on later starts.

Useful commands:

```bash
docker compose ps                  # status (app and db should be "healthy")
docker compose logs -f app         # application logs
docker compose stop                # stop
docker compose start               # start again
docker compose down                # remove containers (data is KEPT)
docker compose down -v             # remove containers, database and MLP cache
docker compose up -d --build       # rebuild after code changes
```

To change passwords or ports, run `cp .env.example .env` and edit `POSTGRES_PASSWORD`, `PORT` and `DB_PORT`.

### Option B: Run the app locally

The database runs in Docker and the app runs on your own Python (convenient for development):

```bash
docker compose up -d db                  # PostgreSQL  -> localhost:5442
python -m venv .venv
.venv\Scripts\activate                   # Linux/macOS:  source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env                     # Windows: copy .env.example .env
python -m app                            # http://127.0.0.1:8000
```

The app still opens if the database is down (recordings are just not saved), and reconnects **automatically** once the database is back.

---

## Using the app

### 1. Choose a muscle

![Rotary selector](docs/img/02-dial.png)

- Use the **arrows** (`‹` `›`) or the **mouse wheel** to rotate the ring; the yellow marker at the top shows the selected muscle. Each step makes a mechanical click (mute it with the 🔊 button in the top right).
- **←** / **→** keys and clicking a name on the ring also work.
- **Click the muscle picture** in the centre to start the signal and **click again** to stop it. A pulsing red ring shows that it is recording.
- The signal runs **until you stop it or choose another muscle**. Choosing another muscle stops and saves the current recording; the new one starts when you click the centre.

### 2. What you see on screen

| Panel | Meaning |
|---|---|
| **Muscle card** | Anatomical picture that bulges and reddens as the muscle contracts, with the current state below |
| **1 · Raw signal** | The unfiltered sensor signal, with peak-to-peak amplitude and 50 Hz noise level |
| **2 · Filtering** | Sensor → 20 Hz → Notch → 450 Hz → PostgreSQL, with the real RMS at every node |
| **3 · Clean signal** | Filtered signal with a purple RMS envelope; RMS, MAV, peak, MNF, MDF |
| **MLP card** | Live prediction and class probabilities |
| **Speed** | The 0.1×–1× buttons at the top (they only slow the display; the stored data is unchanged) |
| **📖 icon** | Top right, opens the API documentation |

### 3. Database and data drawer

![Data drawer](docs/img/05-table-drawer.jpg)

- Recordings are listed under the selector, **grouped by signal type**, with their count and total size.
- Clicking a recording opens a **panel on the right**: the **raw** signal table on top and the **filtered** one below (index, time in ms, value in mV). Scroll sideways to browse.
- The panel closes with **Esc**, the ✕ button, an outside click or loss of focus. The live stream **keeps running**.
- A recording is saved automatically when stopped, even if the page is closed.

---

## How the signal is generated

The generator is not plain random noise. It follows a **physiological model** (`app/emg.py`):

- A muscle is a **pool of motor units** (60–140). Small units are recruited early and have low amplitude; large ones come later and are stronger (Henneman's size principle).
- Each unit fires a **triphasic motor unit action potential** (MUAP) at 8–36 Hz, with about 18 % interval variability.
- Muscle drive cycles through *rest → ramp up → hold (physiological tremor, slow drift) → relax*.
- Realistic interference is added: **50 Hz powerline noise** (plus 150 Hz), **motion artifacts** and cable pulls, **ECG contamination** in upper-body muscles, and amplifier noise.

The mean frequency (MNF) is roughly 80–125 Hz, which is typical for surface EMG.

---

## Filter chain

![Filtering](docs/img/03-filtering.png)

| Stage | Filter | Removes |
|---|---|---|
| ① | 4th-order Butterworth **high-pass, 20 Hz** | baseline drift, motion artifacts |
| ② | **Notch** at 50 Hz (Q=35) and 150 Hz (Q=30) | powerline noise and its harmonic |
| ③ | 4th-order Butterworth **low-pass, 450 Hz** | noise above the muscle band |

The filters run in real time and **keep their state** between chunks (SOS form). In each row the coloured line is the stage output and the **red line is the removed part** (input − output). In the spectrum, yellow is raw, green is clean and the dashed line is the chain's frequency response.

---

## MLP neural network

![MLP](docs/img/04-mlp.png)

Predicts **which muscle** produced the signal.

- **Input (13 features):** log RMS, zero crossings, waveform length / RMS, kurtosis, MNF, MDF and 7 frequency band ratios (1 s window, 0.5 s hop).
- **Architecture:** `StandardScaler → MLPClassifier(16, 8)` → 8 classes (softmax).
- **Training:** 8 muscles × 10 generated sessions, active windows only (RMS ≥ 0.12 mV). Takes about 15 s on the first start, then it is cached in `.cache/mlp.pkl`.
- **Diagram:** lines are the real weights (yellow positive, blue negative); node brightness is the current activation; a correct class is green, a wrong one red.

**Result on the test set (628 windows): about 69 % overall accuracy**

| Muscle | biceps | triceps | deltoid | forearm | trapezius | quadriceps | hamstrings | calf |
|---|---|---|---|---|---|---|---|---|
| Accuracy | 57 % | 79 % | 59 % | 96 % | 96 % | 62 % | **24 %** | 82 % |

Hamstrings are mostly confused with quadriceps and deltoid because their synthetic signals are similar. The model is trained on **synthetic** data only and would need retraining for real sensor signals. Resting windows (RMS < 0.12 mV) are not classified.

---

## API

![API documentation](docs/img/06-api-docs.jpg)

Swagger: **`/api/v1/docs`** · ReDoc: `/api/v1/redoc` · OpenAPI: `/api/v1/openapi.json`

> **No authentication**: the API is open for learning purposes. **Rate limit:** **5 requests per second** per IP (otherwise `429` with `Retry-After`) and up to 5 concurrent live streams.

| Purpose | Request |
|---|---|
| Signal types | `GET /api/v1/signals` |
| **Endless** live stream (NDJSON), all or one signal | `GET /api/v1/live/stream?signal=biceps` |
| Pick one of the 4 stages | `GET /api/v1/live/stream?stage=raw\|highpass\|notch\|filtered` |
| **Raw** or **filtered** directly | `GET /api/v1/live/raw` · `GET /api/v1/live/filtered` |
| Finite window of N seconds | `GET /api/v1/live/snapshot?signal=deltoid&seconds=2` |
| Database statistics / list | `GET /api/v1/db/summary` · `GET /api/v1/db/records` |
| Recording: **full data** / **duration** / **time interval** | `/db/records/{id}/data` · `/duration` · `/interval?start_ms=1000&end_ms=3000` |
| All recordings of one signal type | `GET /api/v1/db/signals/{signal}/data` |
| **MLP**: classify a signal you send | `POST /api/v1/mlp/classify` |
| **MLP**: classify a stored recording | `GET /api/v1/db/records/{id}/classify` |
| **MLP**: accuracy, features, confusion matrix | `GET /api/v1/mlp/info` |

Live stream packet (one JSON object per line, values in **mV**, 2000 Hz):

```json
{"signal":"biceps","seq":12,"t_ms":600.0,"fs":2000,"n":200,"raw":[…],"filtered":[…],"activation":0.62}
```

### Examples

```bash
# Filtered biceps stream (runs until Ctrl+C)
curl -N "http://localhost:8000/api/v1/live/filtered?signal=biceps"

# 5-second stream, all muscles, all four stages
curl -N "http://localhost:8000/api/v1/live/stream?stage=all&seconds=5"

# Seconds 1–3 of recording 12 (filtered only)
curl "http://localhost:8000/api/v1/db/records/12/interval?start_ms=1000&end_ms=3000&stage=filtered"

# Recording duration
curl "http://localhost:8000/api/v1/db/records/12/duration"

# Classify a stored recording with the MLP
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

## Configuration (.env)

`cp .env.example .env` (Windows: `copy .env.example .env`). The `.env` file is **never committed** (it is listed in `.gitignore`).

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | `postgresql://emg:emg@localhost:5442/emg` | PostgreSQL connection string (for `python -m app`) |
| `HOST` / `PORT` | `127.0.0.1` / `8000` | Application address |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `emg` | Database used by Docker Compose |
| `DB_PORT` | `5442` | Database port on the host |

---

## Project structure

```
.
├── app/
│   ├── main.py        FastAPI application, Swagger description, static files
│   ├── api.py         Public REST API (/api/v1/…)
│   ├── live.py        WebSocket for the web page (streaming, recording, MLP)
│   ├── emg.py         EMG generator and filter chain
│   ├── mlp.py         MLP: training, prediction, classification
│   ├── db.py          PostgreSQL layer
│   ├── ratelimit.py   5 requests per second limit
│   ├── schemas.py     Response schemas
│   └── config.py      Settings
├── static/            Web page (HTML + CSS + JS, no external libraries)
│   ├── index.html
│   ├── css/app.css
│   ├── js/            app, dial, figure, charts, dsp, table, audio
│   └── img/           muscle pictures
├── docs/img/          screenshots for this README
├── Dockerfile
├── docker-compose.yml app + PostgreSQL
├── requirements.txt
├── .env.example
├── LICENSE
└── .gitignore
```

**Database schema** (`recordings`): `id`, `signal_key`, `signal_name`, `started_at`, `stopped_at`, `fs`, `n_samples`, `duration_ms`, `size_bytes`, `raw` (BYTEA, float32), `filtered` (BYTEA, float32). The table is created automatically on the first connection.

---

## Deploying to a server

**GitHub Pages cannot run this project** because it needs a Python server and PostgreSQL. Use any host that supports Docker (for example a VPS):

```bash
git clone <repository-url> emg-lab && cd emg-lab
cp .env.example .env            # be sure to change POSTGRES_PASSWORD!
docker compose up -d --build
```

Before exposing it to the internet:

- change the database password;
- remove the `ports:` section of the `db` service in `docker-compose.yml`, so the database is not reachable from outside;
- put the app behind Nginx or Caddy with HTTPS. The proxy must forward the `Upgrade` headers so that the WebSocket (`/ws/live`) works.

---

## Troubleshooting

| Problem | Solution |
|---|---|
| `port is already allocated` (8000) | Set `PORT=8080` in `.env`, or stop the program using port 8000 |
| Port 5442 is busy | Set `DB_PORT=5443` in `.env` (and the port in `DATABASE_URL`) |
| The page opens but reports that PostgreSQL is unreachable | Check that `db` is healthy with `docker compose ps`, or run `docker compose up -d db`. The app reconnects by itself |
| The MLP card stays in training state | The first start takes about 15 s (longer on slow machines). Check `docker compose logs app` |
| `429 Too Many Requests` | The API allows 5 requests per second; wait for the time given in `Retry-After` |
| No sound | Browsers allow audio only after the first click; check the 🔊 button in the top right |
| psycopg error on Windows | Run `pip install -r requirements.txt` again (`psycopg[binary,pool]` is required) |

---

## About the images

`static/img/biceps.png` is a third-party anatomical textbook illustration, and it also appears in the screenshots. Replace it with your own or a freely licensed picture (for example from Wikimedia Commons) before reusing it. If you simply **delete** the file, the app falls back to a built-in drawing.

You can add pictures for other muscles as `static/img/<key>.png` and they are picked up automatically. Keys: `biceps`, `triceps`, `deltoid`, `forearm`, `trapezius`, `quadriceps`, `hamstrings`, `gastrocnemius`. If the muscle belly is not in the middle of the picture, set its position (`cx, cy, rx, ry`, relative to the image size) in `BELLY` inside `static/js/figure.js`.

---

## Support

If this project helped you, you can support the author:

<a href="https://buymeacoffee.com/axmatov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="48"></a>

---

## License

The source code is released under the [MIT License](LICENSE). The anatomical illustration in `static/img/biceps.png` and in the screenshots is **not covered** by this license and belongs to its original owner.
