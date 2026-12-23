// Analysis workbench (#/workbench, TL3 + TL4): choose the laps (up to 8, any session of this track), the x-axis
// (distance or time), and a worksheet of panels: line charts of any channel, XY scatter, the g-g diagram, histograms
// and a sector / corner table. Math channels are the driver's own formulas (public/mathchan.js). One cursor and one zoom
// across every chart and the map; the zoomed range is also what scatter, g-g and histograms use.
// Every channel carries its provenance badge (Measured / Unconfirmed / Calculated). Data: src/workbench.js.
import { $, css, esc, api, post, fmt, prettyName, prov, fitProjection, getMirror, cName, gearTxt, emptyHtml } from './util.js';
import { compile, evaluate, order } from './mathchan.js';

const PALETTE = ['--series-1', '--series-2', '--series-3', '--series-4', '#c77dff', '#4dd0e1', '#ff8fab', '#9ccc65'];
const color = (i) => { const c = PALETTE[i % PALETTE.length]; return c.startsWith('--') ? css(c) : c; };
const DASH = [[], [6, 3], [2, 3], [10, 3, 2, 3], [1, 2], [12, 4]];
const T_STEP = 0.05; // s: the shared time axis
const PANEL_LABEL = { line: 'Line chart', scatter: 'XY scatter', gg: 'g-g diagram', histogram: 'Histogram', sectors: 'Sector table' };
const cornerTxt = (c) => c.label || c.name;

export async function viewWorkbench(view, params, cleanup) {
  const ids = (params.get('laps') || '').split(',').map(Number).filter(Boolean);
  if (!ids.length) {
    view.innerHTML = `<div class="race-head"><div><h1>Workbench</h1><div class="sub">Any channel, any lap, on distance or time.</div></div></div>
      ${emptyHtml('Pick a lap to start', 'Open a session and press <b>Workbench</b> next to the telemetry, or use <b>Open in workbench</b> on Compare. You can add up to 8 laps of the same track here.', '<a class="btn" href="#/">Sessions</a>')}`;
    return;
  }
  view.innerHTML = '<div class="card state-loading"><span class="spinner"></span> Loading laps…</div>';
  const data = await api(`/api/workbench?laps=${ids.join(',')}`);
  let lib = data.library;
  const st = {
    x: params.get('x') === 'time' ? 'time' : 'dist',
    sheet: params.get('sheet') || 'Overview',
    mapCh: 'spd', corner: '', editing: false, editingMath: false, range: null, limit: params.get('limit') !== '0',
  };
  const laps = data.laps;
  const n = data.grid.n, gd = data.grid.d;
  const cat = new Map(data.catalog.map((c) => [c.id, c]));
  const url = () => `#/workbench?laps=${laps.map((l) => l.meta.id).join(',')}${st.x === 'time' ? '&x=time' : ''}${st.sheet !== 'Overview' ? `&sheet=${encodeURIComponent(st.sheet)}` : ''}`;
  const go = (lapIds) => { location.hash = `#/workbench?laps=${lapIds.join(',')}${st.x === 'time' ? '&x=time' : ''}${st.sheet !== 'Overview' ? `&sheet=${encodeURIComponent(st.sheet)}` : ''}`; };

  // ---------------------------------------------------------------- channels
  const cache = new Map();
  const lapT = laps.map((l) => l.trace.t.map((v) => v / 1000));
  function carOnGrid(car, id) {
    const cd = car?.d, v = car?.[id];
    if (!cd?.length || !v?.length) return null;
    const out = new Array(n); let j = 0;
    for (let i = 0; i < n; i++) {
      while (j < cd.length - 1 && cd[j + 1] <= gd[i]) j++;
      out[i] = gd[i] >= cd[0] - 5 && gd[i] <= cd[cd.length - 1] + 20 ? v[j] : NaN;
    }
    return out;
  }
  let maths = { list: [], errors: new Map() };
  const mathById = () => new Map(maths.list.map((m) => [m.id, m]));
  function base(li, id) {
    const tr = laps[li].trace;
    if (id === 'thr' || id === 'brk') return tr[id].map((v) => v * 100);
    if (id === 'time') return lapT[li];
    if (id === 'delta') return lapT[li].map((v, i) => v - lapT[0][i]);
    if (id === 'gsumC') return tr.glatC.map((v, i) => Math.hypot(v, tr.glonC[i]));
    if (Object.hasOwn(tr, id)) return tr[id];
    const m = mathById().get(id);
    if (m) return evaluate(m.ast, { n, t: lapT[li], get: (x) => chan(li, x) });
    return carOnGrid(laps[li].car, id);
  }
  function chan(li, id) {
    const k = `${li}|${id}`;
    if (!cache.has(k)) cache.set(k, base(li, id));
    return cache.get(k);
  }
  const known = (id) => cat.has(id);
  function setMath() {
    const own = (lib.math || []).filter((m) => !m.car || m.car === data.combo.car);
    maths = order(own, known);
    for (const k of [...cache.keys()]) if (!cat.has(k.split('|')[1])) cache.delete(k);
  }
  setMath();
  const chInfo = (id) => cat.get(id) || (mathById().has(id) ? { id, label: mathById().get(id).name, unit: mathById().get(id).unit, status: 'calculated', math: true } : null);
  const allChannels = () => [...data.catalog.filter((c) => laps.some((_, li) => { const a = chan(li, c.id); return a && a.some(Number.isFinite); })), ...maths.list.map((m) => chInfo(m.id))];

  // ---------------------------------------------------------------- the x-axis
  const tMax = Math.max(...lapT.map((t) => t[t.length - 1]));
  const tg = st.x === 'time' ? Array.from({ length: Math.floor(tMax / T_STEP) + 1 }, (_, k) => +(k * T_STEP).toFixed(3)) : null;
  const xs = () => (st.x === 'time' ? tg : gd);
  const tcache = new Map();
  function onTime(li, id, arr) {
    const k = `${li}|${id}`;
    if (tcache.has(k)) return tcache.get(k);
    const t = lapT[li], out = new Array(tg.length); let j = 0;
    for (let q = 0; q < tg.length; q++) {
      const x = tg[q];
      if (x > t[t.length - 1]) { out[q] = null; continue; }
      while (j < t.length - 2 && t[j + 1] < x) j++;
      const f = t[j + 1] > t[j] ? Math.min(1, Math.max(0, (x - t[j]) / (t[j + 1] - t[j]))) : 0;
      const a = arr[j], b = arr[j + 1];
      out[q] = Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * f : null;
    }
    tcache.set(k, out);
    return out;
  }
  const values = (li, id) => { const a = chan(li, id); if (!a) return null; return st.x === 'time' ? onTime(li, id, a) : a.map((v) => (Number.isFinite(v) ? v : null)); };
  // the simulated limit's values on the current axis (spd, time, delta against the first lap)
  function limitValues(id) {
    const Lm = data.limit; if (!Lm?.spd) return null;
    const lt = Lm.t.map((v) => v / 1000);
    const a = id === 'spd' ? Lm.spd : id === 'time' ? lt : id === 'delta' ? lt.map((v, i) => v - lapT[0][i]) : null;
    if (!a) return null;
    if (st.x === 'dist') return a;
    const out = new Array(tg.length); let j = 0;
    for (let q = 0; q < tg.length; q++) { const x = tg[q]; if (x > lt[lt.length - 1]) { out[q] = null; continue; } while (j < lt.length - 2 && lt[j + 1] < x) j++; const f = lt[j + 1] > lt[j] ? Math.min(1, Math.max(0, (x - lt[j]) / (lt[j + 1] - lt[j]))) : 0; out[q] = a[j] + (a[j + 1] - a[j]) * f; }
    return out;
  }
  // grid index of lap li at the shared x index k (the map dots, scatter filters)
  function gridIdx(li, k) {
    if (k == null) return null;
    if (st.x === 'dist') return k;
    const t = lapT[li], x = tg[k];
    let lo = 0, hi = t.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] < x) lo = m + 1; else hi = m; }
    return lo;
  }
  // grid indexes of lap li inside the zoomed range (or a chosen corner)
  function inRange(li) {
    let a = 0, b = n - 1;
    const c = st.corner ? data.corners.find((x) => x.name === st.corner) : null;
    if (c) { a = Math.max(0, Math.round(c.start / data.grid.step)); b = Math.min(n - 1, Math.round(c.end / data.grid.step)); }
    else if (st.range) {
      if (st.x === 'dist') { a = Math.max(0, Math.floor(st.range[0] / data.grid.step)); b = Math.min(n - 1, Math.ceil(st.range[1] / data.grid.step)); }
      else { const t = lapT[li]; a = t.findIndex((v) => v >= st.range[0]); b = t.findIndex((v) => v > st.range[1]); a = a < 0 ? n - 1 : a; b = b < 0 ? n - 1 : b; }
    }
    return [a, b];
  }

  // ---------------------------------------------------------------- page
  const sheets = () => lib.sheets;
  const sheet = () => sheets().find((s) => s.name === st.sheet) || sheets()[0];
  const lapName = (l) => `${l.meta.source === 'local' ? `Lap ${l.meta.lap ?? ''}` : `${esc(l.meta.driver || 'Online')}`} · ${fmt(l.meta.ms)}${l.meta.valid ? '' : ' (invalid)'}`;
  const dateTxt = (ms) => (ms ? new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short' }) : '');
  const mineIds = new Set(laps.map((l) => l.meta.id));
  view.innerHTML = `<div class="race-head"><div><h1>Workbench</h1><div class="sub">${esc(data.combo.track)}${data.combo.layout ? ` ${esc(data.combo.layout)}` : ''} · ${esc(prettyName(data.combo.car))} · any channel, any lap, on distance or time</div></div><span class="spacer"></span>
      <div class="seg" role="group" aria-label="x-axis"><button class="small ${st.x === 'dist' ? 'on' : ''}" data-x="dist">Distance</button><button class="small ${st.x === 'time' ? 'on' : ''}" data-x="time">Time</button></div></div>
    ${data.notes.length ? `<div class="card compat-warn"><p class="muted" style="margin:0">${data.notes.map(esc).join(' ')}</p></div>` : ''}
    <div class="card wb-bar"><div class="wb-laps">${laps.map((l, i) => `<span class="wb-chip" style="--c:${color(i)}"><span class="sw"></span>${lapName(l)} <span class="muted">${dateTxt(l.meta.at)}</span>${laps.length > 1 ? `<button class="ghost small" data-rm="${l.meta.id}" aria-label="Remove this lap">✕</button>` : ''}</span>`).join('')}
      ${laps.length < 8 ? `<select id="wbAdd" aria-label="Add a lap"><option value="">+ Add a lap…</option>${data.bestMs ? '' : ''}${data.available.filter((a) => !mineIds.has(a.id)).slice(0, 200).map((a) => `<option value="${a.id}">${a.source === 'local' ? `Lap ${a.lap}` : esc(a.driver || 'Online')} · ${fmt(a.ms)}${a.valid ? '' : ' (invalid)'} · ${dateTxt(a.at)}${a.car !== data.combo.car ? ` · ${esc(prettyName(a.car))}` : ''}</option>`).join('')}</select>` : '<span class="muted">8 laps: remove one to add another</span>'}</div>
      <div class="row wb-sheetbar"><label>Worksheet <select id="wbSheet">${sheets().map((s) => `<option ${s.name === sheet().name ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        <button class="small" id="wbEdit">${st.editing ? 'Close editor' : 'Edit sheet'}</button><button class="small ghost" id="wbMath">Math channels${maths.list.length ? ` (${maths.list.length})` : ''}</button>
        <label>Corner <select id="wbCorner"><option value="">Zoomed range</option>${data.corners.map((c) => `<option value="${esc(c.name)}">${esc(cornerTxt(c))}</option>`).join('')}</select></label>
        ${data.limit?.spd ? `<label class="tcheck" title="${esc(data.limit.text)}"><input type="checkbox" id="wbLimit" ${st.limit ? 'checked' : ''}> Car limit (${fmt(data.limit.lapMs)}, estimate)</label>` : ''}
        <span class="spacer"></span><button class="small ghost" id="wbCsv" title="The line charts' channels of every lap, on the current axis, as a CSV file">Export CSV</button></div></div>
    <div id="wbEditor"></div><div id="wbMathEd"></div>
    <div class="wb-grid"><div class="wb-side"><div class="card"><div class="row"><b>Track</b><span class="spacer"></span><select id="wbMapCh" aria-label="Colour the line by">${allChannels().filter((c) => !c.rate).map((c) => `<option value="${c.id}" ${c.id === st.mapCh ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></div>
        <canvas id="wbMap" width="320" height="260"></canvas><div class="muted wb-maplegend" id="wbMapLeg"></div></div>
      <div class="card wb-readout" id="wbReadout"><p class="muted" style="margin:0">Move over a chart to read every lap at that point.</p></div></div>
      <div class="wb-panels" id="wbPanels"></div></div>`;

  view.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => { st.x = b.dataset.x; location.hash = url(); }; });
  view.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => go(laps.map((l) => l.meta.id).filter((x) => x !== +b.dataset.rm)); });
  if ($('#wbAdd')) $('#wbAdd').onchange = (e) => { if (e.target.value) go([...laps.map((l) => l.meta.id), +e.target.value]); };
  $('#wbSheet').onchange = (e) => { st.sheet = e.target.value; history.replaceState(null, '', url()); drawPanels(); if (st.editing) drawEditor(); };
  $('#wbEdit').onclick = () => { st.editing = !st.editing; $('#wbEdit').textContent = st.editing ? 'Close editor' : 'Edit sheet'; drawEditor(); };
  $('#wbMath').onclick = () => { st.editingMath = !st.editingMath; drawMathEditor(); };
  $('#wbCorner').onchange = (e) => { st.corner = e.target.value; zoomTo(st.corner ? data.corners.find((c) => c.name === st.corner) : null); };
  $('#wbMapCh').onchange = (e) => { st.mapCh = e.target.value; paintMap(); };
  $('#wbCsv').onclick = exportCsv;
  if ($('#wbLimit')) $('#wbLimit').onchange = (e) => { st.limit = e.target.checked; drawPanels(); };

  // ---------------------------------------------------------------- panels
  let charts = [], others = [], syncing = false, cursorK = null;
  const axisStyle = () => ({ stroke: css('--text-muted'), grid: { stroke: css('--grid'), width: 1 }, ticks: { stroke: css('--grid') }, font: '11px system-ui' });
  const xLabel = (v) => (st.x === 'time' ? `${(+v).toFixed(v < 10 ? 1 : 0)} s` : `${Math.round(v)} m`);
  const provBadges = (idsIn) => [...new Set(idsIn.map((id) => chInfo(id)?.status).filter(Boolean))].map((s) => prov(s)).join(' ');
  const unitOf = (idsIn) => [...new Set(idsIn.map((id) => chInfo(id)?.unit).filter(Boolean))].join(' · ');
  const fmtV = (id) => (id === 'gear' ? gearTxt : (v) => (v == null ? '–' : Math.abs(v) >= 100 ? Math.round(v) : (+v).toFixed(Math.abs(v) >= 10 ? 1 : 2)));
  const cornerMarks = () => ({ hooks: { draw: (u) => {
    if (st.x !== 'dist') return;
    const ctx = u.ctx; ctx.save();
    const top = u.bbox.top, bot = u.bbox.top + u.bbox.height;
    ctx.strokeStyle = css('--axis'); ctx.setLineDash([3, 4]); ctx.lineWidth = 1; ctx.fillStyle = css('--text-muted'); ctx.font = `${10 * devicePixelRatio}px system-ui`; ctx.textAlign = 'center';
    for (const c of data.corners) { const px = u.valToPos(c.apex, 'x', true); if (px < u.bbox.left || px > u.bbox.left + u.bbox.width) continue; ctx.beginPath(); ctx.moveTo(px, top); ctx.lineTo(px, bot); ctx.stroke(); ctx.fillText(cornerTxt(c), px, top + 11 * devicePixelRatio); }
    ctx.restore();
  } } });

  function linePanel(holder, p) {
    const idsIn = (p.channels || []).filter((id) => chInfo(id));
    if (!idsIn.length) { holder.innerHTML += '<p class="muted">No channel in this chart: edit the sheet.</p>'; return; }
    const series = [], vals = [];
    laps.forEach((l, li) => idsIn.forEach((id, ci) => {
      const v = values(li, id); if (!v) return;
      series.push({ label: `${laps.length > 1 ? `L${li + 1} ` : ''}${chInfo(id).label}`, stroke: color(li), width: li ? 1.6 : 1.8, dash: DASH[ci % DASH.length],
        value: (u, x) => (x == null ? '–' : fmtV(id)(x)), ...(chInfo(id).kind === 'step' ? { paths: uPlot.paths.stepped({ align: 1 }) } : {}) });
      vals.push(v);
    }));
    // TL6: the simulated car limit on the speed, lap time and gap charts (a dashed accent line)
    if (st.limit && data.limit?.spd) for (const id of idsIn.filter((x) => x === 'spd' || x === 'time' || x === 'delta')) {
      const v = limitValues(id); if (!v) continue;
      series.push({ label: `Limit ${chInfo(id).label.toLowerCase()}`, stroke: css('--accent'), width: 1.6, dash: [8, 4], value: (u, x) => (x == null ? '–' : fmtV(id)(x)) });
      vals.push(v);
    }
    if (!vals.length) { holder.innerHTML += '<p class="muted">These laps have no data for this chart (car data is recorded from 0.6 on).</p>'; return; }
    const el = document.createElement('div'); holder.appendChild(el);
    const u = new uPlot({
      width: Math.max(300, holder.clientWidth - 4), height: p.height || 130, plugins: [cornerMarks()],
      cursor: { sync: { key: 'wb' }, drag: { x: true, y: false }, points: { size: 5 } },
      scales: { x: { time: false, ...(st.range ? { min: st.range[0], max: st.range[1] } : {}) } },
      legend: { live: true }, axes: [{ ...axisStyle(), values: (uu, v) => v.map(xLabel) }, { ...axisStyle(), size: 48, values: (uu, v) => v.map(fmtV(idsIn[0])) }],
      series: [{ label: st.x === 'time' ? 'Time' : 'At', value: (uu, v) => (v == null ? '–' : xLabel(v)) }, ...series],
      hooks: {
        setScale: [(uu, key) => {
          if (key !== 'x' || syncing) return;
          syncing = true;
          const full = uu.scales.x.min <= xs()[0] + 1e-6 && uu.scales.x.max >= xs()[xs().length - 1] - 1e-6;
          st.range = full ? null : [uu.scales.x.min, uu.scales.x.max];
          for (const c of charts) if (c !== uu) c.setScale('x', { min: uu.scales.x.min, max: uu.scales.x.max });
          syncing = false;
          if (!st.corner) refreshOthers();
          paintMap();
        }],
        setCursor: [(uu) => { if (uu.cursor.idx !== cursorK) { cursorK = uu.cursor.idx; paintMap(); readout(); } }],
      },
    }, [xs(), ...vals], el);
    charts.push(u);
  }

  // scatter / g-g: points of every lap in the range, on a canvas
  function scatterPanel(holder, p) {
    const gg = p.type === 'gg';
    const xId = gg ? 'glatC' : p.x, yId = gg ? 'glonC' : p.y;
    if (!chInfo(xId) || !chInfo(yId)) { holder.innerHTML += '<p class="muted">Pick an x and a y channel: edit the sheet.</p>'; return; }
    const cv = document.createElement('canvas'); cv.className = 'wb-canvas'; holder.appendChild(cv);
    const draw = () => {
      const Wd = Math.max(280, Math.min(holder.clientWidth - 4, gg ? 420 : 640)), H = p.height || (gg ? 360 : 260), dpr = devicePixelRatio || 1;
      cv.width = Wd * dpr; cv.height = H * dpr; cv.style.width = `${Wd}px`; cv.style.height = `${H}px`;
      const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, Wd, H);
      const pts = laps.map((_, li) => { const X = chan(li, xId), Y = chan(li, yId); if (!X || !Y) return []; const [a, b] = inRange(li); const out = []; for (let i = a; i <= b; i++) if (Number.isFinite(X[i]) && Number.isFinite(Y[i])) out.push([X[i], Y[i]]); return out; });
      const all = pts.flat(); if (!all.length) { ctx.fillStyle = css('--text-muted'); ctx.fillText('No data in this range', 12, 20); return; }
      let x0 = Math.min(...all.map((q) => q[0])), x1 = Math.max(...all.map((q) => q[0])), y0 = Math.min(...all.map((q) => q[1])), y1 = Math.max(...all.map((q) => q[1]));
      if (gg) { const m = Math.max(1, Math.abs(x0), Math.abs(x1), Math.abs(y0), Math.abs(y1)) * 1.05; x0 = -m; x1 = m; y0 = -m; y1 = m; }
      if (x1 === x0) x1 = x0 + 1; if (y1 === y0) y1 = y0 + 1;
      const L = 46, B = 26, PX = (v) => L + ((v - x0) / (x1 - x0)) * (Wd - L - 8), PY = (v) => H - B - ((v - y0) / (y1 - y0)) * (H - B - 8);
      ctx.strokeStyle = css('--grid'); ctx.fillStyle = css('--text-muted'); ctx.font = '11px system-ui'; ctx.lineWidth = 1;
      for (let k = 0; k <= 4; k++) { const vx = x0 + ((x1 - x0) * k) / 4, vy = y0 + ((y1 - y0) * k) / 4; ctx.beginPath(); ctx.moveTo(PX(vx), 8); ctx.lineTo(PX(vx), H - B); ctx.moveTo(L, PY(vy)); ctx.lineTo(Wd - 8, PY(vy)); ctx.stroke(); ctx.textAlign = 'center'; ctx.fillText(fmtV(xId)(vx), PX(vx), H - 8); ctx.textAlign = 'right'; ctx.fillText(fmtV(yId)(vy), L - 4, PY(vy) + 4); }
      if (gg) { ctx.strokeStyle = css('--axis'); ctx.setLineDash([3, 4]); for (const r of [1, 2, 3]) { if (r > x1) break; ctx.beginPath(); ctx.ellipse(PX(0), PY(0), PX(r) - PX(0), PY(0) - PY(r), 0, 0, Math.PI * 2); ctx.stroke(); } ctx.setLineDash([]); }
      // TL5: the car's grip envelope (all speeds' outer edge), mirrored left and right
      if (gg && data.envelope?.bands?.length) {
        const outer = [-90, -60, -30, 0, 30, 60, 90].map((deg, j) => [deg, Math.max(0, ...data.envelope.bands.map((b) => b.dirs[j]?.g ?? 0))]).filter(([, g2]) => g2 > 0);
        if (outer.length >= 3) {
          ctx.strokeStyle = css('--accent'); ctx.lineWidth = 2; ctx.beginPath();
          const pts = [...outer.map(([deg, g2]) => [g2 * Math.cos((deg * Math.PI) / 180), g2 * Math.sin((deg * Math.PI) / 180)]), ...[...outer].reverse().map(([deg, g2]) => [-g2 * Math.cos((deg * Math.PI) / 180), g2 * Math.sin((deg * Math.PI) / 180)])];
          pts.forEach(([x, y], k) => (k ? ctx.lineTo(PX(x), PY(y)) : ctx.moveTo(PX(x), PY(y)))); ctx.closePath(); ctx.stroke(); ctx.lineWidth = 1;
          ctx.fillStyle = css('--accent-text'); ctx.fillText('car grip envelope (all speeds)', L + 4, 18);
        }
      }
      pts.forEach((list, li) => { ctx.fillStyle = color(li); ctx.globalAlpha = 0.45; for (const [x, y] of list) ctx.fillRect(PX(x) - 1, PY(y) - 1, 2.2, 2.2); });
      ctx.globalAlpha = 1;
      // the cursor's point of every lap
      if (cursorK != null) laps.forEach((_, li) => { const i = gridIdx(li, cursorK); const X = chan(li, xId), Y = chan(li, yId); if (i == null || !X || !Number.isFinite(X[i]) || !Number.isFinite(Y?.[i])) return; ctx.fillStyle = color(li); ctx.strokeStyle = css('--text-primary'); ctx.beginPath(); ctx.arc(PX(X[i]), PY(Y[i]), 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    };
    others.push(draw); draw();
  }

  function histogramPanel(holder, p) {
    const id = p.channel || (p.channels || [])[0];
    if (!chInfo(id)) { holder.innerHTML += '<p class="muted">Pick a channel: edit the sheet.</p>'; return; }
    const cv = document.createElement('canvas'); cv.className = 'wb-canvas'; holder.appendChild(cv);
    const draw = () => {
      const Wd = Math.max(280, holder.clientWidth - 4), H = p.height || 200, dpr = devicePixelRatio || 1, bins = p.bins || 20;
      cv.width = Wd * dpr; cv.height = H * dpr; cv.style.width = `${Wd}px`; cv.style.height = `${H}px`;
      const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, Wd, H);
      // weight = time each sample stands for (share of time in the range)
      const per = laps.map((_, li) => { const v = chan(li, id), t = lapT[li]; if (!v) return []; const [a, b] = inRange(li); const out = []; for (let i = a; i < b; i++) if (Number.isFinite(v[i])) out.push([v[i], t[i + 1] - t[i]]); return out; });
      const all = per.flat(); if (!all.length) { ctx.fillStyle = css('--text-muted'); ctx.fillText('No data in this range', 12, 20); return; }
      let lo = Math.min(...all.map((q) => q[0])), hi = Math.max(...all.map((q) => q[0])); if (hi === lo) hi = lo + 1;
      const hist = per.map((list) => { const h = new Array(bins).fill(0); let tot = 0; for (const [v, w] of list) { h[Math.min(bins - 1, Math.floor(((v - lo) / (hi - lo)) * bins))] += w; tot += w; } return h.map((x) => (tot ? x / tot : 0)); });
      const top = Math.max(0.01, ...hist.flat());
      const L = 40, B = 26, bw = (Wd - L - 8) / bins;
      ctx.strokeStyle = css('--grid'); ctx.fillStyle = css('--text-muted'); ctx.font = '11px system-ui';
      for (let k = 0; k <= 4; k++) { const y = H - B - ((H - B - 8) * k) / 4; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(Wd - 8, y); ctx.stroke(); ctx.textAlign = 'right'; ctx.fillText(`${Math.round((top * k * 100) / 4)}%`, L - 4, y + 4); }
      for (let k = 0; k <= 4; k++) { const v = lo + ((hi - lo) * k) / 4; ctx.textAlign = 'center'; ctx.fillText(fmtV(id)(v), L + ((Wd - L - 8) * k) / 4, H - 8); }
      const gw = bw / laps.length;
      hist.forEach((h, li) => { ctx.fillStyle = color(li); h.forEach((x, k) => { const bh = (x / top) * (H - B - 8); ctx.globalAlpha = 0.8; ctx.fillRect(L + k * bw + li * gw + 0.5, H - B - bh, Math.max(1, gw - 1), bh); }); });
      ctx.globalAlpha = 1;
    };
    others.push(draw); draw();
  }

  function sectorsPanel(holder, p) {
    const by = p.by === 'sectors' && data.sectors.length ? 'sectors' : 'corners';
    const segs = by === 'corners' ? data.corners.map((c) => ({ name: cornerTxt(c), corner: c, a: c.start, b: c.end }))
      : [0, ...data.sectors, data.grid.L].slice(0, -1).map((a, k, arr) => ({ name: `S${k + 1}`, a, b: k + 1 < arr.length ? arr[k + 1] : data.grid.L }));
    if (!segs.length) { holder.innerHTML += '<p class="muted">No corners or sectors known for this track.</p>'; return; }
    const at = (li, d) => { const i = Math.max(0, Math.min(n - 1, Math.round(d / data.grid.step))); return lapT[li][i]; };
    const rows = laps.map((l, li) => segs.map((s) => at(li, s.b) - at(li, s.a)));
    const best = segs.map((_, k) => Math.min(...rows.map((r) => r[k])));
    const sd = segs.map((_, k) => { const v = rows.map((r) => r[k]); const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); });
    const s3 = (v) => (Number.isFinite(v) ? v.toFixed(3) : '–');
    const el = document.createElement('div'); el.className = 'wb-table-wrap';
    el.innerHTML = `<table class="wb-sectors"><thead><tr><th>Lap</th>${segs.map((s, k) => `<th><button class="linklike" data-seg="${k}">${esc(s.name)}</button></th>`).join('')}<th>Lap</th></tr></thead><tbody>
      ${rows.map((r, li) => `<tr><td><span class="sw" style="background:${color(li)}"></span>${lapName(laps[li])}</td>${r.map((v, k) => `<td class="${v - best[k] < 0.0005 && laps.length > 1 ? 'wb-best' : ''}" title="${v - best[k] > 0.0005 ? `+${(v - best[k]).toFixed(3)} s on the best` : 'best'}">${s3(v)}</td>`).join('')}<td>${fmt(laps[li].meta.ms)}</td></tr>`).join('')}
      ${laps.length > 1 ? `<tr class="wb-sum"><td>Best of these laps</td>${best.map((v) => `<td>${s3(v)}</td>`).join('')}<td>${fmt(Math.round(best.reduce((a, b) => a + b, 0) * 1000))}</td></tr>
      <tr class="wb-sum"><td>Spread (std dev)</td>${sd.map((v) => `<td class="muted">${s3(v)}</td>`).join('')}<td></td></tr>` : ''}</tbody></table>
      <p class="muted" style="font-size:12px;margin:4px 0 0">${by === 'corners' ? 'Corner segments (each from the end of the last corner, so braking belongs to the corner it is for).' : "The game's own sectors."} Click a heading to zoom there.</p>`;
    holder.appendChild(el);
    el.querySelectorAll('[data-seg]').forEach((b) => { b.onclick = () => { const s = segs[+b.dataset.seg]; zoomTo({ start: s.a, end: s.b }); }; });
  }

  function drawPanels() {
    for (const u of charts) u.destroy();
    charts = []; others = [];
    const holder = $('#wbPanels'); holder.innerHTML = '';
    for (const p of sheet().panels) {
      const box = document.createElement('div'); box.className = 'card wb-panel';
      const idsIn = p.type === 'line' ? p.channels || [] : p.type === 'gg' ? ['glatC', 'glonC'] : p.type === 'scatter' ? [p.x, p.y] : p.type === 'histogram' ? [p.channel || p.channels?.[0]] : [];
      box.innerHTML = `<div class="chart-title">${esc(p.title || PANEL_LABEL[p.type])} <span>${esc(unitOf(idsIn.filter(Boolean)))}</span> ${provBadges(idsIn.filter(Boolean))}</div>`;
      holder.appendChild(box);
      try {
        if (p.type === 'line') linePanel(box, p);
        else if (p.type === 'scatter' || p.type === 'gg') scatterPanel(box, p);
        else if (p.type === 'histogram') histogramPanel(box, p);
        else if (p.type === 'sectors') sectorsPanel(box, p);
      } catch (e) { box.innerHTML += `<p class="muted">This panel could not be drawn: ${esc(e.message)}</p>`; }
    }
    paintMap(); readout();
  }
  function refreshOthers() { for (const f of others) f(); }
  function zoomTo(seg) {
    if (!seg) { st.range = null; for (const u of charts) u.setScale('x', { min: xs()[0], max: xs()[xs().length - 1] }); refreshOthers(); paintMap(); return; }
    if (st.x === 'dist') { const pad = 30; for (const u of charts) u.setScale('x', { min: Math.max(0, seg.start - pad), max: Math.min(data.grid.L, seg.end + pad) }); }
    else { const a = lapT[0][Math.round(seg.start / data.grid.step)], b = lapT[0][Math.min(n - 1, Math.round(seg.end / data.grid.step))]; for (const u of charts) u.setScale('x', { min: a - 0.5, max: b + 0.5 }); }
    refreshOthers(); paintMap();
  }

  // ---------------------------------------------------------------- map
  const mirror = getMirror();
  const lx = laps[0].trace.x, lz = laps[0].trace.z;
  function paintMap() {
    const cv = $('#wbMap'); if (!cv) return;
    const Wd = cv.clientWidth || 320, H = 260, dpr = devicePixelRatio || 1;
    cv.width = Wd * dpr; cv.height = H * dpr; const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, Wd, H);
    // the road decides the view; the lap's line only when the game has no track data
    const { left, right } = data.map || {}, road = left?.x?.length && right?.x?.length;
    const P = fitProjection(road ? [...left.x, ...right.x] : lx, road ? [...left.z, ...right.z] : lz, Wd, H, 12, mirror);
    const poly = (o, st2, w) => { if (!o?.x?.length) return; ctx.strokeStyle = st2; ctx.lineWidth = w; ctx.beginPath(); o.x.forEach((x, i) => { const [a, b] = P(x, o.z[i]); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); }); ctx.closePath(); ctx.stroke(); };
    poly(data.map?.left, css('--axis'), 1); poly(data.map?.right, css('--axis'), 1);
    const v = chan(0, st.mapCh) || chan(0, 'spd');
    const fin = v.filter(Number.isFinite); const lo = Math.min(...fin), hi = Math.max(...fin);
    const [ra, rb] = inRange(0); const zoomed = st.range || st.corner;
    for (let i = 1; i < n; i++) {
      const f = hi > lo ? (v[i] - lo) / (hi - lo) : 0.5;
      ctx.strokeStyle = Number.isFinite(f) ? `hsl(${220 - 220 * f}, 85%, 55%)` : css('--axis');
      ctx.lineWidth = zoomed && i >= ra && i <= rb ? 4 : zoomed ? 1.2 : 2.4;
      const [a, b] = P(lx[i - 1], lz[i - 1]), [c, d] = P(lx[i], lz[i]); ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke();
    }
    if (cursorK != null) laps.forEach((l, li) => { const i = gridIdx(li, cursorK); if (i == null) return; const [a, b] = P(l.trace.x[i], l.trace.z[i]); ctx.fillStyle = color(li); ctx.strokeStyle = css('--surface-1'); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(a, b, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    const c = chInfo(st.mapCh);
    $('#wbMapLeg').innerHTML = `${esc(c?.label || '')}: <span style="color:hsl(220,85%,60%)">${fmtV(st.mapCh)(lo)}</span> → <span style="color:hsl(0,85%,60%)">${fmtV(st.mapCh)(hi)}</span> ${esc(c?.unit || '')} · first lap's line${laps.length > 1 ? '; dots: every lap at the cursor' : ''}`;
  }
  function readout() {
    const el = $('#wbReadout'); if (!el) return;
    if (cursorK == null) return;
    const ids2 = [...new Set(sheet().panels.flatMap((p) => (p.type === 'line' ? p.channels || [] : [])))].filter((id) => chInfo(id)).slice(0, 8);
    el.innerHTML = `<table class="wb-ro"><thead><tr><th></th>${laps.map((_, li) => `<th><span class="sw" style="background:${color(li)}"></span>L${li + 1}</th>`).join('')}</tr></thead><tbody>
      <tr><td>${st.x === 'time' ? 'Time' : 'At'}</td>${laps.map(() => `<td>${xLabel(xs()[cursorK])}</td>`).join('')}</tr>
      ${ids2.map((id) => `<tr><td>${esc(chInfo(id).label)}</td>${laps.map((_, li) => { const i = gridIdx(li, cursorK); const a = chan(li, id); return `<td>${a && i != null && Number.isFinite(a[i]) ? fmtV(id)(a[i]) : '–'}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`;
  }

  // ---------------------------------------------------------------- export
  function exportCsv() {
    const ids2 = [...new Set(sheet().panels.flatMap((p) => (p.type === 'line' ? p.channels || [] : [])))].filter((id) => chInfo(id));
    const cols = []; laps.forEach((l, li) => ids2.forEach((id) => { const v = values(li, id); if (v) cols.push({ head: `L${li + 1} #${l.meta.id} ${chInfo(id).label}${chInfo(id).unit ? ` (${chInfo(id).unit})` : ''}`, v }); }));
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const lines = [[st.x === 'time' ? 'time (s)' : 'distance (m)', ...cols.map((c) => c.head)].map(q).join(',')];
    xs().forEach((x, k) => lines.push([x, ...cols.map((c) => (c.v[k] == null || !Number.isFinite(c.v[k]) ? '' : +(+c.v[k]).toFixed(4)))].join(',')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
    a.download = `workbench-${String(data.combo.track).replace(/[^a-z0-9]+/gi, '_')}-${sheet().name.replace(/[^a-z0-9]+/gi, '_')}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------------------------------------------------------------- sheet editor
  const own = () => sheets().filter((s) => !s.builtIn);
  const saveLib = async (next) => { lib = await post('/api/workbench/library', next); setMath(); };
  function chOptions(sel, multi) {
    const groups = new Map();
    for (const c of allChannels()) { const g = c.math ? 'Math channels' : c.rate === 10 ? 'Car data (10 per second)' : c.group === 'calculated' ? 'Worked out by Curb & Apex' : 'Driving'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(c); }
    return `${multi ? '' : '<option value="">–</option>'}${[...groups].map(([g, list]) => `<optgroup label="${esc(g)}">${list.map((c) => `<option value="${c.id}" ${sel.includes(c.id) ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</optgroup>`).join('')}`;
  }
  function drawEditor() {
    const el = $('#wbEditor');
    if (!st.editing) { el.innerHTML = ''; return; }
    const s = sheet(), draft = JSON.parse(JSON.stringify(s.panels));
    const render = () => {
      el.innerHTML = `<div class="card wb-editor"><div class="row"><h2 style="margin:0">Edit "${esc(s.name)}"</h2><span class="spacer"></span>${s.builtIn ? '<span class="muted">A built-in sheet: save your changes as a new sheet.</span>' : ''}</div>
        ${draft.map((p, k) => `<div class="wb-ed-row" data-k="${k}">
          <select data-f="type">${Object.entries(PANEL_LABEL).map(([t, l]) => `<option value="${t}" ${p.type === t ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <input data-f="title" value="${esc(p.title || '')}" placeholder="Title" maxlength="60">
          ${p.type === 'line' ? `<select data-f="channels" multiple size="5" title="Ctrl+click to pick several">${chOptions(p.channels || [], true)}</select>`
            : p.type === 'scatter' ? `<label>x <select data-f="x">${chOptions([p.x], false)}</select></label><label>y <select data-f="y">${chOptions([p.y], false)}</select></label>`
            : p.type === 'histogram' ? `<select data-f="channel">${chOptions([p.channel || p.channels?.[0]], false)}</select><label>bins <input data-f="bins" type="number" min="5" max="100" value="${p.bins || 20}" style="width:64px"></label>`
            : p.type === 'sectors' ? `<select data-f="by"><option value="corners" ${p.by !== 'sectors' ? 'selected' : ''}>by corner</option><option value="sectors" ${p.by === 'sectors' ? 'selected' : ''}>by the game's sectors</option></select>`
            : '<span class="muted">worked-out lateral against longitudinal G</span>'}
          <label>height <input data-f="height" type="number" min="60" max="400" value="${p.height || ''}" placeholder="auto" style="width:70px"></label>
          <button class="small ghost" data-mv="-1" aria-label="Move up">↑</button><button class="small ghost" data-mv="1" aria-label="Move down">↓</button><button class="small ghost" data-del aria-label="Remove panel">✕</button></div>`).join('')}
        <div class="row" style="margin-top:8px"><button class="small" id="edAdd">Add panel</button><span class="spacer"></span>
          ${s.builtIn ? '' : '<button class="small danger-ghost" id="edDelete">Delete sheet</button><button class="small primary" id="edSave">Save</button>'}<button class="small${s.builtIn ? ' primary' : ''}" id="edSaveAs">Save as new sheet…</button></div></div>`;
      el.querySelectorAll('.wb-ed-row').forEach((row) => {
        const p = draft[+row.dataset.k];
        row.querySelectorAll('[data-f]').forEach((inp) => { inp.onchange = () => {
          const f = inp.dataset.f;
          if (f === 'channels') p.channels = [...inp.selectedOptions].map((o) => o.value).slice(0, 8);
          else if (f === 'height' || f === 'bins') p[f] = inp.value ? +inp.value : undefined;
          else p[f] = inp.value;
          if (f === 'type') render();
        }; });
        row.querySelectorAll('[data-mv]').forEach((b) => { b.onclick = () => { const k = +row.dataset.k, j = k + +b.dataset.mv; if (j < 0 || j >= draft.length) return; [draft[k], draft[j]] = [draft[j], draft[k]]; render(); }; });
        row.querySelector('[data-del]').onclick = () => { draft.splice(+row.dataset.k, 1); render(); };
      });
      $('#edAdd').onclick = () => { draft.push({ type: 'line', title: '', channels: ['spd'] }); render(); };
      const persist = async (name, replace) => {
        const list = own().filter((x) => x.name !== (replace ? s.name : name));
        await saveLib({ sheets: [...list, { name, panels: draft }], math: lib.math });
        st.sheet = name; location.hash = url(); window.dispatchEvent(new HashChangeEvent('hashchange'));
      };
      if ($('#edSave')) $('#edSave').onclick = () => persist(s.name, true).catch((e) => alert(e.message));
      $('#edSaveAs').onclick = () => { const name = prompt('Name of the new sheet', s.builtIn ? `My ${s.name.toLowerCase()}` : `${s.name} 2`); if (name && name.trim()) persist(name.trim(), false).catch((e) => alert(e.message)); };
      if ($('#edDelete')) $('#edDelete').onclick = async () => { if (!confirm(`Delete the sheet "${s.name}"?`)) return; await saveLib({ sheets: own().filter((x) => x.name !== s.name), math: lib.math }); st.sheet = 'Overview'; location.hash = url(); };
    };
    render();
  }

  // ---------------------------------------------------------------- math channels
  function drawMathEditor() {
    const el = $('#wbMathEd');
    if (!st.editingMath) { el.innerHTML = ''; return; }
    const draft = JSON.parse(JSON.stringify(lib.math || []));
    const render = () => {
      const ord = order(draft.map((m) => ({ ...m, id: m.id })), known);
      el.innerHTML = `<div class="card wb-editor"><div class="row"><h2 style="margin:0">Math channels</h2><span class="spacer"></span><span class="muted">Your own channels, worked out from the others. Kept on this PC.</span></div>
        <p class="muted" style="font-size:12px">Use channel names (${['spd', 'thr', 'brk', 'str', 'gear', 'rpm', 'glatC', 'glonC', 'time', 'delta'].map((x) => `<code>${x}</code>`).join(' ')}, car data like <code>tc0</code> … <code>tc3</code>), numbers and
          <code>+ - * / ^</code>, <code>&lt; &gt; == &amp;&amp; ||</code>, <code>cond ? a : b</code>, <code>abs min max sqrt clamp</code>, <code>d(x)</code> (per second), <code>integral(x)</code>, <code>smooth(x, n)</code>, <code>lag(x, n)</code>.
          Example: trail braking = <code>brk &gt; 10 &amp;&amp; abs(str) &gt; 0.05</code>.</p>
        ${draft.map((m, k) => `<div class="wb-ed-row" data-k="${k}"><input data-f="id" value="${esc(m.id)}" placeholder="name_in_formulas" style="width:150px" maxlength="32"><input data-f="name" value="${esc(m.name || '')}" placeholder="Label" style="width:150px">
          <input data-f="expr" value="${esc(m.expr)}" placeholder="formula" class="wb-expr"><input data-f="unit" value="${esc(m.unit || '')}" placeholder="unit" style="width:70px">
          <label title="Only for ${esc(prettyName(data.combo.car))}"><input type="checkbox" data-f="car" ${m.car ? 'checked' : ''}> this car only</label><button class="small ghost" data-del aria-label="Remove">✕</button>
          ${ord.errors.get(m.id) ? `<div class="chan-reason again">${esc(ord.errors.get(m.id))}</div>` : ''}</div>`).join('')}
        <div class="row" style="margin-top:8px"><button class="small" id="mAdd">Add a channel</button><span class="spacer"></span><button class="small primary" id="mSave">Save</button></div></div>`;
      el.querySelectorAll('.wb-ed-row').forEach((row) => {
        const m = draft[+row.dataset.k];
        row.querySelectorAll('[data-f]').forEach((inp) => { inp.onchange = () => { const f = inp.dataset.f; m[f] = f === 'car' ? (inp.checked ? data.combo.car : null) : inp.value.trim(); render(); }; });
        row.querySelector('[data-del]').onclick = () => { draft.splice(+row.dataset.k, 1); render(); };
      });
      $('#mAdd').onclick = () => { draft.push({ id: `m${draft.length + 1}`, name: '', expr: '', unit: '', car: null }); render(); };
      $('#mSave').onclick = async () => {
        try { await saveLib({ sheets: own(), math: draft.filter((m) => m.id && m.expr) }); location.hash = url(); window.dispatchEvent(new HashChangeEvent('hashchange')); } catch (e) { alert(e.message); }
      };
    };
    render();
  }

  drawPanels();
  if (st.editing) drawEditor();
  const onResize = () => { clearTimeout(onResize.t); onResize.t = setTimeout(drawPanels, 200); };
  window.addEventListener('resize', onResize);
  cleanup.push(() => { window.removeEventListener('resize', onResize); for (const u of charts) u.destroy(); });
}

// for tests: the formula parser is shared
export { compile };
