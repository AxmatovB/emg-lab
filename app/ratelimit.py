"""Tezlik cheklovi: bitta IP dan 1 soniyada ko'pi bilan 5 ta so'rov (sirpanuvchi oyna)
va bir vaqtda ko'pi bilan 5 ta ochiq jonli oqim."""
from __future__ import annotations

import math
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, Response

from .config import MAX_STREAMS_PER_IP, RATE_LIMIT, RATE_WINDOW

_hits: dict[str, deque] = defaultdict(deque)
_streams: dict[str, int] = defaultdict(int)
_lock = threading.Lock()


def client_ip(request) -> str:
    return request.client.host if request.client else "unknown"


def _check(ip: str) -> tuple[bool, float, int]:
    now = time.monotonic()
    with _lock:
        q = _hits[ip]
        while q and now - q[0] >= RATE_WINDOW:
            q.popleft()
        if len(q) >= RATE_LIMIT:
            return False, RATE_WINDOW - (now - q[0]), 0
        q.append(now)
        if len(_hits) > 5000:                               # xotirani tozalash
            for k in [k for k, v in _hits.items() if not v or now - v[-1] > 60]:
                _hits.pop(k, None)
        return True, 0.0, RATE_LIMIT - len(q)


def _reject(wait: float, msg: str) -> HTTPException:
    return HTTPException(
        status_code=429,
        detail=msg,
        headers={"Retry-After": str(max(1, math.ceil(wait))), "X-RateLimit-Limit": str(RATE_LIMIT)},
    )


async def rate_limit(request: Request, response: Response) -> None:
    """FastAPI dependency: barcha /api/v1 so'rovlariga qo'llanadi."""
    ok, wait, remaining = _check(client_ip(request))
    if not ok:
        raise _reject(wait, f"Juda ko'p so'rov: 1 soniyada ko'pi bilan {RATE_LIMIT} ta so'rov. "
                            f"{wait:.2f} soniyadan keyin qayta urinib ko'ring.")
    response.headers["X-RateLimit-Limit"] = str(RATE_LIMIT)
    response.headers["X-RateLimit-Remaining"] = str(remaining)


def acquire_stream(ip: str) -> None:
    with _lock:
        if _streams[ip] >= MAX_STREAMS_PER_IP:
            raise _reject(1.0, f"Bir vaqtning o'zida ko'pi bilan {MAX_STREAMS_PER_IP} ta jonli oqim ochish mumkin.")
        _streams[ip] += 1


def release_stream(ip: str) -> None:
    with _lock:
        _streams[ip] = max(0, _streams[ip] - 1)
