"""Sayt (brauzer) uchun WebSocket: signalni oqim qilish, yozib borish va to'xtaganda bazaga saqlash."""
from __future__ import annotations

import asyncio
import json
import time
from datetime import datetime, timezone

import numpy as np
from fastapi import WebSocket, WebSocketDisconnect
from fastapi.encoders import jsonable_encoder

from . import db, mlp
from .config import FS, UI_CHUNK_MS
from .emg import MUSCLES, FilterChain, EMGStream, catalog


def _r(a: np.ndarray) -> list[float]:
    return np.round(a, 4).tolist()


class Session:
    def __init__(self, ws: WebSocket):
        self.ws = ws
        self.task: asyncio.Task | None = None
        self.stop_evt: asyncio.Event | None = None
        self.rec: dict | None = None
        self.speed = 1.0

    async def send(self, obj: dict) -> None:
        await self.ws.send_text(json.dumps(jsonable_encoder(obj), separators=(",", ":")))

    # ---------------------------------------------------------- oqim
    async def start(self, key: str) -> None:
        if key not in MUSCLES:
            await self.send({"type": "error", "message": f"Noma'lum signal: {key}"})
            return
        await self.stop()
        self.rec = {"key": key, "started": datetime.now(timezone.utc), "raw": [], "filt": []}
        self.stop_evt = asyncio.Event()
        self.task = asyncio.create_task(self._run(key, self.rec, self.stop_evt))

    async def _run(self, key: str, rec: dict, stop: asyncio.Event) -> None:
        stream = await asyncio.to_thread(EMGStream, key)
        dt = UI_CHUNK_MS / 1000
        rec["started"] = datetime.now(timezone.utc)
        tail = np.zeros(0)
        try:
            await self.send({"type": "started", "signal": key, "fs": FS, "started_at": rec["started"]})
            k, t0 = 0, time.perf_counter()
            while not stop.is_set():
                n = max(10, round(FS * dt * self.speed))      # tezlik: har 50 ms da nechta nuqta berilishi
                c = stream.next(n)
                rec["raw"].append(c["raw"])
                rec["filt"].append(c["filtered"])
                await self.send({"type": "chunk", "seq": k, "n": n, "raw": _r(c["raw"]), "hp": _r(c["highpass"]),
                                 "nt": _r(c["notch"]), "lp": _r(c["filtered"]), "act": round(c["act"], 4)})
                tail = np.concatenate([tail, c["filtered"]])[-mlp.WIN:]
                k += 1
                if k % 10 == 0 and mlp.status() == "ready":
                    r = mlp.predict(tail, True)
                    if r is not None:
                        await self.send({"type": "mlp", "truth": key, **r})
                try:
                    await asyncio.wait_for(stop.wait(), timeout=max(0.0, t0 + k * dt - time.perf_counter()))
                except asyncio.TimeoutError:
                    pass
        except (WebSocketDisconnect, RuntimeError):
            pass

    async def stop(self) -> None:
        """To'xtatadi va yig'ilgan hamma narsani (asl + filtrlangan) bazaga yozadi."""
        if not self.task:
            return
        self.stop_evt.set()
        try:
            await self.task
        except Exception:  # noqa: BLE001
            pass
        self.task, rec, self.rec = None, self.rec, None
        if not rec or not rec["raw"]:
            return
        raw = np.concatenate(rec["raw"])
        filt = np.concatenate(rec["filt"])
        stopped = datetime.now(timezone.utc)
        try:
            row = await asyncio.to_thread(db.insert_recording, rec["key"], MUSCLES[rec["key"]].name,
                                          rec["started"], stopped, FS, raw, filt)
            summary = await asyncio.to_thread(db.summary)
            await self.send({"type": "saved", "record": row, "summary": summary})
        except db.DBUnavailable as e:
            await self.send({"type": "error", "message": f"Bazaga yozib bo'lmadi: {e}"})
        except (WebSocketDisconnect, RuntimeError):
            pass


async def _mlp_when_ready(s: Session) -> None:
    """Model tayyor bo'lishi bilan tarmoq tuzilishi va vaznlarini brauzerga yuboradi."""
    try:
        for _ in range(300):
            if mlp.status() in ("ready", "error"):
                break
            await asyncio.sleep(1)
        if mlp.status() == "ready":
            await s.send({"type": "mlp_info", **mlp.info(), "weights": mlp.weights()})
    except (WebSocketDisconnect, RuntimeError, asyncio.CancelledError):
        pass


async def ui_socket(ws: WebSocket) -> None:
    await ws.accept()
    s = Session(ws)
    chain = FilterChain(FS)
    up = await asyncio.to_thread(db.is_up)
    await s.send({"type": "hello", "fs": FS, "chunk_ms": UI_CHUNK_MS, "signals": catalog(),
                  "filters": chain.describe(), "response": chain.response(4.0), "db_up": up, "mlp": mlp.status()})
    ready_task = asyncio.create_task(_mlp_when_ready(s))
    try:
        while True:
            msg = json.loads(await ws.receive_text())
            cmd = msg.get("cmd")
            if cmd == "speed":
                s.speed = min(2.0, max(0.05, float(msg.get("value", 1))))
            elif cmd == "start":
                s.speed = min(2.0, max(0.05, float(msg.get("speed", s.speed))))
                await s.start(msg.get("signal", ""))
            elif cmd == "stop":
                await s.stop()
            elif cmd == "records":
                try:
                    items = await asyncio.to_thread(db.list_records, None, None, None, 500, 0)
                    summ = await asyncio.to_thread(db.summary)
                    await s.send({"type": "records", "items": items, "summary": summ, "db_up": True})
                except db.DBUnavailable as e:
                    await s.send({"type": "records", "items": [], "summary": None, "db_up": False, "message": str(e)})
            elif cmd == "record":
                try:
                    data = await asyncio.to_thread(db.get_data, int(msg["id"]), "both")
                    await s.send({"type": "record", "data": data})
                except db.DBUnavailable as e:
                    await s.send({"type": "error", "message": str(e)})
    except (WebSocketDisconnect, json.JSONDecodeError):
        pass
    finally:
        ready_task.cancel()
        await s.stop()
