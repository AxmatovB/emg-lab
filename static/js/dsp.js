// Brauzer tomonidagi signal tahlili: FFT, spektr, EMG belgilari (RMS, MAV, MNF, MDF).
const plans = {};
function plan(N) {
  if (plans[N]) return plans[N];
  const bits = Math.log2(N) | 0, rev = new Uint32Array(N);
  for (let i = 0; i < N; i++) { let r = 0, x = i; for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
  const cos = new Float64Array(N / 2), sin = new Float64Array(N / 2);
  for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / N); sin[i] = -Math.sin(2 * Math.PI * i / N); }
  return (plans[N] = { rev, cos, sin });
}

export function fft(re, im) {
  const N = re.length, { rev, cos, sin } = plan(N);
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let i = 0; i < N; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half;
        const tr = re[b] * cos[k] - im[b] * sin[k], ti = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
}

/** Amplituda spektri (mV) — Hann oynasi, o'rtacha qiymat olib tashlangan. */
export function ampSpectrum(x, N = 2048) {
  const L = Math.min(x.length, N);
  const re = new Float64Array(N), im = new Float64Array(N);
  let mean = 0; for (let i = 0; i < L; i++) mean += x[x.length - L + i]; mean /= L;
  let ws = 0;
  for (let i = 0; i < L; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (L - 1)); re[i] = (x[x.length - L + i] - mean) * w; ws += w; }
  fft(re, im);
  const out = new Float32Array(N / 2 + 1);
  for (let k = 0; k <= N / 2; k++) out[k] = 2 * Math.hypot(re[k], im[k]) / ws;
  return out;
}

export const toDb = a => 20 * Math.log10(a + 1e-9);

export function rms(x) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, x.length)); }
export function mav(x) { let s = 0; for (let i = 0; i < x.length; i++) s += Math.abs(x[i]); return s / Math.max(1, x.length); }

/** MNF va MDF (20–450 Hz) — mushak charchoqini baholashda ishlatiladigan chastota belgilari. */
export function freqFeatures(amp, fs, N, lo = 20, hi = 450) {
  const df = fs / N; let sp = 0, sf = 0;
  const k0 = Math.ceil(lo / df), k1 = Math.floor(hi / df);
  for (let k = k0; k <= k1; k++) { const p = amp[k] * amp[k]; sp += p; sf += p * k * df; }
  if (sp <= 0) return { mnf: 0, mdf: 0 };
  let c = 0, mdf = lo;
  for (let k = k0; k <= k1; k++) { c += amp[k] * amp[k]; if (c >= sp / 2) { mdf = k * df; break; } }
  return { mnf: sf / sp, mdf };
}

/** Ma'lum chastotadagi (±1.5 Hz) eng baland amplituda. */
export function peakNear(amp, fs, N, f, w = 1.5) {
  const df = fs / N; let m = 0;
  for (let k = Math.floor((f - w) / df); k <= Math.ceil((f + w) / df); k++) if (amp[k] > m) m = amp[k];
  return m;
}
