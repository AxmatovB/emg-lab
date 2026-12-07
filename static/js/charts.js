// Canvas grafiklar: aylanma bufer, oscilloskop, filtrlash bosqichlari va spektr.
export const COL = { raw: '#ffb454', hp: '#5cc8ff', nt: '#b79cff', lp: '#3ee6a8', rm: '#ff5d6c', env: '#c792ff', grid: '#142030', grid2: '#1b2a3c', txt: '#5d7186' };

export class Ring {
  constructor(n) { this.n = n; this.d = new Float32Array(n); this.i = 0; this.total = 0; }
  push(a) { const n = this.n; for (let k = 0; k < a.length; k++) { this.d[this.i] = a[k]; if (++this.i === n) this.i = 0; } this.total += a.length; }
  reset() { this.d.fill(0); this.i = 0; this.total = 0; }
  /** oxirgi m ta nuqta (xronologik tartibda) */
  tail(m, out) {
    if (!out || out.length !== m) out = new Float32Array(m);
    let p = (this.i - m + this.n * 2) % this.n;
    for (let k = 0; k < m; k++) { out[k] = this.d[p]; if (++p === this.n) p = 0; }
    return out;
  }
}

export function fit(cv) {
  const r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

const fmt = v => (Math.abs(v) >= 1 ? v.toFixed(2) : Math.abs(v) >= 0.1 ? v.toFixed(2) : v.toFixed(3));


/** Ring dan har bir piksel ustuni uchun min/max ni oladi. */
function minmax(ring, M, w, mn, mx, other, sign) {
  const n = ring.n, d = ring.d, base = ring.i - M + n * 2, od = other ? other.d : null;
  const per = M / w;
  for (let x = 0; x < w; x++) {
    const s0 = Math.floor(x * per), s1 = Math.max(s0 + 1, Math.floor((x + 1) * per));
    let lo = Infinity, hi = -Infinity;
    for (let s = s0; s < s1; s++) {
      const p = (base + s) % n;
      const v = od ? (d[p] - od[p]) * sign : d[p];
      if (v < lo) lo = v; if (v > hi) hi = v;
    }
    mn[x] = lo; mx[x] = hi;
  }
}

function strokeBars(ctx, x0, w, mn, mx, ymap, color, lw = 1, alpha = 1) {
  ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.lineWidth = lw; ctx.beginPath();
  let prevMid = null;
  for (let x = 0; x < w; x++) {
    let y1 = ymap(mx[x]), y2 = ymap(mn[x]);
    if (y2 - y1 < 1) { const m = (y1 + y2) / 2; y1 = m - 0.5; y2 = m + 0.5; }
    ctx.moveTo(x0 + x + 0.5, y1); ctx.lineTo(x0 + x + 0.5, y2);
  }
  ctx.stroke(); ctx.globalAlpha = 1;
}

export class Scope {
  /** opts: { cv, ring, M, color, minAmax, env:{ring,M,color}, showTime } */
  constructor(o) {
    Object.assign(this, { minAmax: 0.05, showTime: true }, o);
    this.amax = this.minAmax; this.mn = new Float32Array(2400); this.mx = new Float32Array(2400);
  }
  draw(active) {
    const { ctx, w, h } = fit(this.cv);
    ctx.clearRect(0, 0, w, h);
    const padL = 44, padB = this.showTime ? 16 : 4, padT = 6, x0 = padL, W = w - padL - 6, H = h - padB - padT;
    if (W < 10 || H < 10) return;
    const ymap = v => padT + H / 2 - (v / this.amax) * (H / 2);
    // setka
    ctx.font = '10px ui-monospace,Consolas,monospace'; ctx.textBaseline = 'middle';
    const step = this.gridStep(this.amax);
    ctx.lineWidth = 1;
    for (let v = -Math.floor(this.amax / step) * step; v <= this.amax + 1e-9; v += step) {
      const y = Math.round(ymap(v)) + 0.5;
      ctx.strokeStyle = Math.abs(v) < 1e-9 ? COL.grid2 : COL.grid; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + W, y); ctx.stroke();
      ctx.fillStyle = COL.txt; ctx.textAlign = 'right'; ctx.fillText(fmt(v), x0 - 6, y);
    }
    const M = this.M, total = this.ring.total, tick = 1000;       // 0.5 s
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    for (let s = Math.floor(total / tick) * tick; s > total - M; s -= tick) {
      if (s < 0) break;
      const x = Math.round(x0 + W - ((total - s) / M) * W) + 0.5;
      ctx.strokeStyle = (s % 2000 === 0) ? COL.grid2 : COL.grid; ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + H); ctx.stroke();
      if (this.showTime && s % 2000 === 0) { ctx.fillStyle = COL.txt; ctx.fillText((s / 2000) + ' s', x, h - 3); }
    }
    // konvert (RMS)
    if (this.env && this.env.ring.total > 0) {
      const er = this.env.ring, EM = this.env.M, n = er.n, per = EM / W;
      ctx.beginPath();
      const up = [];
      for (let x = 0; x < W; x++) { const p = (er.i - EM + n * 2 + Math.floor(x * per)) % n; up.push(er.d[p]); }
      ctx.moveTo(x0, ymap(0));
      for (let x = 0; x < W; x++) ctx.lineTo(x0 + x, ymap(up[x]));
      for (let x = W - 1; x >= 0; x--) ctx.lineTo(x0 + x, ymap(-up[x]));
      ctx.closePath(); ctx.fillStyle = 'rgba(199,146,255,.13)'; ctx.fill();
      ctx.strokeStyle = 'rgba(199,146,255,.75)'; ctx.lineWidth = 1.2; ctx.beginPath();
      for (let x = 0; x < W; x++) x ? ctx.lineTo(x0 + x, ymap(up[x])) : ctx.moveTo(x0, ymap(up[0]));
      ctx.stroke();
    }
    // signal
    const wi = Math.min(W | 0, 2400);
    minmax(this.ring, M, wi, this.mn, this.mx);
    let m = 0;
    for (let x = 0; x < wi; x++) { const a = Math.max(Math.abs(this.mn[x]), Math.abs(this.mx[x])); if (a > m) m = a; }
    if (M / wi < 1.2) {
      ctx.strokeStyle = this.color; ctx.lineWidth = 1.3; ctx.beginPath();
      for (let x = 0; x < wi; x++) { const y = ymap(this.mx[x]); x ? ctx.lineTo(x0 + x, y) : ctx.moveTo(x0, y); }
      ctx.stroke();
    } else strokeBars(ctx, x0, wi, this.mn, this.mx, ymap, this.color, 1, 0.95);
    const target = Math.max(m * 1.18, this.minAmax);
    this.amax = target > this.amax ? target : this.amax + (target - this.amax) * 0.04;
    // o'ng chekkadagi yangi nuqta
    if (active) { ctx.fillStyle = this.color; ctx.shadowColor = this.color; ctx.shadowBlur = 10; ctx.beginPath(); ctx.arc(x0 + W - 2, ymap(this.ring.d[(this.ring.i - 1 + this.ring.n) % this.ring.n]), 2.6, 0, 7); ctx.fill(); ctx.shadowBlur = 0; }
    this.lastM = m;
  }
  gridStep(a) { const raw = a / 2, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p; }
}

/** Filtrlash bosqichlari: har bir bosqichning chiqishi (rangli) va olib tashlangan qismi (qizil). */
export class StagePanel {
  constructor(cv, rings) { this.cv = cv; this.r = rings; this.mn = new Float32Array(1200); this.mx = new Float32Array(1200); this.mn2 = new Float32Array(1200); this.mx2 = new Float32Array(1200); this.amax = [0.1, 0.1, 0.1]; }
  draw(st, active) {
    const { ctx, w, h } = fit(this.cv); ctx.clearRect(0, 0, w, h);
    const rows = [
      { key: 'hp', inr: this.r.raw, out: this.r.hp, col: COL.hp, t: '① Yuqori chastota filtri', s: 'Butterworth 4-tartib · 20 Hz', note: 'olib tashlandi: sekin siljish, artefakt' },
      { key: 'nt', inr: this.r.hp, out: this.r.nt, col: COL.nt, t: '② Notch filtr', s: '50 Hz va 150 Hz', note: st.line ? `50 Hz: ${st.line.before.toFixed(1)} → ${st.line.after.toFixed(1)} dB (${(st.line.after - st.line.before).toFixed(1)})` : 'tarmoq shovqini' },
      { key: 'lp', inr: this.r.nt, out: this.r.lp, col: COL.lp, t: '③ Past chastota filtri', s: 'Butterworth 4-tartib · 450 Hz', note: 'olib tashlandi: yuqori chastotali shovqin' },
    ];
    const labW = Math.min(196, w * 0.42), rh = h / 3, M = 2000;
    ctx.textBaseline = 'alphabetic';
    rows.forEach((r, i) => {
      const y0 = i * rh, pad = 6, ty = y0 + pad, th = rh - pad * 2, x0 = labW, W = Math.floor(w - labW - 6);
      if (i) { ctx.strokeStyle = '#111b27'; ctx.beginPath(); ctx.moveTo(0, y0 + 0.5); ctx.lineTo(w, y0 + 0.5); ctx.stroke(); }
      // yorliq
      ctx.fillStyle = r.col; ctx.fillRect(8, ty + 2, 3, rh - pad * 2 - 4);
      ctx.font = '600 11.5px "Segoe UI",system-ui,sans-serif'; ctx.fillText(r.t, 18, ty + 13);
      ctx.font = '10.5px ui-monospace,Consolas,monospace';
      const s = st[r.key], compact = rh < 76;
      if (!compact) { ctx.fillStyle = '#6a7e93'; ctx.fillText(r.s, 18, ty + 27); }
      if (s) {
        ctx.fillStyle = '#b6c6d6'; ctx.fillText(`${s.inRms.toFixed(3)} → ${s.outRms.toFixed(3)} mV`, 18, ty + (compact ? 28 : 42));
        ctx.fillStyle = COL.rm; ctx.fillText(`− ${s.remRms.toFixed(3)} mV`, compact ? 150 : 18, ty + (compact ? 28 : 55));
      }
      ctx.fillStyle = '#4d6074'; ctx.font = '9.5px "Segoe UI",system-ui,sans-serif';
      if (rh > 74) this.wrap(ctx, r.note, 18, ty + 68, labW - 22, 11);
      if (W < 20) return;
      // trace
      const mid = ty + th / 2;
      ctx.strokeStyle = '#142030'; ctx.beginPath(); ctx.moveTo(x0, Math.round(mid) + .5); ctx.lineTo(x0 + W, Math.round(mid) + .5); ctx.stroke();
      const wi = Math.min(W, 1200);
      minmax(r.out, M, wi, this.mn, this.mx);
      minmax(r.out, M, wi, this.mn2, this.mx2, r.inr, -1);      // olib tashlangan qism = kirish - chiqish
      let m = 0; for (let x = 0; x < wi; x++) m = Math.max(m, Math.abs(this.mn[x]), Math.abs(this.mx[x]), Math.abs(this.mn2[x]), Math.abs(this.mx2[x]));
      const ymap = v => mid - (v / this.amax[i]) * (th / 2);
      strokeBars(ctx, x0, wi, this.mn2, this.mx2, ymap, COL.rm, 1, 0.55);
      strokeBars(ctx, x0, wi, this.mn, this.mx, ymap, r.col, 1, 0.95);
      const target = Math.max(m * 1.15, 0.04); this.amax[i] = target > this.amax[i] ? target : this.amax[i] + (target - this.amax[i]) * 0.04;
    });
  }
  wrap(ctx, text, x, y, maxW, lh) {
    const words = text.split(' '); let line = '';
    for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (ctx.measureText(t).width > maxW && line) { ctx.fillText(line, x, y); y += lh; line = wd; } else line = t; }
    ctx.fillText(line, x, y);
  }
}

/** Spektr: asl (sariq) va tozalangan (yashil), filtr zanjirining chastota javobi (punktir). */
export class SpecPanel {
  constructor(cv) { this.cv = cv; }
  draw(st) {
    const { ctx, w, h } = fit(this.cv); ctx.clearRect(0, 0, w, h);
    const padL = 40, padR = 36, padT = 18, padB = 18, W = w - padL - padR, H = h - padT - padB, FMAX = 600;
    if (W < 40 || H < 30) return;
    ctx.font = '10px ui-monospace,Consolas,monospace';
    const raw = st.specRaw, cl = st.specClean;
    const fx = f => padL + (f / FMAX) * W;
    let top = -10; if (raw) { let m = -200; for (let k = 0; k < raw.length; k++) if (raw[k] > m && k * st.df < FMAX) m = raw[k]; top = Math.ceil((m + 3) / 10) * 10; }
    const range = 80, dy = v => padT + (1 - (v - (top - range)) / range) * H;
    // setka
    ctx.textBaseline = 'middle';
    for (let v = top; v >= top - range; v -= 20) {
      const y = Math.round(dy(v)) + .5; ctx.strokeStyle = COL.grid; ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + W, y); ctx.stroke();
      ctx.fillStyle = COL.txt; ctx.textAlign = 'right'; ctx.fillText(v, padL - 5, y);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    for (let f = 0; f <= FMAX; f += 100) { const x = Math.round(fx(f)) + .5; ctx.strokeStyle = COL.grid; ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + H); ctx.stroke(); ctx.fillStyle = COL.txt; ctx.fillText(f + (f === FMAX ? ' Hz' : ''), x, h - 4); }
    ctx.save(); ctx.translate(9, padT + H / 2); ctx.rotate(-Math.PI / 2); ctx.fillStyle = '#4d6074'; ctx.textAlign = 'center'; ctx.fillText('dB (mV)', 0, 0); ctx.restore();
    // filtr javobi (o'ng o'q: +3 .. -60 dB)
    const resp = st.resp;
    if (resp) {
      const ry = v => padT + (1 - (Math.max(-60, Math.min(3, v)) + 60) / 63) * H;
      ctx.setLineDash([4, 3]); ctx.strokeStyle = 'rgba(230,238,248,.6)'; ctx.lineWidth = 1.4; ctx.beginPath();
      let first = true;
      for (let i = 0; i < resp.freq.length; i++) { if (resp.freq[i] > FMAX) break; const x = fx(resp.freq[i]), y = ry(resp.total[i]); first ? ctx.moveTo(x, y) : ctx.lineTo(x, y); first = false; }
      ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#6f8398'; ctx.textAlign = 'left';
      for (const v of [0, -20, -40, -60]) ctx.fillText(v, padL + W + 5, ry(v) + 3);
      ctx.fillStyle = '#4d6074'; ctx.fillText('H(f)', padL + W + 5, padT - 5);
    }
    // markerlar
    const marks = [[20, COL.hp, '20'], [50, COL.nt, '50'], [150, COL.nt, '150'], [450, COL.lp, '450']];
    ctx.textAlign = 'center';
    for (const [f, c, t] of marks) { const x = Math.round(fx(f)) + .5; ctx.strokeStyle = c; ctx.globalAlpha = .45; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + H); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = c; ctx.fillText(t, x, padT - 5); }
    // spektrlar
    const draw = (arr, col, fillA) => {
      if (!arr) return; const kmax = Math.floor(FMAX / st.df);
      ctx.beginPath(); ctx.moveTo(fx(0), dy(top - range));
      for (let k = 0; k <= kmax; k++) ctx.lineTo(fx(k * st.df), dy(Math.max(top - range, arr[k])));
      ctx.lineTo(fx(kmax * st.df), dy(top - range)); ctx.closePath(); ctx.fillStyle = col + fillA; ctx.fill();
      ctx.beginPath(); for (let k = 0; k <= kmax; k++) { const x = fx(k * st.df), y = dy(Math.max(top - range, arr[k])); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.strokeStyle = col; ctx.lineWidth = 1.1; ctx.stroke();
    };
    draw(raw, COL.raw, '22'); draw(cl, COL.lp, '33');
    // izoh
    ctx.textAlign = 'left'; ctx.fillStyle = COL.raw; ctx.fillRect(padL + 8, padT + 6, 10, 3); ctx.fillStyle = '#9fb2c6'; ctx.fillText('asl', padL + 22, padT + 11);
    ctx.fillStyle = COL.lp; ctx.fillRect(padL + 54, padT + 6, 10, 3); ctx.fillStyle = '#9fb2c6'; ctx.fillText('tozalangan', padL + 68, padT + 11);
    ctx.strokeStyle = 'rgba(230,238,248,.7)'; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(padL + 136, padT + 8); ctx.lineTo(padL + 150, padT + 8); ctx.stroke(); ctx.setLineDash([]); ctx.fillText('filtr javobi', padL + 154, padT + 11);
  }
}
