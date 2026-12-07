"""Ochiq REST API (FastAPI). Avtorizatsiya yo'q. Tezlik cheklovi: 1 soniyada 5 ta so'rov."""
from __future__ import annotations

import asyncio
import json
import time
from datetime import datetime
from typing import AsyncIterator

import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse

from . import db, mlp
from pydantic import BaseModel, Field
from .config import API_PREFIX, FS
from .emg import MUSCLES, STAGES, EMGStream, catalog
from .ratelimit import _check, acquire_stream, client_ip, rate_limit, release_stream
from .schemas import (DbStage, DbSummary, DurationOut, LiveSignalKey, RecordData, RecordMeta, SignalInfo,
                      SignalKey, Snapshot, Stage)

router = APIRouter(prefix=API_PREFIX, dependencies=[Depends(rate_limit)])
ws_router = APIRouter(prefix=API_PREFIX)   # WebSocket: tezlik cheklovi funksiya ichida tekshiriladi

NDJSON_EXAMPLE = {
    "signal": "biceps", "seq": 12, "t_ms": 600.0, "fs": 2000, "n": 100,
    "raw": [0.0123, -0.0456, "... 100 ta qiymat, mV"], "filtered": [0.0101, -0.0398, "..."], "activation": 0.62,
}
NDJSON_RESPONSE = {200: {"description": "Cheksiz NDJSON oqimi: har bir qatorda bitta paket (JSON).",
                         "content": {"application/x-ndjson": {"example": json.dumps(NDJSON_EXAMPLE)}}}}


async def _db(fn, *args, **kw):
    try:
        return await asyncio.to_thread(fn, *args, **kw)
    except db.DBUnavailable as e:
        raise HTTPException(503, str(e)) from e


def _stages(stage: Stage) -> tuple[str, ...]:
    return STAGES if stage == Stage.all else (stage.value,)


def _keys(signal: LiveSignalKey) -> list[str]:
    return list(MUSCLES) if signal.value == "all" else [signal.value]


# ------------------------------------------------------------------ jonli oqim
async def live_packets(keys: list[str], stages: tuple[str, ...], chunk_ms: int,
                       seconds: float) -> AsyncIterator[dict]:
    n = max(1, int(FS * chunk_ms / 1000))
    streams = {k: EMGStream(k) for k in keys}
    seq, t0 = 0, time.perf_counter()
    while not seconds or seq * chunk_ms / 1000 < seconds:
        for k, s in streams.items():
            c = s.next(n)
            d = {"signal": k, "seq": seq, "t_ms": round(seq * chunk_ms, 3), "fs": FS, "n": n}
            for st in stages:
                d[st] = np.round(c[st], 4).tolist()
            d["activation"] = round(c["act"], 4)
            yield d
        seq += 1
        await asyncio.sleep(max(0.0, t0 + seq * chunk_ms / 1000 - time.perf_counter()))


def _ndjson(request: Request, keys, stages, chunk_ms, seconds) -> StreamingResponse:
    ip = client_ip(request)
    acquire_stream(ip)

    async def gen():
        try:
            async for pkt in live_packets(keys, stages, chunk_ms, seconds):
                yield (json.dumps(pkt, separators=(",", ":")) + "\n").encode()
        finally:
            release_stream(ip)

    return StreamingResponse(gen(), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


SIGNAL_Q = Query(LiveSignalKey.all, description="Qaysi signal: bitta mushak kaliti yoki `all` (hammasi bir vaqtda).")
CHUNK_Q = Query(100, ge=20, le=1000, description="Paket davomiyligi, millisekund.")
SECONDS_Q = Query(0, ge=0, le=3600, description="Necha soniya oqim bersin. **0 = to'xtatmaguningizcha cheksiz.** "
                                                "(Swagger da sinab ko'rish uchun 3-5 qo'ying.)")


@router.get("/signals", response_model=list[SignalInfo], tags=["Signal turlari"],
            summary="Barcha signal (mushak) turlari")
async def list_signals():
    """Generator qo'llab-quvvatlaydigan 8 ta mushak va ularning parametrlari."""
    return catalog()


@router.get("/signals/{signal}", response_model=SignalInfo, tags=["Signal turlari"],
            summary="Bitta signal turi haqida ma'lumot")
async def get_signal(signal: SignalKey):
    return next(s for s in catalog() if s["key"] == signal.value)


@router.get("/live/stream", tags=["Jonli oqim (generator)"], summary="To'xtovsiz jonli oqim (istalgan signal / bosqich)",
            responses=NDJSON_RESPONSE)
async def live_stream(request: Request, signal: LiveSignalKey = SIGNAL_Q,
                      stage: Stage = Query(Stage.all, description=(
                          "Filtr zanjirining qaysi bosqichi: `raw` (asl), `highpass` (20 Hz dan keyin), "
                          "`notch` (50/150 Hz dan keyin), `filtered` (to'liq tozalangan), `all` (to'rttasi ham).")),
                      chunk_ms: int = CHUNK_Q, seconds: float = SECONDS_Q):
    """Real vaqtda (2 kHz) hosil qilinayotgan EMG signalini **NDJSON** oqimi sifatida beradi.

    Tanlash imkoniyatlari: bitta mushak yoki hammasi (`signal`), 4 ta bosqichdan istalgani yoki hammasi (`stage`).
    Terminalda: `curl -N "http://127.0.0.1:8000/api/v1/live/stream?signal=biceps&stage=filtered"`
    """
    return _ndjson(request, _keys(signal), _stages(stage), chunk_ms, seconds)


@router.get("/live/raw", tags=["Jonli oqim (generator)"], summary="Faqat asl (filtrlanmagan) signal oqimi",
            responses=NDJSON_RESPONSE)
async def live_raw(request: Request, signal: LiveSignalKey = SIGNAL_Q, chunk_ms: int = CHUNK_Q,
                   seconds: float = SECONDS_Q):
    """Datchikdan kelgan **to'g'ridan-to'g'ri, filtrlanmagan** signal (tarmoq shovqini, artefakt, EKG bilan)."""
    return _ndjson(request, _keys(signal), ("raw",), chunk_ms, seconds)


@router.get("/live/filtered", tags=["Jonli oqim (generator)"], summary="Faqat to'liq filtrlangan signal oqimi",
            responses=NDJSON_RESPONSE)
async def live_filtered(request: Request, signal: LiveSignalKey = SIGNAL_Q, chunk_ms: int = CHUNK_Q,
                        seconds: float = SECONDS_Q):
    """**To'g'ridan-to'g'ri filtrlangan** (20 Hz yuqori + 50/150 Hz notch + 450 Hz past) tozalangan signal."""
    return _ndjson(request, _keys(signal), ("filtered",), chunk_ms, seconds)


@router.get("/live/snapshot", response_model=Snapshot, response_model_exclude_none=True,
            tags=["Jonli oqim (generator)"], summary="Chekli oyna: N soniyalik signalni bir yo'la olish")
async def live_snapshot(signal: SignalKey, stage: Stage = Stage.all,
                        seconds: float = Query(2.0, gt=0, le=20, description="Signal davomiyligi, soniya")):
    """Oqim ochmasdan, tanlangan mushakdan `seconds` soniyalik signalni darhol qaytaradi (Swagger uchun qulay)."""
    def make():
        s = EMGStream(signal.value)
        n = int(seconds * FS)
        parts = [s.next(min(FS, n - i)) for i in range(0, n, FS)]
        out = {"signal": signal.value, "fs": FS, "n": n, "duration_ms": n * 1000 / FS}
        for st in _stages(stage):
            out[st] = np.round(np.concatenate([p[st] for p in parts]), 4).tolist()
        return out
    return await asyncio.to_thread(make)


@ws_router.websocket("/ws/live")
async def live_ws(ws: WebSocket, signal: str = "all", stage: str = "all", chunk_ms: int = 100, seconds: float = 0):
    """WebSocket varianti (Swagger'da ko'rinmaydi): `ws://127.0.0.1:8000/api/v1/ws/live?signal=biceps&stage=filtered`."""
    ip = ws.client.host if ws.client else "unknown"
    ok, wait, _ = _check(ip)
    if not ok:
        await ws.close(code=1013, reason="Tezlik cheklovi: 1 soniyada 5 ta so'rov")
        return
    keys = list(MUSCLES) if signal == "all" else [signal]
    if any(k not in MUSCLES for k in keys) or (stage != "all" and stage not in STAGES):
        await ws.close(code=1008, reason="Noto'g'ri signal yoki stage")
        return
    try:
        acquire_stream(ip)
    except HTTPException:
        await ws.close(code=1013, reason="Ko'p oqim")
        return
    await ws.accept()
    try:
        async for pkt in live_packets(keys, STAGES if stage == "all" else (stage,), max(20, min(chunk_ms, 1000)), seconds):
            await ws.send_json(pkt)
        await ws.close()
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        release_stream(ip)


# ------------------------------------------------------------------ MLP
ML = "MLP (neyron tarmoq)"


class ClassifyIn(BaseModel):
    samples: list[float] = Field(..., description="Signal, mV (kamida 2000 nuqta = 1 soniya, 2 kHz da)", min_length=2000, max_length=600000)
    fs: int = Field(2000, description="Diskretlash chastotasi. MLP 2000 Hz uchun o'qitilgan.")
    filtered: bool = Field(True, description="`true` — signal allaqachon filtrlangan; `false` — avval 20 Hz / notch / 450 Hz filtrlar qo'llanadi.")


def _need_model():
    if mlp.status() != "ready":
        raise HTTPException(503, f"MLP hali tayyor emas (holat: {mlp.status()}). Birinchi ishga tushishda o'qitish ~15 soniya oladi.")


@router.get("/mlp/info", tags=[ML], summary="MLP: tuzilishi, test aniqligi, har bir sinf aniqligi, xato matritsasi")
async def mlp_info():
    return mlp.info()


@router.post("/mlp/classify", tags=[ML], summary="Signalni yuborib, qaysi mushak ekanini aniqlash")
async def mlp_classify(body: ClassifyIn):
    """Signal 1 soniyalik oynalarga bo'linadi (0.5 s qadam). Har bir oyna uchun sinf ehtimollari va umumiy **ovoz berish** natijasi qaytadi."""
    _need_model()
    if body.fs != FS:
        raise HTTPException(400, f"MLP faqat {FS} Hz signal uchun o'qitilgan")
    return await asyncio.to_thread(mlp.classify_signal, np.asarray(body.samples), body.fs, body.filtered)


@router.get("/db/records/{rec_id}/classify", tags=[ML], summary="Bazadagi yozuvni MLP bilan tasniflash (haqiqiy tur bilan solishtirib)")
async def db_classify(rec_id: int, start_ms: float = Query(0, ge=0), end_ms: float | None = Query(None, gt=0)):
    _need_model()
    m = await _meta(rec_id)
    fs = m["fs"]
    e = None if end_ms is None else int(np.ceil(end_ms * fs / 1000))
    d = await _db(db.get_data, rec_id, "filtered", int(start_ms * fs / 1000), e)
    if len(d["filtered"]) < 2000:
        raise HTTPException(400, "Oraliq kamida 1 soniya (1000 ms) bo'lishi kerak")
    res = await asyncio.to_thread(mlp.classify_signal, np.asarray(d["filtered"]), fs, True)
    res.update(record_id=rec_id, true_signal=m["signal"], correct=(res.get("prediction") == m["signal"]))
    return res


# ------------------------------------------------------------------ baza
DB = "Baza (PostgreSQL)"


@router.get("/db/summary", response_model=DbSummary, tags=[DB], summary="Bazadagi umumiy hajm va signal turlari bo'yicha statistika")
async def db_summary():
    return await _db(db.summary)


@router.get("/db/records", response_model=list[RecordMeta], tags=[DB], summary="Yozuvlar ro'yxati (ma'lumotsiz, faqat metama'lumot)")
async def db_records(signal: SignalKey | None = Query(None, description="Faqat shu turdagi yozuvlar"),
                     date_from: datetime | None = Query(None, description="Shu sanadan boshlab (ISO 8601)"),
                     date_to: datetime | None = Query(None, description="Shu sanagacha (ISO 8601)"),
                     limit: int = Query(50, ge=1, le=500), offset: int = Query(0, ge=0)):
    return await _db(db.list_records, signal.value if signal else None, date_from, date_to, limit, offset)


async def _meta(rec_id: int) -> dict:
    m = await _db(db.get_meta, rec_id)
    if not m:
        raise HTTPException(404, f"{rec_id}-yozuv topilmadi")
    return m


@router.get("/db/records/{rec_id}", response_model=RecordMeta, tags=[DB], summary="Bitta yozuv metama'lumoti")
async def db_record(rec_id: int):
    return await _meta(rec_id)


@router.get("/db/records/{rec_id}/duration", response_model=DurationOut, tags=[DB],
            summary="Yozuvning davomiyligi (alohida so'rov)")
async def db_duration(rec_id: int):
    m = await _meta(rec_id)
    ms = m["duration_ms"]
    h, rem = divmod(ms // 1000, 3600)
    mi, s = divmod(rem, 60)
    return {"id": m["id"], "signal": m["signal"], "fs": m["fs"], "n_samples": m["n_samples"],
            "duration_ms": ms, "duration_s": round(ms / 1000, 3), "duration_hms": f"{h:02d}:{mi:02d}:{s:02d}.{ms % 1000:03d}"}


@router.get("/db/records/{rec_id}/data", response_model=RecordData, response_model_exclude_none=True, tags=[DB],
            summary="Yozuvni TO'LIQ olish (asl / filtrlangan / ikkalasi)")
async def db_data(rec_id: int, stage: DbStage = DbStage.both):
    await _meta(rec_id)
    return await _db(db.get_data, rec_id, stage.value)


@router.get("/db/records/{rec_id}/interval", response_model=RecordData, response_model_exclude_none=True, tags=[DB],
            summary="Yozuvdan kerakli VAQT ORALIG'INI olish")
async def db_interval(rec_id: int, start_ms: float = Query(0, ge=0, description="Boshlanish, ms (yozuv boshidan)"),
                      end_ms: float = Query(..., gt=0, description="Tugash, ms (hisobga kirmaydi)"),
                      stage: DbStage = DbStage.both):
    """Masalan, yozuvning 1-chi sekundidan 3-chi sekundigacha: `start_ms=1000&end_ms=3000`."""
    m = await _meta(rec_id)
    if end_ms <= start_ms:
        raise HTTPException(400, "end_ms start_ms dan katta bo'lishi kerak")
    if start_ms >= m["duration_ms"]:
        raise HTTPException(400, f"start_ms yozuv davomiyligidan ({m['duration_ms']} ms) oshib ketdi")
    fs = m["fs"]
    s, e = int(start_ms * fs / 1000), int(np.ceil(end_ms * fs / 1000))
    return await _db(db.get_data, rec_id, stage.value, s, e)


@router.get("/db/signals/{signal}/data", response_model=list[RecordData], response_model_exclude_none=True, tags=[DB],
            summary="Aynan bitta signal turining barcha yozuvlarini TO'LIQ olish")
async def db_signal_data(signal: SignalKey, stage: DbStage = DbStage.both,
                         limit: int = Query(10, ge=1, le=50, description="Eng so'nggi nechta yozuv")):
    """Tanlangan mushak turining (masalan `biceps`) bazadagi eng so'nggi yozuvlarini ma'lumotlari bilan qaytaradi."""
    metas = await _db(db.list_records, signal.value, None, None, limit, 0)
    return [await _db(db.get_data, m["id"], stage.value) for m in metas]
