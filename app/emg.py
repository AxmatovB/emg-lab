"""Sirt EMG (elektromiogramma) signal generatori va filtrlash zanjiri.

Generator oddiy "tasodifiy shovqin" emas, balki fiziologik modelga asoslangan:

* Mushak = motor birliklar puli (MU). Har bir MU o'z o'lchamiga ega (Genneman
  o'lcham prinsipi): kichik birliklar erta yollanadi va amplitudasi kichik,
  katta birliklar kech yollanadi va amplitudasi katta.
* Har bir MU "harakat potensiali" (MUAP) hosil qiladi: uch fazali, Ermit-Rodrig
  funksiyalari yig'indisi ko'rinishida. Yollangan birlik o'zgaruvchan tezlikda
  (8-35 Hz, ISI ning o'zgaruvchanligi ~18 %) impuls beradi.
* Yig'indi signal ustiga haqiqiy o'lchovdagi xalaqitlar qo'shiladi:
  50 Hz tarmoq shovqini (+150 Hz garmonika), harakat artefakti (sekin siljish va
  kabel tortilishi), EKG aralashmasi (tana yuqorisidagi mushaklarda),
  kuchaytirgich shovqini.
* Mushak buyrug'i (drive): dam olish -> kuchayish -> ushlab turish (fiziologik
  tremor va sekin dreyf bilan) -> bo'shashish sikllari.

Filtr zanjiri (real vaqtda, holatni saqlagan holda):
    1) Yuqori chastota filtri 20 Hz (Butterworth, 4-tartib)  - sekin siljish/artefakt
    2) Notch 50 Hz va 150 Hz                                  - tarmoq shovqini
    3) Past chastota filtri 450 Hz (Butterworth, 4-tartib)    - yuqori chastotali shovqin
"""
from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass, field

import numpy as np
from scipy import signal as sps

from .config import FS

STAGES = ("raw", "highpass", "notch", "filtered")
STAGE_LABELS = {
    "raw": "Asl signal (datchik)",
    "highpass": "20 Hz yuqori chastota filtri dan keyin",
    "notch": "50/150 Hz notch dan keyin",
    "filtered": "450 Hz past chastota filtri dan keyin (tozalangan)",
}


# --------------------------------------------------------------------------
# Mushaklar katalogi
# --------------------------------------------------------------------------
@dataclass(frozen=True)
class Muscle:
    key: str
    name: str            # to'liq nomi
    short: str           # dumaloq ustidagi qisqa nom
    latin: str
    region: str
    description: str
    rms_max: float       # to'liq kuchlanishda RMS, mV
    units: int           # motor birliklar soni
    sigma_ms: tuple      # MUAP kengligi (Gauss sigma), ms
    fr_max: float        # eng yuqori impuls chastotasi, Hz
    ecg: float           # EKG aralashmasi amplitudasi (R tishi), mV
    powerline: float     # 50 Hz amplitudasi, mV
    motion: float        # harakat artefakti, mV (sd)
    cycle: tuple         # (dam, kuchayish, ushlash, bo'shashish) oraliqlari, s
    level: tuple         # harakat darajasi oralig'i (0..1)
    base: float = 0.0    # tonik (turg'un) faollik
    tremor: float = 0.03


MUSCLE_LIST: list[Muscle] = [
    Muscle("biceps", "Ikki boshli yelka mushagi", "Biceps", "Biceps brachii", "Yelkaning old tomoni",
           "Tirsakni bukadi. Gantel ko'tarishda eng kuchli ishlaydi.",
           0.90, 90, (1.6, 3.0), 32, 0.0, 0.060, 0.040,
           ((1.2, 2.2), (0.5, 0.9), (1.2, 2.4), (0.5, 0.9)), (0.45, 0.95)),
    Muscle("triceps", "Uch boshli yelka mushagi", "Triceps", "Triceps brachii", "Yelkaning orqa tomoni",
           "Tirsakni yozadi. Itarish harakatlarida ishlaydi.",
           0.80, 80, (1.5, 2.8), 33, 0.0, 0.055, 0.040,
           ((1.2, 2.2), (0.4, 0.8), (1.0, 2.2), (0.5, 0.9)), (0.40, 0.90)),
    Muscle("deltoid", "Deltasimon mushak", "Deltoid", "Deltoideus", "Yelka bo'g'imi",
           "Qo'lni yon tomonga ko'taradi (abduksiya).",
           0.70, 100, (1.7, 3.2), 30, 0.015, 0.065, 0.045,
           ((1.4, 2.4), (0.7, 1.2), (1.2, 2.4), (0.7, 1.2)), (0.40, 0.90)),
    Muscle("forearm", "Bilak bukuvchi mushaklari", "Bilak", "Flexor carpi radialis", "Bilakning ichki tomoni",
           "Kaftni bukadi va musht tugadi. Ushlash kuchi shu yerdan keladi.",
           0.50, 60, (1.3, 2.4), 36, 0.0, 0.070, 0.050,
           ((0.8, 1.6), (0.25, 0.5), (0.8, 1.8), (0.3, 0.6)), (0.35, 0.90), 0.0, 0.05),
    Muscle("trapezius", "Trapetsiya mushagi", "Trapetsiya", "Trapezius (yuqori qism)", "Bo'yin va yelka",
           "Yelkani yuqoriga ko'taradi (qisish). Doimiy tonik faollik va kuchli EKG aralashmasi bor.",
           0.45, 80, (1.8, 3.4), 28, 0.075, 0.075, 0.050,
           ((1.0, 2.0), (0.4, 0.8), (1.2, 2.6), (0.5, 0.9)), (0.35, 0.80), 0.07, 0.04),
    Muscle("quadriceps", "To'rt boshli son mushagi", "Quadriceps", "Quadriceps femoris", "Sonning old tomoni",
           "Tizzani yozadi (oyoqni ko'taradi). Tananing eng katta mushagi.",
           1.30, 140, (1.7, 3.5), 30, 0.0, 0.055, 0.050,
           ((1.6, 2.8), (0.7, 1.2), (1.5, 3.0), (0.7, 1.2)), (0.40, 0.95)),
    Muscle("hamstrings", "Son orqa mushaklari", "Hamstring", "Biceps femoris", "Sonning orqa tomoni",
           "Tizzani bukadi (tovonni dumbaga tortadi).",
           1.00, 110, (1.7, 3.4), 29, 0.0, 0.055, 0.050,
           ((1.5, 2.6), (0.6, 1.1), (1.2, 2.6), (0.6, 1.1)), (0.40, 0.92)),
    Muscle("gastrocnemius", "Boldir mushagi", "Boldir", "Gastrocnemius", "Boldir",
           "Tovonni ko'taradi (barmoq uchida turish). Yurishda va sakrashda ishlaydi.",
           1.00, 120, (1.8, 3.6), 30, 0.0, 0.060, 0.055,
           ((1.4, 2.4), (0.5, 0.9), (1.2, 2.4), (0.5, 0.9)), (0.40, 0.95), 0.03, 0.05),
]
MUSCLES: dict[str, Muscle] = {m.key: m for m in MUSCLE_LIST}


# --------------------------------------------------------------------------
# Yordamchi: ustma-ust qo'yish (overlap-add) buferi
# --------------------------------------------------------------------------
class _Overlap:
    def __init__(self, maxlen: int):
        self.tail = np.zeros(maxlen)
        self.buf = None

    def begin(self, n: int) -> None:
        self.buf = np.zeros(n + len(self.tail))
        self.buf[: len(self.tail)] = self.tail

    def add(self, start: int, kern: np.ndarray) -> None:
        self.buf[start: start + len(kern)] += kern

    def end(self, n: int) -> np.ndarray:
        out = self.buf[:n].copy()
        self.tail = self.buf[n: n + len(self.tail)].copy()
        return out


class _AR1:
    """Past chastotali (rang-barang) shovqin: 1-tartibli IIR, holati saqlanadi."""

    def __init__(self, fc: float, fs: int, sd: float, rng: np.random.Generator):
        self.a = math.exp(-2 * math.pi * fc / fs)
        self.gain = sd / math.sqrt((1 - self.a) / (1 + self.a))
        self.zi = np.zeros(1)
        self.rng = rng

    def next(self, n: int, sd_scale: float = 1.0) -> np.ndarray:
        w = self.rng.standard_normal(n) * self.gain * sd_scale
        y, self.zi = sps.lfilter([1 - self.a], [1, -self.a], w, zi=self.zi)
        return y


# --------------------------------------------------------------------------
# Motor birliklar puli
# --------------------------------------------------------------------------
class MotorUnitPool:
    def __init__(self, m: Muscle, rng: np.random.Generator, fs: int):
        self.m, self.rng, self.fs = m, rng, fs
        n = m.units
        x = np.arange(n) / (n - 1)
        rr = 35.0
        self.thr = (np.exp(math.log(rr) * x) - 1) / (rr - 1) * 0.82        # yollanish bo'sag'asi
        amp = np.exp(math.log(25.0) * x) * rng.lognormal(0, 0.18, n)        # o'lcham prinsipi
        sig = rng.uniform(*m.sigma_ms, n) / 1000.0
        self.fr_top = m.fr_max * (1 - 0.30 * x)
        self.kern: list[np.ndarray] = []
        for i in range(n):
            s = sig[i] * fs
            length = int(math.ceil(8 * s)) + 2
            tt = (np.arange(length) - length / 2) / s
            g = np.exp(-tt ** 2 / 2)
            a1 = rng.uniform(0.3, 1.0) * rng.choice([-1, 1])
            a2 = rng.uniform(0.4, 1.0)
            k = a1 * tt * g + a2 * (tt ** 2 - 1) * g                        # uch fazali MUAP
            self.kern.append(k / (np.abs(k).max() + 1e-12) * amp[i])
        self.maxlen = max(len(k) for k in self.kern)
        self.next_t = rng.uniform(0, 0.08, n)
        self.t = 0.0
        self.ov = _Overlap(self.maxlen)
        self.fr_min = 8.0

    def generate(self, e: np.ndarray) -> np.ndarray:
        n, fs = len(e), self.fs
        t0, t1 = self.t, self.t + len(e) / fs
        self.ov.begin(n)
        rnd = self.rng.standard_normal
        for u in range(len(self.kern)):
            nt, thr = self.next_t[u], self.thr[u]
            while nt < t1:
                idx = max(0, min(n - 1, int((nt - t0) * fs)))
                eu = e[idx]
                if eu > thr:
                    self.ov.add(idx, self.kern[u])
                    frac = min(1.0, (eu - thr) / (1.0 - thr + 1e-6))
                    fr = self.fr_min + (self.fr_top[u] - self.fr_min) * frac
                    nt += (1.0 / fr) * max(0.45, 1.0 + 0.18 * rnd())        # ISI o'zgaruvchanligi
                else:
                    nt += 0.02
            self.next_t[u] = nt
        self.t = t1
        return self.ov.end(n)


# --------------------------------------------------------------------------
# Mushak buyrug'i (excitation)
# --------------------------------------------------------------------------
class Drive:
    def __init__(self, m: Muscle, rng: np.random.Generator, fs: int):
        self.m, self.rng, self.fs = m, rng, fs
        self.queue: deque = deque()
        self.seg = None
        self.i = 0
        self.drift = _AR1(0.35, fs, 0.05, rng)
        self.k = 0
        self._plan(first=True)

    def _plan(self, first: bool = False) -> None:
        r, m, fs = self.rng, self.m, self.fs
        lvl = r.uniform(*m.level)
        rest = r.uniform(*m.cycle[0]) * (0.5 if first else 1.0)
        up, hold, down = (r.uniform(*m.cycle[j]) for j in (1, 2, 3))
        b = m.base
        self.queue.extend([
            ("rest", max(1, int(rest * fs)), b, b),
            ("ramp", max(1, int(up * fs)), b, lvl),
            ("hold", max(1, int(hold * fs)), lvl, lvl),
            ("ramp", max(1, int(down * fs)), lvl, b),
        ])

    def next(self, n: int) -> np.ndarray:
        out = np.empty(n)
        k = 0
        while k < n:
            if self.seg is None or self.i >= self.seg[1]:
                if not self.queue:
                    self._plan()
                self.seg = self.queue.popleft()
                self.i = 0
            kind, dur, a, b = self.seg
            take = min(n - k, dur - self.i)
            if kind == "ramp":
                u = (np.arange(self.i, self.i + take) + 0.5) / dur
                out[k:k + take] = a + (b - a) * (0.5 - 0.5 * np.cos(np.pi * u))
            else:
                out[k:k + take] = a
            self.i += take
            k += take
        t = (self.k + np.arange(n)) / self.fs
        self.k += n
        mod = 1.0 + self.drift.next(n) + self.m.tremor * np.sin(2 * np.pi * 10.0 * t)
        return np.clip(out * mod, 0.0, 1.0)


# --------------------------------------------------------------------------
# Filtr zanjiri
# --------------------------------------------------------------------------
class FilterChain:
    HP_FC, LP_FC = 20.0, 450.0
    NOTCH = ((50.0, 35.0), (150.0, 30.0))

    def __init__(self, fs: int = FS):
        self.fs = fs
        self.sos = {
            "highpass": sps.butter(4, self.HP_FC, "highpass", fs=fs, output="sos"),
            "notch": np.vstack([sps.tf2sos(*sps.iirnotch(f0, q, fs=fs)) for f0, q in self.NOTCH]),
            "filtered": sps.butter(4, self.LP_FC, "lowpass", fs=fs, output="sos"),
        }
        self.zi = {k: np.zeros((s.shape[0], 2)) for k, s in self.sos.items()}

    def process(self, x: np.ndarray) -> dict[str, np.ndarray]:
        out = {"raw": x}
        cur = x
        for k in ("highpass", "notch", "filtered"):
            cur, self.zi[k] = sps.sosfilt(self.sos[k], cur, zi=self.zi[k])
            out[k] = cur
        return out

    def response(self, step_hz: float = 4.0) -> dict:
        """Har bir bosqich va umumiy zanjirning amplituda javobi (dB)."""
        f = np.arange(0, self.fs / 2 + 1e-9, step_hz)
        res = {}
        total = np.ones_like(f, dtype=complex)
        for k, s in self.sos.items():
            _, h = sps.sosfreqz(s, worN=f, fs=self.fs)
            total = total * h
            res[k] = np.round(20 * np.log10(np.maximum(np.abs(h), 1e-6)), 2).tolist()
        res["total"] = np.round(20 * np.log10(np.maximum(np.abs(total), 1e-6)), 2).tolist()
        res["freq"] = f.tolist()
        return res

    def describe(self) -> list[dict]:
        return [
            {"stage": "highpass", "title": "Yuqori chastota filtri", "spec": "Butterworth 4-tartib, 20 Hz",
             "purpose": "Sekin siljish va harakat artefaktini olib tashlaydi"},
            {"stage": "notch", "title": "Notch filtr", "spec": "50 Hz (Q=35) va 150 Hz (Q=30)",
             "purpose": "Elektr tarmog'i shovqini va uning garmonikasini so'ndiradi"},
            {"stage": "filtered", "title": "Past chastota filtri", "spec": "Butterworth 4-tartib, 450 Hz",
             "purpose": "Mushak signali polosasidan yuqori shovqinni kesadi"},
        ]


# --------------------------------------------------------------------------
# Kalibrovka: to'liq kuchlanishda RMS = muscle.rms_max bo'lishi uchun
# --------------------------------------------------------------------------
_CAL: dict[str, float] = {}


def _scale_for(m: Muscle, fs: int) -> float:
    if m.key not in _CAL:
        rng = np.random.default_rng(12345)
        pool = MotorUnitPool(m, rng, fs)
        y = np.concatenate([pool.generate(np.ones(fs // 2)) for _ in range(6)])[fs // 2:]
        _CAL[m.key] = m.rms_max / float(np.sqrt(np.mean(y ** 2)))
    return _CAL[m.key]


# --------------------------------------------------------------------------
# Asosiy oqim
# --------------------------------------------------------------------------
@dataclass
class EMGStream:
    key: str
    fs: int = FS
    seed: int | None = None
    _k: int = field(default=0, init=False)

    def __post_init__(self):
        self.m = MUSCLES[self.key]
        self.rng = np.random.default_rng(self.seed)
        m, fs, rng = self.m, self.fs, self.rng
        self.pool = MotorUnitPool(m, rng, fs)
        self.scale = _scale_for(m, fs)
        self.drive = Drive(m, rng, fs)
        self.noise_sd = 0.006                                   # kuchaytirgich shovqini (6 uV)
        self.motion = _AR1(1.5, fs, m.motion, rng)
        self.wander = _AR1(0.25, fs, m.motion * 0.8, rng)
        self.pl_phase = rng.uniform(0, 2 * math.pi)
        self.pl_amp = m.powerline * rng.uniform(0.8, 1.2)
        # EKG shabloni (R tishi markazda)
        te = np.arange(-0.30 * fs, 0.45 * fs) / fs
        def gs(c, a, s): return a * np.exp(-0.5 * ((te - c) / s) ** 2)
        self.ecg_t = (gs(-0.16, 0.12, 0.022) + gs(-0.03, -0.12, 0.008) + gs(0.0, 1.0, 0.010)
                      + gs(0.03, -0.22, 0.010) + gs(0.25, 0.30, 0.045)) * m.ecg
        self.ecg_ov = _Overlap(len(self.ecg_t))
        self.next_beat = 0.35
        self.art_ov = _Overlap(int(0.5 * fs))
        self.t = 0.0
        self.chain = FilterChain(fs)
        self.win = np.zeros(int(0.12 * fs))
        # Filtrlar holatini barqarorlashtirish (bu qism yozilmaydi)
        for _ in range(8):
            self._raw(fs // 10, rest_only=True)
            self.chain.process(self._last_raw)
        self.drive = Drive(m, rng, fs)
        self.pool.next_t[:] = self.pool.t + rng.uniform(0, 0.08, len(self.pool.next_t))

    # -- xom signalni hosil qilish
    def _raw(self, n: int, rest_only: bool = False):
        m, fs, rng = self.m, self.fs, self.rng
        e = np.full(n, m.base) if rest_only else self.drive.next(n)
        mu = self.pool.generate(e) * self.scale
        t = self.t + np.arange(n) / fs
        pl = self.pl_amp * (1 + 0.15 * np.sin(2 * np.pi * 0.05 * t)) * (
            np.sin(2 * np.pi * 50 * t + self.pl_phase) + 0.12 * np.sin(2 * np.pi * 150 * t + 1.3 * self.pl_phase))
        e_mean = float(e.mean())
        mot = self.motion.next(n, 1 + 2.5 * e_mean) + self.wander.next(n)
        # kabel tortilishi: vaqti-vaqti bilan qisqa artefakt
        self.art_ov.begin(n)
        if rng.random() < 0.0035 * n / 100:
            L = int(0.45 * fs)
            tt = np.arange(L) / fs
            amp = rng.uniform(0.15, 0.5) * rng.choice([-1, 1])
            self.art_ov.add(int(rng.integers(0, n)), amp * np.exp(-tt / 0.07) * np.cos(2 * np.pi * 3.2 * tt))
        art = self.art_ov.end(n)
        # EKG aralashmasi
        ecg = np.zeros(n)
        if self.m.ecg > 0:
            self.ecg_ov.begin(n)
            t1 = self.t + n / fs
            while self.next_beat - 0.30 < t1:
                start = max(0, int((self.next_beat - 0.30 - self.t) * fs))
                self.ecg_ov.add(start, self.ecg_t)
                self.next_beat += 0.82 + 0.04 * rng.standard_normal()
            ecg = self.ecg_ov.end(n)
        white = rng.standard_normal(n) * self.noise_sd
        raw = mu + pl + mot + art + ecg + white
        self.t += n / fs
        self._last_raw, self._last_e = raw, e
        return raw, e

    def next(self, n: int) -> dict:
        raw, e = self._raw(n)
        out = self.chain.process(raw)
        f = out["filtered"]
        self.win = np.concatenate([self.win[n:], f]) if n < len(self.win) else f[-len(self.win):]
        act = float(np.sqrt(np.mean(self.win ** 2)) / self.m.rms_max)
        res = {k: v.astype(np.float32) for k, v in out.items()}
        res["act"] = act
        res["drive"] = float(e[-1])
        return res


def catalog() -> list[dict]:
    return [
        {"key": m.key, "name": m.name, "short": m.short, "latin": m.latin, "region": m.region,
         "description": m.description, "fs": FS, "typical_rms_max_mv": m.rms_max,
         "motor_units": m.units, "ecg_contamination": m.ecg > 0}
        for m in MUSCLE_LIST
    ]
