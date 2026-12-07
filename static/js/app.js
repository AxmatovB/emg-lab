import * as snd from './audio.js';
import { createDial } from './dial.js';
import { drawFigure, ACTIONS } from './figure.js';
import { Ring, Scope, StagePanel, SpecPanel, COL, fit } from './charts.js';
import { ampSpectrum, toDb, rms, mav, freqFeatures, peakNear } from './dsp.js';
import { mountVT } from './table.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GROUP_COL = ['#ffb454', '#5cc8ff', '#b79cff', '#3ee6a8', '#ff7a8a', '#7ee081', '#f4d35e', '#6fa8ff'];

const S = {
  ws: null, fs: 2000, signals: [], resp: null, dial: null,
  running: false, runIdx: 0, sel: 0,
  act: 0, actS: 0, actPrev: 0, phase: 0,
  nSamples: 0, startedAt: 0, dirty: true,
  recs: [], summary: null, dbUp: false, selId: null, loadingId: null,
  mlp: { info: null, last: null, ok: 0, total: 0, status: 'training' },
  speed: +(localStorage.getItem('emg-speed') || 1), envAcc: 0,
  stats: {}, specRaw: null, specClean: null, specHp: null, specNt: null,
};
const R = { raw: new Ring(8000), hp: new Ring(8000), nt: new Ring(8000), lp: new Ring(8000), env: new Ring(400) };
const N_FFT = 2048;

// ------------------------------------------------------------------ yordamchilar
const fmtBytes = b => b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB` : `${(b / 1048576).toFixed(2)} MB`;
const fmtDur = ms => { const s = ms / 1000; return s < 60 ? `${s.toFixed(2)} s` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}.${String(Math.floor(ms % 1000 / 100))}`; };
const p2 = n => String(n).padStart(2, '0');
const fmtDate = iso => { const d = new Date(iso); return `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
const fmtClock = s => `${p2(Math.floor(s / 60))}:${p2(Math.floor(s % 60))}`;

let toastT = 0;
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, 3200);
}

// ------------------------------------------------------------------ WebSocket
function send(o) { if (S.ws && S.ws.readyState === 1) { S.ws.send(JSON.stringify(o)); return true; } return false; }

function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/live`);
  S.ws = ws;
  ws.onopen = () => setConn(true);
  ws.onclose = () => { setConn(false); if (S.running) uiRunning(false); setTimeout(connect, 1500); };
  ws.onerror = () => ws.close();
  ws.onmessage = e => handle(JSON.parse(e.data));
}

function setConn(on) {
  const p = $('#pConn'); p.querySelector('.dot').className = 'dot ' + (on ? 'on' : 'off'); p.querySelector('em').textContent = on ? 'server ulangan' : 'ulanmoqda…';
}

function handle(m) {
  switch (m.type) {
    case 'hello': {
      S.mlp.status = m.mlp; S.fs = m.fs; S.signals = m.signals; S.resp = m.response; S.dbUp = m.db_up; $('#fsTxt').textContent = m.fs;
      if (!S.dial) initDial();
      setDbDot(); send({ cmd: 'records' }); break;
    }
    case 'started': {
      Object.values(R).forEach(r => r.reset()); S.nSamples = 0; S.startedAt = performance.now();
      S.specRaw = S.specClean = S.specHp = S.specNt = null; S.stats = {};
      S.mlp.last = null; S.mlp.ok = 0; S.mlp.total = 0; updateMlpUi();
      break;
    }
    case 'chunk': onChunk(m); break;
    case 'mlp_info': S.mlp.info = m; S.mlp.status = 'ready'; updateMlpUi(); S.dirty = true; break;
    case 'mlp': {
      S.mlp.last = m;
      if (m.active && m.pred) { S.mlp.total++; if (m.pred === m.truth) S.mlp.ok++; }
      updateMlpUi(); S.dirty = true; break;
    }
    case 'saved': {
      S.recs.unshift(m.record); S.summary = m.summary; S.dbUp = true; setDbDot(); renderDb(m.record.id);
      snd.saved(); toast(`Bazaga yozildi: #${m.record.id} · ${m.record.signal_name} · ${fmtDur(m.record.duration_ms)} · ${fmtBytes(m.record.size_bytes)}`);
      break;
    }
    case 'records': {
      S.recs = m.items || []; S.summary = m.summary; S.dbUp = m.db_up; setDbDot(); renderDb(); break;
    }
    case 'record': showRecord(m.data); break;
    case 'error': S.dbUp = !/baza|postgres/i.test(m.message) && S.dbUp; setDbDot(); toast(m.message, true); snd.error(); break;
  }
}

function onChunk(m) {
  R.raw.push(m.raw); R.hp.push(m.hp); R.nt.push(m.nt); R.lp.push(m.lp);
  S.nSamples += m.n; S.act = m.act; S.dirty = true;
  // RMS konvert (100 ms oyna, har 10 ms da bir nuqta)
  const tmp = R.lp.tail(400); S.envAcc += m.n;
  while (S.envAcc >= 20) { S.envAcc -= 20; const end = 400 - S.envAcc; R.env.push([rms(tmp.subarray(end - 200, end))]); }
  document.querySelectorAll('.node').forEach(n => n.classList.remove('pulse'));
}

// ------------------------------------------------------------------ dumaloq
function initDial() {
  S.dial = createDial($('#dial'), S.signals, {
    onSelect(i) {
      const was = S.sel; S.sel = i; refreshInfo();
      if (S.running && i !== S.runIdx) { stop(); toast('Boshqa signal turi tanlandi — oldingi yozuv to\'xtatilib bazaga saqlandi'); }
      else if (i !== was) { S.act = 0; }
    },
    onToggle() { S.running ? stop() : start(); },
  });
  S.dialCtx = S.dial.canvas.getContext('2d');
  refreshInfo();
}

function refreshInfo() {
  const sg = S.signals[S.running ? S.runIdx : S.sel]; if (!sg) return;
  const s2 = S.signals[S.sel];
  $('#mName').textContent = s2.name; $('#mLatin').textContent = `${s2.latin} · ${s2.region}`;
  const h = $('#mHint');
  if (S.running) { h.className = 'rec'; h.textContent = '● Yozilmoqda — to\'xtatish uchun markazni bosing'; }
  else { h.className = ''; h.textContent = 'Markazni bosing — signal boshlanadi  ·  ◀ ▶ yoki scroll'; }
  $('#avTitle').textContent = `${sg.short} · ${sg.latin}`;
}

function start() {
  snd.unlock();
  if (!send({ cmd: 'start', signal: S.signals[S.sel].key, speed: S.speed })) { toast('Serverga ulanilmagan', true); snd.error(); return; }
  S.runIdx = S.sel; uiRunning(true); snd.start();
}
function stop() {
  send({ cmd: 'stop' }); uiRunning(false); snd.stop();
}
function uiRunning(on) {
  S.running = on; document.body.classList.toggle('live', on);
  S.dial?.setRunning(on);
  $('#idleMsg').classList.toggle('hide', on || R.raw.total > 0);
  const p = $('#pRec'); p.querySelector('.dot').className = 'dot ' + (on ? 'rec' : 'off'); p.querySelector('em').textContent = on ? 'YOZILMOQDA 00:00' : 'kutish';
  refreshInfo();
}

// ------------------------------------------------------------------ baza ro'yxati
function setDbDot() { $('#dbDot').className = 'dot ' + (S.dbUp ? 'on' : 'warn'); $('#dbDot').title = S.dbUp ? 'PostgreSQL ulangan' : 'PostgreSQL ga ulanib bo\'lmadi'; }

function renderDb(newId) {
  const sums = new Map((S.summary?.signals || []).map(s => [s.signal, s]));
  const tot = S.summary;
  $('#dbTotal').innerHTML = tot ? `<b>${tot.records}</b> ta · <b>${fmtBytes(tot.total_bytes)}</b>` : '—';
  const maxB = Math.max(1, ...[...sums.values()].map(s => s.total_bytes));
  let html = '';
  if (!S.dbUp) html += `<div class="db-empty">PostgreSQL ga ulanib bo'lmadi.<br><code>docker compose up -d</code> buyrug'ini ishga tushiring — ulanish avtomatik tiklanadi.</div>`;
  S.signals.forEach((sg, i) => {
    const sum = sums.get(sg.key), recs = S.recs.filter(r => r.signal === sg.key), c = GROUP_COL[i % GROUP_COL.length];
    html += `<div class="grp ${recs.length ? '' : 'empty'}" style="--c:${c}"><i class="sw" style="background:${c}"></i><b>${esc(sg.name)}</b>
      <span class="cnt">${sum ? sum.records : 0} ta · ${fmtBytes(sum ? sum.total_bytes : 0)}</span>
      <div class="meter"><i style="width:${sum ? (sum.total_bytes / maxB * 100).toFixed(1) : 0}%"></i></div></div>`;
    for (const r of recs) {
      html += `<div class="rec-row${r.id === S.selId ? ' sel' : ''}${r.id === newId ? ' new' : ''}" data-id="${r.id}" style="--c:${c}">
        <span class="id">#${r.id}</span><span class="dt">${fmtDate(r.started_at)}</span><span class="sz">${fmtBytes(r.size_bytes)}</span>
        <span class="sub">${fmtDur(r.duration_ms)} · ${r.n_samples.toLocaleString('uz')} nuqta · ${r.fs} Hz</span></div>`;
    }
  });
  if (S.dbUp && tot && tot.records === 0) html += `<div class="db-empty">Bazada hali yozuv yo'q.<br>Dumaloqni bosib signal boshlang va to'xtating — yozuv shu yerda paydo bo'ladi.</div>`;
  const list = $('#dbList'), keep = list.scrollTop;
  list.innerHTML = html; list.scrollTop = keep;
}

$('#dbList').addEventListener('click', e => { const r = e.target.closest('.rec-row'); if (r) openRecord(+r.dataset.id); });
$('#dbList').addEventListener('pointerdown', e => { if (e.target.closest('.rec-row')) keepUntil = performance.now() + 500; }, true);

// ------------------------------------------------------------------ o'ng tomondagi jadval paneli
const drawer = $('#drawer'); let keepUntil = 0;
function openRecord(id) {
  S.selId = id; S.loadingId = id;
  document.querySelectorAll('.rec-row').forEach(r => r.classList.toggle('sel', +r.dataset.id === id));
  const rec = S.recs.find(r => r.id === id);
  $('#dTitle').textContent = rec ? `#${rec.id} · ${rec.signal_name}` : `#${id}`;
  $('#dSub').textContent = rec ? `${fmtDate(rec.started_at)}  →  ${fmtDate(rec.stopped_at)}` : '';
  $('#dMeta').innerHTML = '';
  $('#vtRaw').innerHTML = $('#vtFilt').innerHTML = '<div class="vt-load">Bazadan o\'qilmoqda…</div>';
  if (!drawer.classList.contains('open')) { drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false'); snd.whoosh(true); }
  drawer.focus({ preventScroll: true });
  if (!send({ cmd: 'record', id })) toast('Serverga ulanilmagan', true);
}
function closeDrawer() {
  if (!drawer.classList.contains('open')) return;
  drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); snd.whoosh(false);
  S.selId = null; S.loadingId = null; document.querySelectorAll('.rec-row.sel').forEach(r => r.classList.remove('sel'));
}
function showRecord(d) {
  if (!d || d.id !== S.loadingId) return;
  $('#dTitle').textContent = `#${d.id} · ${d.signal_name}`;
  $('#dSub').textContent = `${fmtDate(d.started_at)}  →  ${fmtDate(d.stopped_at)}`;
  $('#dMeta').innerHTML = [['davomiyligi', fmtDur(d.duration_ms)], ['chastota', d.fs + ' Hz'], ['nuqtalar', d.n_samples.toLocaleString('uz')], ['hajmi', fmtBytes(d.size_bytes)], ['asl + filtrlangan', 'float32']]
    .map(([k, v]) => `<span class="chip">${k} <b>${v}</b></span>`).join('');
  mountVT($('#vtRaw'), { values: d.raw, fs: d.fs, color: COL.raw });
  mountVT($('#vtFilt'), { values: d.filtered, fs: d.fs, color: COL.lp });
}
$('#dClose').addEventListener('click', closeDrawer);
window.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });
document.addEventListener('pointerdown', e => {          // tashqariga bosilsa yopiladi
  if (!drawer.classList.contains('open')) return;
  if (drawer.contains(e.target) || e.target.closest('.rec-row')) return;
  closeDrawer();
}, true);
drawer.addEventListener('focusout', e => {                // fokus yo'qolsa yopiladi
  if (drawer.contains(e.relatedTarget)) return;
  setTimeout(() => {
    if (performance.now() < keepUntil || drawer.contains(document.activeElement)) return;
    if (document.hasFocus() === false || !drawer.contains(document.activeElement)) closeDrawer();
  }, 60);
});

// ------------------------------------------------------------------ tahlil (5 Hz)
function analyse() {
  const M = 2000, fs = S.fs, df = fs / N_FFT;
  const raw = R.raw.tail(M), hp = R.hp.tail(M), nt = R.nt.tail(M), lp = R.lp.tail(M);
  const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return Math.sqrt(s / a.length); };
  const st = {
    raw: rms(raw),
    hp: { inRms: rms(raw), outRms: rms(hp), remRms: diff(raw, hp) },
    nt: { inRms: rms(hp), outRms: rms(nt), remRms: diff(hp, nt) },
    lp: { inRms: rms(nt), outRms: rms(lp), remRms: diff(nt, lp) },
  };
  const toDbArr = a => { const o = new Float32Array(a.length); for (let k = 0; k < a.length; k++) o[k] = toDb(a[k]); return o; };
  const smooth = (prev, cur) => { if (!prev) return cur; for (let k = 0; k < cur.length; k++) prev[k] = prev[k] * 0.55 + cur[k] * 0.45; return prev; };
  const aRaw = ampSpectrum(raw, N_FFT), aHp = ampSpectrum(hp, N_FFT), aNt = ampSpectrum(nt, N_FFT), aLp = ampSpectrum(lp, N_FFT);
  S.specRaw = smooth(S.specRaw, toDbArr(aRaw)); S.specClean = smooth(S.specClean, toDbArr(aLp));
  const p50b = peakNear(aHp, fs, N_FFT, 50), p50a = peakNear(aNt, fs, N_FFT, 50);
  st.line = { before: toDb(p50b), after: toDb(p50a) };
  const ff = freqFeatures(aLp, fs, N_FFT);
  let pk = 0, mn = 1e9, mx = -1e9; for (let i = 0; i < M; i++) { pk = Math.max(pk, Math.abs(lp[i])); mn = Math.min(mn, raw[i]); mx = Math.max(mx, raw[i]); }
  S.stats = st; S.df = df;

  const f3 = v => v.toFixed(3);
  $('#chipsRaw').innerHTML = `<span class="chip">p-p <b>${f3(mx - mn)}</b> mV</span><span class="chip w">50 Hz <b>${f3(peakNear(aRaw, fs, N_FFT, 50))}</b> mV</span><span class="chip">${R.raw.total.toLocaleString('uz')} nuqta</span>`;
  $('#chipsClean').innerHTML = `<span class="chip">RMS <b>${f3(st.lp.outRms)}</b></span><span class="chip">MAV <b>${f3(mav(lp))}</b></span><span class="chip">pik <b>${f3(pk)}</b></span><span class="chip">MNF <b>${ff.mnf.toFixed(0)}</b> Hz</span><span class="chip">MDF <b>${ff.mdf.toFixed(0)}</b> Hz</span>`;
  $('#fvRaw').textContent = f3(st.raw); $('#fvHp').textContent = f3(st.hp.outRms); $('#fvNt').textContent = f3(st.nt.outRms); $('#fvLp').textContent = f3(st.lp.outRms);
  $('#fsHp').textContent = `−${f3(st.hp.remRms)} mV siljish`;
  $('#fsNt').textContent = `50 Hz: ${(st.line.after - st.line.before).toFixed(1)} dB`;
  $('#fsLp').textContent = `−${f3(st.lp.remRms)} mV shovqin`;
  const bytes = S.nSamples * 8, el = S.nSamples / S.fs;
  $('#fvDb').textContent = fmtBytes(bytes); $('#pBuf').textContent = `${fmtBytes(bytes)}`;
  $('#pRec').querySelector('em').textContent = `YOZILMOQDA ${fmtClock(el)}`;
  const nodes = document.querySelectorAll('.node'); nodes.forEach(n => { n.classList.remove('pulse'); void n.offsetWidth; n.classList.add('pulse'); });
  // odam holati
  const slope = (S.actS - S.actPrev) / 0.2; S.actPrev = S.actS;
  const key = S.signals[S.running ? S.runIdx : S.sel].key, acts = ACTIONS[key];
  const state = S.actS < 0.09 && slope > -0.2 ? 0 : slope > 0.18 ? 1 : slope < -0.18 ? 3 : (S.actS < 0.09 ? 0 : 2);
  $('#avState').textContent = acts[state];
}

// ------------------------------------------------------------------ chizish tsikli
const scopeRaw = new Scope({ cv: $('#cvRaw'), ring: R.raw, M: 8000, color: COL.raw, minAmax: 0.25 });
const scopeClean = new Scope({ cv: $('#cvClean'), ring: R.lp, M: 8000, color: COL.lp, minAmax: 0.25, env: { ring: R.env, M: 400 } });
const stagePanel = new StagePanel($('#cvStages'), R);
const specPanel = new SpecPanel($('#cvSpec'));
const figCv = $('#cvFigure');

function frame(ts) {
  requestAnimationFrame(frame);
  const t = ts / 1000;
  if (!S.running) S.act *= 0.93;
  S.actS += (Math.min(1, S.act) - S.actS) * 0.22;
  const sg = S.signals[S.running ? S.runIdx : S.sel];
  if (sg) {
    const { ctx, w, h } = fit(figCv); drawFigure(ctx, w, h, { muscle: sg.key, act: S.actS, t, rec: S.running });
    if (S.dialCtx) drawFigure(S.dialCtx, 300, 300, { muscle: S.signals[S.sel].key, act: S.running && S.runIdx === S.sel ? S.actS : 0.55 + 0.4 * Math.sin(t * 1.3), t, rec: S.running, mini: true });
    $('#avBar').style.width = (S.actS * 100).toFixed(0) + '%'; $('#avPct').textContent = Math.round(S.actS * 100) + ' %';
    if (!S.running) $('#avState').textContent = ACTIONS[sg.key][0];
  }
  if (S.dirty || S.running) {
    scopeRaw.draw(S.running); scopeClean.draw(S.running);
    stagePanel.draw(S.stats, S.running); drawMlp($('#cvMlp'));
    specPanel.draw({ specRaw: S.specRaw, specClean: S.specClean, df: S.df || S.fs / N_FFT, resp: S.resp });
    S.dirty = false;
  }
}

// ------------------------------------------------------------------ MLP kartasi
const short = k => (S.signals.find(s => s.key === k) || {}).short || k;
function updateMlpUi() {
  const I = S.mlp.info, L = S.mlp.last;
  $('#mlpMsg').classList.toggle('hide', !!I);
  if (!I) { $('#mlpMsg').textContent = S.mlp.status === 'error' ? 'MLP o\'qitishda xato — server logiga qarang' : 'MLP o\'qitilmoqda… (birinchi ishga tushishda ~15 soniya)'; return; }
  const sess = S.mlp.total ? ` · sessiya <b>${(S.mlp.ok / S.mlp.total * 100).toFixed(0)}%</b> (${S.mlp.ok}/${S.mlp.total})` : '';
  $('#chipsMlp').innerHTML = `<span class="chip">test aniqligi <b>${(I.accuracy * 100).toFixed(1)}%</b></span><span class="chip">${I.layers.join('-')}</span>`;
  const f = $('#mlpFoot'), truth = S.signals[S.running ? S.runIdx : S.sel]?.key;
  if (!S.running && !L) f.innerHTML = `Tayyor · ${I.n_train} ta o'qitish, ${I.n_test} ta test oynasi (1 s). Tasniflash uchun signalni boshlang.`;
  else if (!L) f.innerHTML = 'Birinchi 1 soniya yig\'ilmoqda…';
  else if (!L.active) f.innerHTML = `<span>Mushak faol emas: RMS <b>${L.rms.toFixed(3)}</b> mV &lt; ${I.active_rms_mv} — tasniflash kutilmoqda</span>${sess}`;
  else { const ok = L.pred === L.truth; f.innerHTML = `Bashorat: <b>${esc(short(L.pred))}</b> ${(L.confidence * 100).toFixed(0)}% · haqiqiy: <b>${esc(short(L.truth))}</b> <b class="${ok ? 'ok' : 'no'}">${ok ? '✓ to\'g\'ri' : '✗ xato'}</b>${sess}`; }
}

function drawMlp(cv) {
  const { ctx, w, h } = fit(cv); ctx.clearRect(0, 0, w, h);
  const I = S.mlp.info; if (!I || w < 120) return;
  const L = S.mlp.last, Wt = I.weights ? I.weights.W : null, sizes = I.layers;
  const acts = [L?.a0 || null, L?.h1 || null, L?.h2 || null, L?.proba || null];
  const netW = w * 0.56, pad = 14, top = 10, H = h - top - 16;
  const xs = sizes.map((_, i) => pad + (netW - pad * 2) * i / (sizes.length - 1));
  const ys = sizes.map(n => Array.from({ length: n }, (_, j) => top + H * (j + 0.5) / n));
  // qirralar: haqiqiy vaznlar (sariq = musbat, ko'k = manfiy), faolligi bilan
  if (Wt) for (let l = 0; l < 3; l++) {
    const Wl = Wt[l];
    for (let i = 0; i < sizes[l]; i++) {
      const src = acts[l] ? acts[l][i] : 0.25;
      for (let j = 0; j < sizes[l + 1]; j++) {
        const wv = Wl[i][j], al = Math.min(0.55, Math.abs(wv) * (0.05 + src * 0.55));
        if (al < 0.015) continue;
        ctx.strokeStyle = wv > 0 ? `rgba(255,180,84,${al})` : `rgba(92,200,255,${al})`; ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.moveTo(xs[l], ys[l][i]); ctx.lineTo(xs[l + 1], ys[l + 1][j]); ctx.stroke();
      }
    }
  }
  const truthIdx = I.classes.indexOf(S.signals[S.running ? S.runIdx : S.sel]?.key);
  const predIdx = L && L.active ? I.classes.indexOf(L.pred) : -1;
  sizes.forEach((n, l) => {
    const r = Math.max(2.2, Math.min(5.2, H / n / 2.3));
    for (let j = 0; j < n; j++) {
      const a = acts[l] ? acts[l][j] : 0, x = xs[l], y = ys[l][j];
      let col = `rgba(${40 + 215 * a},${52 + 128 * a},${68 + 16 * a},1)`;
      if (l === 3 && j === predIdx) col = predIdx === truthIdx ? '#3ee6a8' : '#ff5d6c';
      ctx.fillStyle = col; ctx.strokeStyle = '#26364a'; ctx.lineWidth = 1;
      if (a > 0.6) { ctx.shadowColor = col; ctx.shadowBlur = 7; }
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
    }
  });
  ctx.font = '9.5px "Segoe UI",system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#4d6074';
  ['belgilar', 'yashirin 16', 'yashirin 8', 'sinflar'].forEach((t, i) => ctx.fillText(t, xs[i], h - 3));
  // sinf ehtimollari
  const bx = w * 0.60, bw = w - bx - 44, rh = H / sizes[3];
  ctx.textBaseline = 'middle';
  I.classes.forEach((k, j) => {
    const y = ys[3][j], p = L && L.active ? L.proba[j] : 0;
    ctx.textAlign = 'right'; ctx.font = (j === truthIdx ? '700 ' : '') + '10.5px "Segoe UI",system-ui,sans-serif';
    ctx.fillStyle = j === truthIdx ? '#ffb454' : '#7d92a8'; ctx.fillText(short(k), bx + 52, y);
    const x0 = bx + 58, mw = w - x0 - 40;
    ctx.fillStyle = '#101923'; ctx.fillRect(x0, y - rh * 0.28, mw, rh * 0.56);
    ctx.fillStyle = j === predIdx ? (predIdx === truthIdx ? '#3ee6a8' : '#ff5d6c') : '#3a5068'; ctx.fillRect(x0, y - rh * 0.28, mw * p, rh * 0.56);
    ctx.textAlign = 'left'; ctx.fillStyle = j === predIdx ? '#e6eef8' : '#5d7186'; ctx.font = '10px ui-monospace,Consolas,monospace'; ctx.fillText(L && L.active ? (p * 100).toFixed(0) + '%' : '', x0 + mw + 4, y);
  });
  ctx.textBaseline = 'alphabetic';
}

// ------------------------------------------------------------------ tezlik
function paintSpeed() { document.querySelectorAll('#speed button').forEach(b => b.classList.toggle('on', +b.dataset.s === S.speed)); }
document.querySelector('#speed').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  S.speed = +b.dataset.s; localStorage.setItem('emg-speed', S.speed); paintSpeed(); send({ cmd: 'speed', value: S.speed }); snd.tick(2, 1);
});
paintSpeed();

// ------------------------------------------------------------------ ishga tushirish
$('#muteBtn').classList.toggle('muted', snd.isMuted());
$('#muteBtn').addEventListener('click', () => { snd.setMuted(!snd.isMuted()); $('#muteBtn').classList.toggle('muted', snd.isMuted()); if (!snd.isMuted()) { snd.unlock(); snd.tick(3, 1); } });
window.addEventListener('pointerdown', snd.unlock, { once: true });
window.addEventListener('keydown', snd.unlock, { once: true });
new ResizeObserver(() => { S.dirty = true; }).observe(document.body);
setInterval(() => { if (S.running && R.raw.total > 2000) analyse(); }, 200);
connect();
requestAnimationFrame(frame);
