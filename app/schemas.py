"""API javob sxemalari (Swagger hujjatida ko'rinadi)."""
from __future__ import annotations

from datetime import datetime
from enum import Enum

from pydantic import BaseModel, Field

from .emg import MUSCLES


SignalKey = Enum("SignalKey", {k: k for k in MUSCLES}, type=str)          # type: ignore[misc]
LiveSignalKey = Enum("LiveSignalKey", {**{"all": "all"}, **{k: k for k in MUSCLES}}, type=str)  # type: ignore[misc]


class Stage(str, Enum):
    raw = "raw"
    highpass = "highpass"
    notch = "notch"
    filtered = "filtered"
    all = "all"


class DbStage(str, Enum):
    raw = "raw"
    filtered = "filtered"
    both = "both"


class SignalInfo(BaseModel):
    key: str = Field(examples=["biceps"])
    name: str = Field(examples=["Ikki boshli yelka mushagi"])
    short: str
    latin: str
    region: str
    description: str
    fs: int = Field(description="Diskretlash chastotasi, Hz")
    typical_rms_max_mv: float = Field(description="To'liq kuchlanishdagi taxminiy RMS, mV")
    motor_units: int
    ecg_contamination: bool = Field(description="Signalga EKG aralashadimi")


class RecordMeta(BaseModel):
    id: int
    signal: str
    signal_name: str
    started_at: datetime
    stopped_at: datetime
    fs: int
    n_samples: int = Field(description="Bitta kanaldagi nuqtalar soni")
    duration_ms: int = Field(description="Signal davomiyligi, millisekund")
    size_bytes: int = Field(description="Bazadagi hajmi (asl + filtrlangan), bayt")


class RecordData(RecordMeta):
    start_sample: int
    end_sample: int
    start_ms: float = Field(description="Qaytarilgan bo'lakning boshlanishi, ms")
    end_ms: float = Field(description="Qaytarilgan bo'lakning oxiri, ms")
    raw: list[float] | None = Field(None, description="Asl signal, mV")
    filtered: list[float] | None = Field(None, description="Filtrlangan signal, mV")


class DurationOut(BaseModel):
    id: int
    signal: str
    fs: int
    n_samples: int
    duration_ms: int
    duration_s: float
    duration_hms: str


class SignalSummary(BaseModel):
    signal: str
    signal_name: str
    records: int
    total_samples: int
    total_duration_ms: int
    total_bytes: int


class DbSummary(BaseModel):
    records: int
    total_bytes: int
    total_duration_ms: int
    signals: list[SignalSummary]


class Snapshot(BaseModel):
    signal: str
    fs: int
    n: int
    duration_ms: float
    raw: list[float] | None = None
    highpass: list[float] | None = None
    notch: list[float] | None = None
    filtered: list[float] | None = None
