"""PostgreSQL qatlami (sinxron psycopg 3 + ulanishlar puli; chaqiruvlar asyncio.to_thread orqali).

Jadval `recordings`: har bir yozuv = bitta to'xtatilgan sessiya. Asl (raw) va filtrlangan
(filtered) signal float32 (little-endian) ko'rinishida BYTEA ustunlarda saqlanadi.
"""
from __future__ import annotations

import threading
from datetime import datetime
from typing import Any

import numpy as np
import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import DATABASE_URL

SCHEMA = """
CREATE TABLE IF NOT EXISTS recordings (
    id          BIGSERIAL PRIMARY KEY,
    signal_key  TEXT        NOT NULL,
    signal_name TEXT        NOT NULL,
    started_at  TIMESTAMPTZ NOT NULL,
    stopped_at  TIMESTAMPTZ NOT NULL,
    fs          INTEGER     NOT NULL,
    n_samples   INTEGER     NOT NULL,
    duration_ms INTEGER     NOT NULL,
    size_bytes  INTEGER     NOT NULL,
    raw         BYTEA       NOT NULL,
    filtered    BYTEA       NOT NULL
);
CREATE INDEX IF NOT EXISTS recordings_signal_idx ON recordings (signal_key, started_at DESC);
CREATE INDEX IF NOT EXISTS recordings_started_idx ON recordings (started_at DESC);
"""

META_COLS = "id, signal_key AS signal, signal_name, started_at, stopped_at, fs, n_samples, duration_ms, size_bytes"


class DBUnavailable(RuntimeError):
    pass


_pool: ConnectionPool | None = None
_lock = threading.Lock()


def get_pool() -> ConnectionPool:
    global _pool
    with _lock:
        if _pool is None:
            try:
                p = ConnectionPool(DATABASE_URL, min_size=1, max_size=8, open=False, timeout=6,
                                   kwargs={"row_factory": dict_row, "connect_timeout": 4})
                p.open()
                p.wait(timeout=6)
                with p.connection() as c:
                    c.execute(SCHEMA)
                _pool = p
            except Exception as e:  # noqa: BLE001
                try:
                    p.close()  # type: ignore[possibly-undefined]
                except Exception:  # noqa: BLE001
                    pass
                raise DBUnavailable(f"PostgreSQL ga ulanib bo'lmadi: {e}") from e
        return _pool


def close() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


def is_up() -> bool:
    try:
        with get_pool().connection() as c:
            c.execute("SELECT 1")
        return True
    except Exception:  # noqa: BLE001
        return False


def _run(fn):
    try:
        return fn(get_pool())
    except DBUnavailable:
        raise
    except psycopg.OperationalError as e:
        close()
        raise DBUnavailable(f"PostgreSQL ulanishi uzildi: {e}") from e


# ---------------------------------------------------------------- yozish
def insert_recording(key: str, name: str, started: datetime, stopped: datetime, fs: int,
                     raw: np.ndarray, filtered: np.ndarray) -> dict:
    rb = np.asarray(raw, dtype="<f4").tobytes()
    fb = np.asarray(filtered, dtype="<f4").tobytes()
    n = len(raw)
    dur = int(round(n * 1000 / fs))

    def go(p):
        with p.connection() as c:
            return c.execute(
                f"""INSERT INTO recordings (signal_key, signal_name, started_at, stopped_at, fs,
                        n_samples, duration_ms, size_bytes, raw, filtered)
                    VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                    RETURNING {META_COLS}""",
                (key, name, started, stopped, fs, n, dur, len(rb) + len(fb), rb, fb),
            ).fetchone()

    return _run(go)


# ---------------------------------------------------------------- o'qish
def summary() -> dict:
    def go(p):
        with p.connection() as c:
            rows = c.execute(
                """SELECT signal_key AS signal, max(signal_name) AS signal_name,
                          count(*)::int AS records, coalesce(sum(n_samples),0)::bigint AS total_samples,
                          coalesce(sum(duration_ms),0)::bigint AS total_duration_ms,
                          coalesce(sum(size_bytes),0)::bigint AS total_bytes
                   FROM recordings GROUP BY signal_key ORDER BY signal_key""").fetchall()
        return rows

    rows = _run(go)
    return {
        "records": sum(r["records"] for r in rows),
        "total_bytes": sum(r["total_bytes"] for r in rows),
        "total_duration_ms": sum(r["total_duration_ms"] for r in rows),
        "signals": rows,
    }


def list_records(signal: str | None = None, date_from: datetime | None = None,
                 date_to: datetime | None = None, limit: int = 100, offset: int = 0) -> list[dict]:
    where, args = [], []
    if signal:
        where.append("signal_key = %s"); args.append(signal)
    if date_from:
        where.append("started_at >= %s"); args.append(date_from)
    if date_to:
        where.append("started_at <= %s"); args.append(date_to)
    sql = f"SELECT {META_COLS} FROM recordings"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY started_at DESC, id DESC LIMIT %s OFFSET %s"
    args += [limit, offset]

    def go(p):
        with p.connection() as c:
            return c.execute(sql, args).fetchall()

    return _run(go)


def get_meta(rec_id: int) -> dict | None:
    def go(p):
        with p.connection() as c:
            return c.execute(f"SELECT {META_COLS} FROM recordings WHERE id=%s", (rec_id,)).fetchone()

    return _run(go)


def get_data(rec_id: int, stage: str = "both", start: int = 0, end: int | None = None) -> dict | None:
    """Yozuv ma'lumotlari. start/end — nuqta indekslari (end hisobga kirmaydi)."""
    meta = get_meta(rec_id)
    if meta is None:
        return None
    n = meta["n_samples"]
    s = max(0, min(start, n))
    e = n if end is None else max(s, min(end, n))
    cols = {"raw": ["raw"], "filtered": ["filtered"], "both": ["raw", "filtered"]}[stage]
    sel = ", ".join(f"substring({c} from %s for %s) AS {c}" for c in cols)
    args: list[Any] = []
    for _ in cols:
        args += [s * 4 + 1, (e - s) * 4]
    args.append(rec_id)

    def go(p):
        with p.connection() as c:
            return c.execute(f"SELECT {sel} FROM recordings WHERE id=%s", args).fetchone()

    row = _run(go)
    out = dict(meta)
    out["start_sample"], out["end_sample"] = s, e
    out["start_ms"] = s * 1000.0 / meta["fs"]
    out["end_ms"] = e * 1000.0 / meta["fs"]
    for c in cols:
        out[c] = np.frombuffer(bytes(row[c]), dtype="<f4").round(4).tolist()
    return out
