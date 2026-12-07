"""EMG Lab — bitta sahifali sayt + ochiq FastAPI.

Ishga tushirish (site/ papkasida):
    docker compose up -d                 # PostgreSQL (bir marta)
    pip install -r requirements.txt
    python -m app                        # yoki: uvicorn app.main:app
Sayt: http://127.0.0.1:8000     API hujjati: http://127.0.0.1:8000/api/v1/docs
"""
from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import db, mlp
from .api import router, ws_router
from .config import API_PREFIX, RATE_LIMIT, STATIC_DIR
from .live import ui_socket

log = logging.getLogger("emglab")

DESCRIPTION = f"""
> ### ⚠️ Bu API o'quv maqsadida yaratilgan — **avtorizatsiya talab qilinmaydi**
> Hech qanday token, parol yoki API-kalit kerak emas: istalgan so'rovni to'g'ridan-to'g'ri yuborishingiz mumkin
> (shu sahifadagi **Try it out** tugmasi ham, `curl` ham ishlaydi). Ma'lumotlar real emas — **sun'iy hosil qilingan**
> sirt EMG (mushak elektr faolligi) signali va u tibbiy tashxis uchun yaroqsiz.

**Tezlik cheklovi:** bitta IP manzildan **1 soniyada ko'pi bilan {RATE_LIMIT} ta so'rov** (oshsa — `429 Too Many Requests`,
`Retry-After` sarlavhasi bilan) va bir vaqtda ko'pi bilan {RATE_LIMIT} ta ochiq jonli oqim.

## Nimalarni olish mumkin
| Maqsad | So'rov |
|---|---|
| Istalgan signalni **to'xtovsiz** oqim qilish | `GET /api/v1/live/stream` |
| Faqat **tanlangan** mushak (`signal=biceps`) | `GET /api/v1/live/stream?signal=biceps` |
| **To'g'ridan-to'g'ri asl** (filtrlanmagan) signal | `GET /api/v1/live/raw` |
| **To'g'ridan-to'g'ri filtrlangan** signal | `GET /api/v1/live/filtered` |
| Filtrlash zanjirining **4 bosqichidan birini ajratib olish** | `GET /api/v1/live/stream?stage=highpass` (`raw`, `highpass`, `notch`, `filtered`) |
| Bazadagi yozuvni **to'liq** olish | `GET /api/v1/db/records/{{id}}/data` |
| Yozuvning **davomiyligini alohida** olish | `GET /api/v1/db/records/{{id}}/duration` |
| Yozuvdan **vaqt oralig'ini** olish | `GET /api/v1/db/records/{{id}}/interval?start_ms=1000&end_ms=3000` |
| Aynan bitta signal turining hamma yozuvi | `GET /api/v1/db/signals/{{signal}}/data` |
| **MLP**: signalni yuborib mushak turini aniqlash | `POST /api/v1/mlp/classify` |
| **MLP**: bazadagi yozuvni tasniflash | `GET /api/v1/db/records/{{id}}/classify` |
| **MLP**: aniqlik, belgilar, xato matritsasi | `GET /api/v1/mlp/info` |

Jonli oqim **NDJSON** formatida (har qatorda bitta JSON paket). WebSocket varianti: `ws://HOST/api/v1/ws/live?signal=biceps&stage=filtered`.
Signal birligi — **mV**, diskretlash chastotasi — **2000 Hz**.
"""

TAGS = [
    {"name": "Signal turlari", "description": "Generator qo'llab-quvvatlaydigan mushaklar."},
    {"name": "Jonli oqim (generator)", "description": "Real vaqtda hosil qilinayotgan signal: asl, 3 oraliq bosqich va tozalangan."},
    {"name": "MLP (neyron tarmoq)", "description": "Signalning o'zidan qaysi mushak ekanini aniqlaydigan MLP (16-8 yashirin qatlam)."},
    {"name": "Baza (PostgreSQL)", "description": "Saytda to'xtatilgach bazaga yozilgan sessiyalar (asl + filtrlangan)."},
]


@asynccontextmanager
async def lifespan(_: FastAPI):
    mlp.start_training()          # MLP fonda o'qitiladi (birinchi marta ~15 s, keyin keshdan)
    try:
        await asyncio.to_thread(db.get_pool)
        log.warning("PostgreSQL ulandi.")
    except db.DBUnavailable as e:
        log.warning("%s  (sayt ishlaydi, lekin yozuvlar saqlanmaydi; baza ishga tushgach avtomatik ulanadi)", e)
    yield
    db.close()


app = FastAPI(
    title="EMG Lab API",
    version="1.0.0",
    summary="Sirt EMG generatori, filtrlash zanjiri va PostgreSQL arxivi",
    description=DESCRIPTION,
    openapi_tags=TAGS,
    docs_url=f"{API_PREFIX}/docs",
    redoc_url=f"{API_PREFIX}/redoc",
    openapi_url=f"{API_PREFIX}/openapi.json",
    swagger_ui_parameters={"docExpansion": "list", "defaultModelsExpandDepth": -1,
                           "displayRequestDuration": True, "tryItOutEnabled": True},
    lifespan=lifespan,
)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"],
                   expose_headers=["Retry-After", "X-RateLimit-Limit", "X-RateLimit-Remaining"])
app.include_router(router)
app.include_router(ws_router)


@app.websocket("/ws/live")
async def _ui_ws(ws: WebSocket):
    await ui_socket(ws)


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/", include_in_schema=False)
async def index():
    return FileResponse(STATIC_DIR / "index.html", headers={"Cache-Control": "no-cache"})
