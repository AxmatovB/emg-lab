// Virtual (faqat ko'rinadigan ustunlar chiziladigan) gorizontal jadval: yuz minglab nuqtani ham tez ko'rsatadi.
const COL_W = 64, LIMIT = 30e6;   // brauzer cheklovi ~33 mln px

export function mountVT(root, { values, fs, color, label = 'mV' }) {
  const n = values.length;
  root.innerHTML = `
    <div class="vt-lab"><div>#</div><div>t, ms</div><div>${label}</div></div>
    <div class="vt-scroll"><div class="vt-space"><div class="vt-win"><div class="vt-in"></div></div></div></div>`;
  const sc = root.querySelector('.vt-scroll'), sp = root.querySelector('.vt-space'), win = root.querySelector('.vt-win'), inn = root.querySelector('.vt-in');
  let vmax = 1e-9; for (let i = 0; i < n; i++) { const a = Math.abs(values[i]); if (a > vmax) vmax = a; }
  const virtualW = Math.min(n * COL_W, LIMIT), exact = n * COL_W <= LIMIT;
  sp.style.width = virtualW + 'px';
  root.style.setProperty('--c', color);
  let raf = 0;

  function render() {
    raf = 0;
    const vw = sc.clientWidth || 400, cols = Math.ceil(vw / COL_W) + 2;
    win.style.width = vw + 'px';
    const maxScroll = Math.max(1, virtualW - vw);
    let start, off = 0;
    if (exact) { start = Math.floor(sc.scrollLeft / COL_W); off = sc.scrollLeft - start * COL_W; }
    else start = Math.round(sc.scrollLeft / maxScroll * Math.max(0, n - cols));
    start = Math.max(0, Math.min(start, Math.max(0, n - 1)));
    const end = Math.min(n, start + cols);
    let html = '';
    for (let i = start; i < end; i++) {
      const v = values[i], w = Math.min(100, Math.abs(v) / vmax * 100).toFixed(0);
      html += `<div class="vt-c"><span class="i">${i}</span><span class="t">${(i * 1000 / fs).toFixed(1)}</span><span class="v" style="--w:${w}%;--c:${color}">${v.toFixed(4)}</span></div>`;
    }
    inn.innerHTML = html;
    inn.style.transform = `translateX(${-off}px)`;
  }
  sc.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(render); }, { passive: true });
  // g'ildirak bilan ham yonga suriladi
  sc.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { sc.scrollLeft += e.deltaY * 1.4; e.preventDefault(); } }, { passive: false });
  requestAnimationFrame(render);
  return { render, scrollTo: x => { sc.scrollLeft = x; } };
}
