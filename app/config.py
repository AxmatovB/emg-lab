"""Sozlamalar. Qiymatlar muhit o'zgaruvchilaridan yoki site/.env faylidan olinadi."""
from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"


def _load_dotenv() -> None:
    """Kichik .env o'qigich (qo'shimcha kutubxonasiz)."""
    f = BASE_DIR / ".env"
    if not f.exists():
        return
    for line in f.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://emg:emg@localhost:5442/emg")
HOST = os.getenv("HOST", "127.0.0.1")
PORT = int(os.getenv("PORT", "8000"))

API_PREFIX = "/api/v1"

# Signal parametrlari
FS = 2000            # diskretlash chastotasi, Hz (sirt EMG uchun odatiy 1-2 kHz)
UI_CHUNK_MS = 50     # sayt uchun paket davomiyligi

# Tezlik cheklovi (API)
RATE_LIMIT = 5           # 1 soniyada ruxsat etilgan so'rovlar
RATE_WINDOW = 1.0        # soniya
MAX_STREAMS_PER_IP = 5   # bir vaqtning o'zida ochiq jonli oqimlar
