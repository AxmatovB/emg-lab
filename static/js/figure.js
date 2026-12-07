// Mushak tasviri: anatomik rasm (static/img/<kalit>.png bo'lsa o'sha) yoki fiziologik chizma.
// Faollik (act: 0..1) oshgani sari mushak shishadi, qizaradi va yaltiraydi.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const PLATE = '#efe9e1';

export const ACTIONS = {
  biceps: ['Bo\'shashgan (tirsak yozilgan)', 'Qisqarmoqda — tirsak bukilmoqda', 'Qisqargan — tirsak bukilgan', 'Bo\'shashmoqda — tirsak yozilmoqda'],
  triceps: ['Bo\'shashgan (tirsak bukilgan)', 'Qisqarmoqda — tirsak yozilmoqda', 'Qisqargan — tirsak yozilgan', 'Bo\'shashmoqda'],
  deltoid: ['Bo\'shashgan (qo\'l pastda)', 'Qisqarmoqda — qo\'l yonga ko\'tarilmoqda', 'Qisqargan — qo\'l gorizontal', 'Bo\'shashmoqda — qo\'l tushmoqda'],
  forearm: ['Bo\'shashgan', 'Qisqarmoqda — kaft bukilmoqda, musht tugilmoqda', 'Qisqargan — musht qisilgan', 'Bo\'shashmoqda'],
  trapezius: ['Bo\'shashgan', 'Qisqarmoqda — yelkalar ko\'tarilmoqda', 'Qisqargan — yelkalar qisilgan', 'Bo\'shashmoqda'],
  quadriceps: ['Bo\'shashgan (tizza bukilgan)', 'Qisqarmoqda — tizza yozilmoqda', 'Qisqargan — oyoq yozilgan', 'Bo\'shashmoqda'],
  hamstrings: ['Bo\'shashgan', 'Qisqarmoqda — tizza bukilmoqda', 'Qisqargan — tovon dumbaga tortilgan', 'Bo\'shashmoqda'],
  gastrocnemius: ['Bo\'shashgan (tovon yerda)', 'Qisqarmoqda — tovon ko\'tarilmoqda', 'Qisqargan — barmoq uchida', 'Bo\'shashmoqda'],
};

// ---------------------------------------------------------------- rasm yuklash
const IMG = {};
function photo(key) {
  if (!(key in IMG)) {
    const e = { el: new Image(), ok: false }; IMG[key] = e;
    e.el.onload = () => { e.ok = true; }; e.el.src = `/static/img/${key}.png`;
  }
  return IMG[key].ok ? IMG[key].el : null;
}
['biceps'].forEach(photo);
// rasmdagi mushak qorni markazi va o'lchami (rasm o'lchamiga nisbatan)
// Boshqa mushak rasmi qo'shilsa, qorin joyi shu yerda ko'rsatiladi (aks holat — rasm markazi).
const BELLY = { biceps: { cx: 0.485, cy: 0.49, rx: 0.2, ry: 0.4 } };
const BELLY_DEFAULT = { cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.4 };

// ---------------------------------------------------------------- umumiy yordamchilar
const mix = (c1, c2, t) => c1.map((v, i) => Math.round(v + (c2[i] - v) * t));
const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;
const REST_C = [150, 52, 56], HOT_C = [226, 58, 52], DARK_C = [92, 28, 34];

function bone(ctx, x, y, rx, ry, rot = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(-0.3, -0.3, 0.1, 0, 0, 1.1);
  g.addColorStop(0, '#fbf7ee'); g.addColorStop(1, '#cdbf9f');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, 7); ctx.fill(); ctx.restore();
}
function tendon(ctx, p, q, w0, w1) {
  const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  ctx.beginPath(); ctx.moveTo(p[0] + nx * w0, p[1] + ny * w0); ctx.lineTo(q[0] + nx * w1, q[1] + ny * w1);
  ctx.lineTo(q[0] - nx * w1, q[1] - ny * w1); ctx.lineTo(p[0] - nx * w0, p[1] - ny * w0); ctx.closePath();
  const g = ctx.createLinearGradient(p[0] + nx * w0, p[1] + ny * w0, p[0] - nx * w0, p[1] - ny * w0);
  g.addColorStop(0, '#d8cdb8'); g.addColorStop(0.5, '#f6f0e2'); g.addColorStop(1, '#cfc3ab');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(150,135,105,.45)'; ctx.lineWidth = 0.7;
  for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(p[0] + nx * w0 * k / 2.4, p[1] + ny * w0 * k / 2.4); ctx.lineTo(q[0] + nx * w1 * k / 2.4, q[1] + ny * w1 * k / 2.4); ctx.stroke(); }
}

/** Ikki uchi cho'zilgan (fusiform) mushak qorni. a — qisqarish darajasi. */
function belly(ctx, p, q, thick, a, o = {}) {
  const fib = o.fibers ?? 11, bulge = 1 + 0.42 * a, shorten = 1 - 0.14 * a;
  const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
  const s0 = (1 - shorten) / 2, s1 = 1 - s0;                                  // qisqarganda qorin markazga yig'iladi
  const pt = (s, lat) => {                                                      // s: 0..1 bo'ylab, lat: -1..1 kenglik
    const sp = s0 + (s1 - s0) * s, w = thick * bulge * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, s))), o.pow ?? 0.62) * (o.skew ? (0.6 + 0.8 * s) : 1);
    return [p[0] + ux * L * sp + nx * w * lat, p[1] + uy * L * sp + ny * w * lat];
  };
  const base = mix(REST_C, HOT_C, a);
  // sinar
  const t0 = pt(0, 0), t1 = pt(1, 0);
  tendon(ctx, p, t0, 3, 5 + thick * 0.12); tendon(ctx, t1, q, 5 + thick * 0.12, 3);
  // qorin
  const N = 24; ctx.beginPath();
  for (let i = 0; i <= N; i++) { const [x, y] = pt(i / N, 1); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
  for (let i = N; i >= 0; i--) { const [x, y] = pt(i / N, -1); ctx.lineTo(x, y); }
  ctx.closePath();
  const m = pt(0.5, 0), e1 = pt(0.5, 1), e2 = pt(0.5, -1);
  const g = ctx.createLinearGradient(e1[0], e1[1], e2[0], e2[1]);
  g.addColorStop(0, rgb(mix(base, DARK_C, 0.55))); g.addColorStop(0.35, rgb(mix(base, [255, 150, 120], 0.22 + 0.2 * a)));
  g.addColorStop(0.5, rgb(mix(base, [255, 175, 140], 0.3 + 0.2 * a))); g.addColorStop(0.7, rgb(base)); g.addColorStop(1, rgb(mix(base, DARK_C, 0.6)));
  ctx.shadowColor = `rgba(255,70,50,${0.7 * a})`; ctx.shadowBlur = 22 * a; ctx.fillStyle = g; ctx.fill(); ctx.shadowBlur = 0;
  ctx.save(); ctx.clip();
  // mushak tolalari
  for (let k = -fib; k <= fib; k++) {
    const lat = k / (fib + 0.5); ctx.beginPath();
    for (let i = 0; i <= N; i++) { const [x, y] = pt(i / N, lat * (0.96 + 0.04 * Math.sin(i * 0.7 + k))); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.strokeStyle = k % 2 ? `rgba(70,14,20,${0.28 + 0.1 * a})` : `rgba(255,170,150,${0.16 + 0.12 * a})`; ctx.lineWidth = 0.9; ctx.stroke();
  }
  // yaltiroq
  const hl = ctx.createRadialGradient(m[0] - nx * thick * 0.25, m[1] - ny * thick * 0.25, 0, m[0], m[1], thick * 1.2);
  hl.addColorStop(0, `rgba(255,220,200,${0.35 + 0.25 * a})`); hl.addColorStop(1, 'rgba(255,220,200,0)'); ctx.fillStyle = hl; ctx.fillRect(0, 0, 400, 400);
  ctx.restore();
  ctx.strokeStyle = 'rgba(60,10,16,.55)'; ctx.lineWidth = 1.2; ctx.beginPath();
  for (let i = 0; i <= N; i++) { const [x, y] = pt(i / N, 1); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
  for (let i = N; i >= 0; i--) { const [x, y] = pt(i / N, -1); ctx.lineTo(x, y); }
  ctx.closePath(); ctx.stroke();
}

/** Yelpig'ichsimon mushak (deltoid, trapetsiya): bir nechta boshlang'ich nuqtadan bitta birikish nuqtasiga. */
function fan(ctx, origins, ins, a, thick = 9) {
  const base = mix(REST_C, HOT_C, a), n = origins.length;
  const cx = origins.reduce((s, o) => s + o[0], 0) / n, cy = origins.reduce((s, o) => s + o[1], 0) / n;
  const k = 1 - 0.1 * a;                                                  // qisqarganda birikish nuqtasiga yaqinlashadi
  const pts = origins.map(o => [ins[0] + (o[0] - ins[0]) * k, ins[1] + (o[1] - ins[1]) * k]);
  ctx.beginPath(); ctx.moveTo(ins[0], ins[1]); pts.forEach(o => ctx.lineTo(o[0], o[1])); ctx.closePath();
  const g = ctx.createRadialGradient(ins[0], ins[1], 4, cx, cy, 110);
  g.addColorStop(0, rgb(mix(base, DARK_C, 0.45))); g.addColorStop(0.6, rgb(mix(base, [255, 160, 130], 0.2 + 0.2 * a))); g.addColorStop(1, rgb(mix(base, DARK_C, 0.3)));
  ctx.shadowColor = `rgba(255,70,50,${0.7 * a})`; ctx.shadowBlur = 20 * a; ctx.fillStyle = g; ctx.fill(); ctx.shadowBlur = 0;
  ctx.save(); ctx.clip();
  pts.forEach((o, i) => {
    for (let j = -2; j <= 2; j++) { const t = j / 2; const ox = o[0] + (pts[Math.min(n - 1, i + 1)][0] - o[0]) * 0.25 * t, oy = o[1] + (pts[Math.min(n - 1, i + 1)][1] - o[1]) * 0.25 * t;
      ctx.beginPath(); ctx.moveTo(ins[0], ins[1]); ctx.quadraticCurveTo((ox + ins[0]) / 2 + (cy - oy) * 0.06, (oy + ins[1]) / 2 + (ox - cx) * 0.06, ox, oy);
      ctx.strokeStyle = j % 2 ? 'rgba(70,14,20,.3)' : 'rgba(255,170,150,.22)'; ctx.lineWidth = 1; ctx.stroke(); }
  });
  ctx.restore();
  ctx.strokeStyle = 'rgba(60,10,16,.55)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(ins[0], ins[1]); pts.forEach(o => ctx.lineTo(o[0], o[1])); ctx.closePath(); ctx.stroke();
}

// ---------------------------------------------------------------- har bir mushak uchun chizma (200x260 fazo)
const SCENES = {
  biceps(c, a) { bone(c, 100, 16, 26, 13); bone(c, 100, 248, 15, 11);
    belly(c, [88, 34], [100, 222], 19, a, { pow: 0.55, skew: true }); belly(c, [112, 36], [102, 220], 15, a, { pow: 0.6, fibers: 8 }); },
  triceps(c, a) { bone(c, 100, 18, 20, 13); bone(c, 100, 246, 17, 12);
    belly(c, [92, 36], [100, 218], 17, a, { pow: 0.5, skew: true }); belly(c, [110, 36], [104, 214], 12, a, { pow: 0.6, fibers: 7 }); belly(c, [84, 50], [96, 200], 10, a, { pow: 0.7, fibers: 6 }); },
  deltoid(c, a) { bone(c, 100, 20, 38, 10); bone(c, 100, 232, 16, 12);
    fan(c, [[44, 44], [64, 36], [84, 32], [104, 32], [124, 34], [144, 40], [160, 52]], [100, 180], a); },
  forearm(c, a) { bone(c, 84, 22, 20, 13); bone(c, 102, 248, 15, 10);
    belly(c, [80, 34], [104, 238], 20, a, { pow: 0.5, skew: false }); belly(c, [98, 40], [104, 232], 11, a, { pow: 0.55, fibers: 6 }); },
  trapezius(c, a) { bone(c, 100, 12, 12, 10);
    fan(c, [[100, 12], [100, 44], [100, 86], [100, 130], [100, 170]], [150, 66], a); fan(c, [[100, 12], [100, 44], [100, 86], [100, 130], [100, 170]], [50, 66], a);
    bone(c, 150, 62, 12, 7, -0.2); bone(c, 50, 62, 12, 7, 0.2); },
  quadriceps(c, a) { bone(c, 100, 12, 24, 12); bone(c, 100, 248, 20, 12);
    belly(c, [100, 26], [100, 232], 22, a, { pow: 0.55, skew: true }); belly(c, [80, 38], [92, 224], 17, a, { pow: 0.6, fibers: 8 }); belly(c, [122, 38], [110, 224], 17, a, { pow: 0.6, fibers: 8 }); },
  hamstrings(c, a) { bone(c, 100, 12, 22, 12); bone(c, 100, 248, 18, 12);
    belly(c, [92, 26], [88, 232], 18, a, { pow: 0.55 }); belly(c, [112, 26], [114, 232], 17, a, { pow: 0.55 }); },
  gastrocnemius(c, a) { bone(c, 100, 14, 24, 12); bone(c, 100, 250, 12, 9);
    belly(c, [82, 24], [98, 140], 21, a, { pow: 0.55, skew: false }); belly(c, [118, 24], [102, 140], 21, a, { pow: 0.55 }); tendon(c, [100, 128], [100, 244], 11, 5); },
};

// ---------------------------------------------------------------- asosiy chizish
/** s: { muscle, act, t, rec, mini } — mini=true bo'lsa dumaloq ichidagi medalyon. */
export function drawFigure(ctx, W, H, s) {
  const a = clamp(s.act || 0, 0, 1), t = s.t || 0, mini = !!s.mini;
  ctx.clearRect(0, 0, W, H); ctx.save();
  const R = Math.min(W, H) / 2;
  if (mini) { ctx.beginPath(); ctx.arc(W / 2, H / 2, R - 3, 0, 7); ctx.clip(); }
  else { const r = 12; ctx.beginPath(); ctx.roundRect(0, 0, W, H, r); ctx.clip(); }
  ctx.fillStyle = PLATE; ctx.fillRect(0, 0, W, H);
  const img = photo(s.muscle), pulse = 1 + 0.012 * Math.sin(t * 5) * a;
  if (img) {
    const iw = img.naturalWidth, ih = img.naturalHeight, b = BELLY[s.muscle] || BELLY_DEFAULT;
    let dx, dy, dw, dh;
    if (mini) { const side = Math.min(iw, ih) * 0.92, sx = b.cx * iw - side / 2, sy = b.cy * ih - side / 2; dw = W * iw / side; dh = H * ih / side; dx = -sx * W / side; dy = -sy * H / side; }
    else { const k = Math.min(W / iw, H / ih); dw = iw * k; dh = ih * k; dx = (W - dw) / 2; dy = (H - dh) / 2; }
    ctx.drawImage(img, dx, dy, dw, dh);
    const cx = dx + b.cx * dw, cy = dy + b.cy * dh, rx = b.rx * dw, ry = b.ry * dh;
    if (a > 0.01) {
      // qisqarishda mushak shishadi (linza effekti)
      ctx.save(); ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0.03, 0, 7); ctx.clip();
      const z = 1 + (0.1 * a) * pulse; ctx.translate(cx, cy); ctx.scale(z, 1 + (z - 1) * 0.55); ctx.translate(-cx, -cy); ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
      // qizarish
      ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.translate(cx, cy); ctx.scale(rx * 1.05, ry * 1.05);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(255,60,40,${0.62 * a})`); g.addColorStop(0.7, `rgba(255,90,60,${0.34 * a})`); g.addColorStop(1, 'rgba(255,110,80,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, 7); ctx.fill(); ctx.restore();
      ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.translate(cx, cy); ctx.scale(rx * 0.9, ry * 0.9);
      const g2 = ctx.createRadialGradient(0, -0.2, 0, 0, 0, 1); g2.addColorStop(0, `rgba(255,200,160,${0.3 * a})`); g2.addColorStop(1, 'rgba(255,200,160,0)');
      ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(0, 0, 1, 0, 7); ctx.fill(); ctx.restore();
    }
    if (s.rec && !mini) {   // datchik signali to'lqinlari
      for (let i = 0; i < 2; i++) { const ph = (t * 0.8 + i * 0.5) % 1; ctx.strokeStyle = `rgba(255,120,40,${(1 - ph) * 0.45 * (0.3 + a)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(cx, cy, rx * (0.5 + ph * 0.6), ry * (0.5 + ph * 0.5), 0, 0, 7); ctx.stroke(); }
    }
  } else {
    const k = Math.min(W / 200, H / 260) * (mini ? 0.82 : 0.96);
    ctx.translate(W / 2 - 100 * k, H / 2 - 130 * k); ctx.scale(k, k);
    (SCENES[s.muscle] || SCENES.triceps)(ctx, a);
  }
  ctx.restore();
  // medalyon hoshiyasi
  if (mini) { ctx.save(); ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(W / 2, H / 2, R - 2, 0, 7); ctx.stroke(); ctx.restore(); }
  if (s.rec) { ctx.save(); ctx.fillStyle = `rgba(255,70,80,${0.6 + 0.4 * Math.sin(t * 6)})`; ctx.beginPath(); ctx.arc(mini ? W / 2 : 16, mini ? H - 10 : 16, mini ? 4 : 5, 0, 7); ctx.fill(); ctx.restore(); }
}
