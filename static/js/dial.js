// Mushak tanlash dumaloqi: halqa aylanadi, ikki yonida dumaloqqa mos strelkalar, scroll va klaviatura bilan ishlaydi.
import * as snd from './audio.js';

const NS = 'http://www.w3.org/2000/svg';
const CX = 170, CY = 170, STEP = 45;
const rad = d => d * Math.PI / 180;
const pt = (r, a) => [CX + r * Math.cos(rad(a)), CY + r * Math.sin(rad(a))];
const arc = (r, a0, a1) => { const [x0, y0] = pt(r, a0), [x1, y1] = pt(r, a1); return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 0 ${a1 > a0 ? 1 : 0} ${x1.toFixed(2)} ${y1.toFixed(2)}`; };

export function createDial(root, items, cb) {
  // cb: { onSelect(index, dir), onToggle() }
  const n = items.length;
  let pos = 0, running = false, lastStep = 0, acc = 0;
  const idx = () => ((pos % n) + n) % n;

  root.innerHTML = `
  <svg viewBox="0 0 340 340" aria-hidden="false">
    <defs>
      <linearGradient id="gBez" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b3a4d"/><stop offset="1" stop-color="#0a0f16"/></linearGradient>
      <radialGradient id="gFace" cx=".5" cy=".38" r=".75"><stop offset="0" stop-color="#1b2a3b"/><stop offset=".7" stop-color="#0d1520"/><stop offset="1" stop-color="#090e15"/></radialGradient>
    </defs>
    <circle class="bezel" cx="170" cy="170" r="147" fill="url(#gBez)"/>
    <circle cx="170" cy="170" r="139" fill="#0a1017" stroke="#18222f"/>
    <g id="ring"></g>
    <path class="pointer" d="M170 29 l-8 -13 h16 z"/>
    <circle class="disc" id="disc" cx="170" cy="170" r="88"/>
    <circle class="recring" cx="170" cy="170" r="90"/>
    <g class="arr l" id="arrL"><path class="band" d="${arc(158, 152, 208)}"/><path class="chev" d="M16 160 l-6 10 6 10"/><path class="hit" d="${arc(158, 150, 210)}"/></g>
    <g class="arr r" id="arrR"><path class="band" d="${arc(158, 28, -28)}"/><path class="chev" d="M324 160 l6 10 -6 10"/><path class="hit" d="${arc(158, 30, -30)}"/></g>
  </svg>
  <canvas id="dialFig" width="300" height="300"></canvas>`;

  const ring = root.querySelector('#ring');
  const els = items.map((it, i) => {
    const g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'item'); g.setAttribute('transform', `rotate(${i * STEP} ${CX} ${CY})`);
    g.innerHTML = `<line class="tk" x1="170" y1="34" x2="170" y2="43"/><text x="170" y="66">${String(it.short).replace(/[&<>"]/g,"")}</text><circle cx="170" cy="58" r="24" fill="transparent"/>`;
    g.dataset.i = i; ring.appendChild(g); return g;
  });
  const title = document.createElementNS(NS, 'title');

  function paint(anim = true) {
    ring.style.transition = anim ? '' : 'none';
    ring.style.transform = `rotate(${-pos * STEP}deg)`;
    els.forEach((g, i) => g.classList.toggle('on', i === idx()));
    root.setAttribute('aria-valuenow', idx()); root.setAttribute('aria-valuetext', items[idx()].name);
  }
  function step(d, silent) {
    const now = performance.now(); if (now - lastStep < 55) return; lastStep = now;
    pos += d; paint(true);
    if (!silent) snd.tick(idx(), d);
    cb.onSelect(idx(), d);
  }
  function goto(i) {
    let d = ((i - idx()) % n + n) % n; if (d > n / 2) d -= n;
    if (!d) return;
    pos += d; paint(true); snd.tick(idx(), Math.sign(d)); cb.onSelect(idx(), Math.sign(d));
  }

  root.querySelector('#arrL').addEventListener('click', e => { e.stopPropagation(); step(-1); root.focus({ preventScroll: true }); });
  root.querySelector('#arrR').addEventListener('click', e => { e.stopPropagation(); step(1); root.focus({ preventScroll: true }); });
  root.querySelector('#disc').addEventListener('click', () => { root.focus({ preventScroll: true }); cb.onToggle(); });
  ring.addEventListener('click', e => { const g = e.target.closest('.item'); if (g) { root.focus({ preventScroll: true }); goto(+g.dataset.i); } });
  root.addEventListener('wheel', e => {
    e.preventDefault();
    acc += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(acc) >= 40) { step(acc > 0 ? 1 : -1); acc = 0; }
  }, { passive: false });
  root.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); step(-1); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); cb.onToggle(); }
  });
  // sahifaning istalgan joyida chap/o'ng strelka ham ishlaydi (matn kiritish maydonlaridan tashqari)
  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.target.closest?.('input,textarea,select,#drawer')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  });
  // sensorli ekran: halqani sudrab burish
  let drag = null;
  root.addEventListener('pointerdown', e => {
    const r = root.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy) / (r.width / 340);
    if (d > 100 && d < 140 && e.pointerType === 'touch') drag = { a: Math.atan2(dy, dx), acc: 0 };
  });
  root.addEventListener('pointermove', e => {
    if (!drag) return; const r = root.getBoundingClientRect();
    const a = Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
    let da = a - drag.a; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
    drag.a = a; drag.acc += da * 180 / Math.PI;
    if (Math.abs(drag.acc) > STEP * 0.8) { step(drag.acc < 0 ? 1 : -1); drag.acc = 0; }
  });
  const end = () => { drag = null; };
  root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);

  paint(false);
  return {
    index: idx,
    setRunning(v) { running = v; root.classList.toggle('rec', v); },
    canvas: root.querySelector('#dialFig'),
  };
}
