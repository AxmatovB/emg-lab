// WebAudio bilan sintez qilingan ovozlar (tashqi fayllarsiz).
let ctx = null;
let muted = localStorage.getItem('emg-muted') === '1';
let noiseBuf = null;

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function unlock() { ac(); }
export const isMuted = () => muted;
export function setMuted(v) { muted = v; localStorage.setItem('emg-muted', v ? '1' : '0'); }

function tone(c, t, f0, f1, dur, vol, type = 'sine') {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + dur + 0.02);
}

function click(c, t, vol = 0.18, f = 3200, dur = 0.018) {
  const s = c.createBufferSource(); s.buffer = noiseBuf;
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 1.2;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(bp).connect(g).connect(c.destination);
  s.start(t, Math.random() * 0.1); s.stop(t + dur + 0.01);
}

/** Dumaloq bir pog'ona burilganda: mexanik "klik" + balandligi tanlangan mushakka qarab o'zgaradi. */
export function tick(index = 0, dir = 1) {
  if (muted) return; const c = ac(); if (!c) return; const t = c.currentTime;
  click(c, t, 0.22, 2600 + index * 150);
  tone(c, t, 300 + index * 55, 210 + index * 40, 0.075, 0.07, 'triangle');
  if (dir) tone(c, t + 0.012, 900 + index * 70, 700 + index * 55, 0.04, 0.025, 'sine');
}
/** Signal boshlanganda: yuqoriga ko'tariluvchi ikki ohang. */
export function start() {
  if (muted) return; const c = ac(); if (!c) return; const t = c.currentTime;
  tone(c, t, 420, 640, 0.14, 0.11, 'sine');
  tone(c, t + 0.1, 640, 960, 0.2, 0.1, 'sine');
  tone(c, t + 0.1, 1280, 1920, 0.2, 0.025, 'sine');
  click(c, t, 0.12, 1800, 0.03);
}
/** To'xtaganda: pastga tushuvchi. */
export function stop() {
  if (muted) return; const c = ac(); if (!c) return; const t = c.currentTime;
  tone(c, t, 760, 430, 0.16, 0.1, 'sine');
  tone(c, t + 0.12, 430, 250, 0.22, 0.09, 'sine');
}
/** Bazaga yozilganda: yumshoq qo'ng'iroq. */
export function saved() {
  if (muted) return; const c = ac(); if (!c) return; const t = c.currentTime;
  tone(c, t, 880, 880, 0.35, 0.07, 'sine');
  tone(c, t + 0.09, 1318, 1318, 0.45, 0.06, 'sine');
  tone(c, t + 0.09, 2636, 2636, 0.3, 0.012, 'sine');
}
/** Jadval panelining ochilishi. */
export function whoosh(open = true) {
  if (muted) return; const c = ac(); if (!c) return; const t = c.currentTime;
  const s = c.createBufferSource(); s.buffer = noiseBuf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8;
  f.frequency.setValueAtTime(open ? 500 : 2200, t); f.frequency.exponentialRampToValueAtTime(open ? 2200 : 400, t + 0.2);
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  s.connect(f).connect(g).connect(c.destination); s.start(t); s.stop(t + 0.25);
}
export function error() {
  if (muted) return; const c = ac(); if (!c) return; const t = c.currentTime;
  tone(c, t, 180, 150, 0.22, 0.1, 'sawtooth');
}
