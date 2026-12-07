"""MLP neyron tarmog'i: filtrlangan EMG signalidan qaysi mushak ekanini aniqlaydi.

* O'qitish ma'lumoti: generatordan har bir mushak uchun bir necha sessiya (turli urug'lar), 1 soniyalik
  oynalar (hop = 0.5 s). Faqat faol oynalar (RMS >= ACTIVE_RMS) olinadi: tinch holatda mushakni aniqlab bo'lmaydi.
* Belgilar (13 ta): log10(RMS), nol kesishlar, to'lqin uzunligi/RMS, kurtozis, MNF, MDF va 7 ta chastota polosasi ulushi.
* Model: StandardScaler + MLPClassifier(16, 8)  (4-amaliy ishdagi kabi).
* Model `site/.cache/mlp.pkl` ga saqlanadi, keyingi ishga tushirishda qayta o'qitilmaydi.
"""
from __future__ import annotations

import logging
import pickle
import threading
import time

import numpy as np
from scipy import signal as sps
from scipy import stats
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

from .config import BASE_DIR, FS
from .emg import MUSCLES, EMGStream, FilterChain

log = logging.getLogger("emglab.mlp")
WIN = 2000                      # 1 s
HOP = 1000
ACTIVE_RMS = 0.12               # mV: shundan past bo'lsa — "faol emas"
BANDS = [20, 50, 80, 120, 170, 230, 300, 450]
FEATS = ["log10 RMS", "nol kesishlar", "WL/RMS", "kurtozis", "MNF", "MDF"] + [f"{a}-{b} Hz" for a, b in zip(BANDS[:-1], BANDS[1:])]
CLASSES = list(MUSCLES)
CACHE = BASE_DIR / ".cache" / "mlp.pkl"
VERSION = 2

_state = {"status": "idle", "model": None, "error": None}
_lock = threading.Lock()


def features(x: np.ndarray, fs: int = FS) -> np.ndarray:
    x = np.asarray(x, dtype=float)
    x = x - x.mean()
    rms = float(np.sqrt(np.mean(x ** 2))) + 1e-9
    zc = float(np.mean(np.abs(np.diff(np.sign(x))) > 0))
    wl = float(np.mean(np.abs(np.diff(x)))) / rms
    ku = float(stats.kurtosis(x))
    f, p = sps.welch(x, fs, nperseg=512)
    m = (f >= 20) & (f <= 450)
    tot = p[m].sum() + 1e-18
    mnf = float((f[m] * p[m]).sum() / tot)
    mdf = float(f[m][np.searchsorted(np.cumsum(p[m]), tot / 2)])
    bands = [p[(f >= a) & (f < b)].sum() / tot for a, b in zip(BANDS[:-1], BANDS[1:])]
    return np.array([np.log10(rms), zc, wl, ku, mnf, mdf, *bands])


def rms_of(x) -> float:
    x = np.asarray(x, dtype=float)
    return float(np.sqrt(np.mean((x - x.mean()) ** 2)))


def _train() -> dict:
    t0 = time.time()
    X, y = [], []
    for ci, key in enumerate(CLASSES):
        for sess in range(10):
            st = EMGStream(key, seed=1000 + ci * 100 + sess)
            sig = np.concatenate([st.next(2000)["filtered"] for _ in range(30)])
            for s in range(0, len(sig) - WIN + 1, HOP):
                w = sig[s:s + WIN]
                if rms_of(w) >= ACTIVE_RMS:
                    X.append(features(w)); y.append(ci)
    X, y = np.array(X), np.array(y)
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, random_state=1, stratify=y)
    sc = StandardScaler().fit(Xtr)
    clf = MLPClassifier((16, 8), max_iter=1500, random_state=1).fit(sc.transform(Xtr), ytr)
    pred = clf.predict(sc.transform(Xte))
    acc = float((pred == yte).mean())
    per = {k: float(((pred == i) & (yte == i)).sum() / max(1, (yte == i).sum())) for i, k in enumerate(CLASSES)}
    cm = np.zeros((len(CLASSES), len(CLASSES)), int)
    for a, b in zip(yte, pred): cm[a, b] += 1
    log.warning("MLP o'qitildi: aniqlik %.3f (%d ta o'qitish, %d ta test) %.1f s", acc, len(ytr), len(yte), time.time() - t0)
    return {"version": VERSION, "scaler": sc, "clf": clf, "acc": acc, "per_class": per, "confusion": cm.tolist(),
            "n_train": int(len(ytr)), "n_test": int(len(yte))}


def _load_or_train() -> None:
    try:
        model = None
        if CACHE.exists():
            try:
                m = pickle.loads(CACHE.read_bytes())   # xavfsiz: fayl shu dastur tomonidan o'zi yaratgan (site/.cache)
                if m.get("version") == VERSION:
                    model = m
            except Exception:  # noqa: BLE001
                model = None
        if model is None:
            model = _train()
            CACHE.parent.mkdir(exist_ok=True)
            CACHE.write_bytes(pickle.dumps(model))
        with _lock:
            _state.update(model=model, status="ready")
    except Exception as e:  # noqa: BLE001
        log.exception("MLP o'qitishda xato")
        with _lock:
            _state.update(status="error", error=str(e))


def start_training() -> None:
    with _lock:
        if _state["status"] != "idle":
            return
        _state["status"] = "training"
    threading.Thread(target=_load_or_train, daemon=True, name="mlp-train").start()


def status() -> str:
    return _state["status"]


def info() -> dict:
    m = _state["model"]
    d = {"status": _state["status"], "error": _state["error"], "classes": CLASSES, "features": FEATS,
         "layers": [len(FEATS), 16, 8, len(CLASSES)], "window_s": WIN / FS, "active_rms_mv": ACTIVE_RMS}
    if m:
        d.update(accuracy=m["acc"], per_class_accuracy=m["per_class"], confusion_matrix=m["confusion"],
                 n_train=m["n_train"], n_test=m["n_test"])
    return d


def weights() -> dict | None:
    m = _state["model"]
    if not m:
        return None
    clf = m["clf"]
    return {"W": [np.round(w, 3).tolist() for w in clf.coefs_], "b": [np.round(b, 3).tolist() for b in clf.intercepts_]}


def predict(window: np.ndarray, with_layers: bool = False) -> dict | None:
    """window: filtrlangan signal (mV), kamida WIN ta nuqta (oxirgi WIN tasi olinadi)."""
    m = _state["model"]
    if m is None or len(window) < WIN:
        return None
    w = np.asarray(window[-WIN:], dtype=float)
    r = rms_of(w)
    out = {"rms": round(r, 4), "active": r >= ACTIVE_RMS}
    if not out["active"]:
        return out
    a0 = m["scaler"].transform(features(w)[None, :])
    clf = m["clf"]
    h1 = np.maximum(0, a0 @ clf.coefs_[0] + clf.intercepts_[0])
    h2 = np.maximum(0, h1 @ clf.coefs_[1] + clf.intercepts_[1])
    z = h2 @ clf.coefs_[2] + clf.intercepts_[2]
    z = z - z.max(); p = np.exp(z); p /= p.sum()
    k = int(p[0].argmax())
    out.update(pred=CLASSES[k], confidence=round(float(p[0][k]), 4), proba=np.round(p[0], 4).tolist())
    if with_layers:
        sq = lambda v, s: np.round(np.clip(v / s, 0, 1), 3).tolist()
        out["a0"] = np.round(np.clip((a0[0] + 3) / 6, 0, 1), 3).tolist()
        out["h1"] = sq(h1[0], max(1.0, float(h1.max())))
        out["h2"] = sq(h2[0], max(1.0, float(h2.max())))
    return out


def classify_signal(x: np.ndarray, fs: int = FS, filtered: bool = True) -> dict:
    """Uzun signalni 1 s lik oynalarga bo'lib tasniflaydi va ovoz berish (voting) natijasini qaytaradi."""
    x = np.asarray(x, dtype=float)
    if not filtered:
        x = FilterChain(fs).process(x)["filtered"].astype(float)
    wins = []
    for s in range(0, len(x) - WIN + 1, HOP):
        r = predict(x[s:s + WIN])
        if r is None:
            return {"error": "model tayyor emas"}
        r["t_ms"] = round(s * 1000 / fs, 1)
        wins.append(r)
    act = [w for w in wins if w["active"]]
    votes = {k: 0 for k in CLASSES}
    for w in act:
        votes[w["pred"]] += 1
    top = max(votes, key=votes.get) if act else None
    return {"windows": wins, "active_windows": len(act), "votes": votes, "prediction": top,
            "confidence": round(votes[top] / len(act), 3) if top else None}
