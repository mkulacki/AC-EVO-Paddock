// Leaderboard parts shared by the app's Leaderboards page and the website: two laps against each other corner by corner,
// a board's best sectors, and the grid of records. The website's copy is leaderboard/site/shared/ (npm run site:shared). Plain JS, no imports, no DOM.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const W = 760, SPEED_H = 170, DELTA_H = 96, MAP_W = 360, MAP_H = 280;
const CORNER_M = 120;   // a corner is the slowest point within this far either side
const CORNER_KMH = 18;  // ... and this much slower than the straight next to it
const SHOWN = 3;        // places listed
const MATTERS_S = 0.05; // less than this in a corner is not worth pointing at

const smooth = (a, w) => a.map((_, i) => { let s = 0, n = 0; for (let k = Math.max(0, i - w); k <= Math.min(a.length - 1, i + w); k++) { s += a[k]; n++; } return s / n; });
const line = (n, x, y, every = 4) => { let p = ''; for (let i = 0; i < n; i += every) p += `${p ? 'L' : 'M'}${x(i).toFixed(1)} ${y(i).toFixed(1)}`; return p; };

/**
 * Lap a against lap b (telcodec.js decodeTel: n, step, t ms, spd km/h, x, z on the same distance grid).
 * endS: how far a finishes behind b (minus: ahead); corners: each corner's {at, lossS, a, b (slowest km/h)};
 * top: the corners where most is lost (or won, when a is the faster lap). null when the laps cannot be compared.
 */
export function compareLaps(a, b) {
  const n = Math.min(a.n, b.n);
  if (n < 100 || Math.abs(a.n * a.step - b.n * b.step) > 0.01 * b.n * b.step || a.step !== b.step) return null;
  const at = (m) => Math.max(1, Math.round(m / b.step)), last = n - 1, win = at(CORNER_M);
  // the game moves the car forward in steps, so single samples jitter by a few hundredths
  const d = smooth(Array.from({ length: n }, (_, i) => (a.t[i] - b.t[i]) / 1000), at(20));
  const mins = [];
  for (let i = 1; i < last; i++) {
    const lo = Math.max(0, i - win), hi = Math.min(last, i + win);
    let slowest = true;
    for (let k = lo; k <= hi && slowest; k++) if (b.spd[k] < b.spd[i] || (b.spd[k] === b.spd[i] && k < i)) slowest = false;
    if (slowest && Math.max(...b.spd.slice(Math.max(0, i - 2 * win), i + 2 * win)) - b.spd[i] > CORNER_KMH) mins.push(i);
  }
  const corners = mins.map((m, i) => {
    const from = i ? Math.round((mins[i - 1] + m) / 2) : 0, to = i < mins.length - 1 ? Math.round((m + mins[i + 1]) / 2) : last;
    return { at: m, from, to, lossS: d[to] - d[from], a: Math.min(...a.spd.slice(from, to)), b: b.spd[m] };
  });
  const sign = d[last] < 0 ? -1 : 1;
  const top = corners.filter((c) => c.lossS * sign >= MATTERS_S).sort((x, y) => (y.lossS - x.lossS) * sign).slice(0, SHOWN);
  return { n, d, endS: d[last], corners, top, a, b };
}

const sec = (s) => `${s < 0 ? '−' : '+'}${Math.abs(s).toFixed(2)} s`;
const tone = (s) => (s > 0.15 ? 'bad' : s > MATTERS_S ? 'warn' : s < -MATTERS_S ? 'good' : 'even');

/** The comparison as HTML (classes .duel…; colours come from each page's own CSS). m: compareLaps(); names as typed. */
export function duelHtml(m, nameA, nameB) {
  const { n, d, a, b } = m, last = n - 1, X = (i) => (i / last) * W;
  const dMax = Math.max(0.1, ...d), dMin = Math.min(-0.02, ...d), dy = (v) => 6 + (1 - (v - dMin) / (dMax - dMin)) * (DELTA_H - 12);
  let vMax = 0, vMin = 999;
  for (let i = 0; i < n; i++) { vMax = Math.max(vMax, a.spd[i], b.spd[i]); vMin = Math.min(vMin, a.spd[i], b.spd[i]); }
  const vy = (v) => 22 + (1 - (v - vMin) / Math.max(1, vMax - vMin)) * (SPEED_H - 26);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, b.x[i]); x1 = Math.max(x1, b.x[i]); z0 = Math.min(z0, b.z[i]); z1 = Math.max(z1, b.z[i]); }
  const k = Math.min((MAP_W - 32) / Math.max(1, x1 - x0), (MAP_H - 32) / Math.max(1, z1 - z0));
  const mx = (i) => MAP_W / 2 + (b.x[i] - (x0 + x1) / 2) * k, mz = (i) => MAP_H / 2 + (b.z[i] - (z0 + z1) / 2) * k;
  const part = (c) => line(c.to - c.from + 1, (i) => mx(c.from + i), (i) => mz(c.from + i));
  const faster = m.endS < 0, A = esc(nameA), B = esc(nameB);
  return `<div class="duel"><div>
    <h3>${A} against ${B}</h3>
    <p>${faster ? 'Time gained' : 'Time lost'} over the lap: <b class="${faster ? 'good' : 'bad'}">${sec(m.endS)}</b></p>
    <svg viewBox="0 0 ${W} ${DELTA_H}" role="img" aria-label="${A} is ${Math.abs(m.endS).toFixed(2)} s ${faster ? 'ahead' : 'behind'} at the line">
      <line class="zero" x1="0" x2="${W}" y1="${dy(0).toFixed(1)}" y2="${dy(0).toFixed(1)}"/><path class="delta ${faster ? 'good' : 'bad'}" d="${line(n, X, (i) => dy(d[i]))}"/></svg>
    <p>Speed: <b class="a">${A}</b> and <b class="b">${B}</b></p>
    <svg viewBox="0 0 ${W} ${SPEED_H}" role="img" aria-label="Speed of both laps from start to finish">${m.top.map((c, i) => `
      <rect class="${faster ? 'good' : 'bad'}" x="${X(c.from).toFixed(1)}" width="${(X(c.to) - X(c.from)).toFixed(1)}" y="0" height="${SPEED_H}"/><text x="${((X(c.from) + X(c.to)) / 2).toFixed(1)}" y="15" text-anchor="middle">${i + 1}</text>`).join('')}
      <path class="spd b" d="${line(n, X, (i) => vy(b.spd[i]))}"/><path class="spd a" d="${line(n, X, (i) => vy(a.spd[i]))}"/></svg>
  </div><div>
    <svg class="duel-map" viewBox="0 0 ${MAP_W} ${MAP_H}" role="img" aria-label="Track map, coloured by the time ${A} loses or gains"><path class="road" d="${line(n, mx, mz)}Z"/>${m.corners.map((c) => `<path class="part ${tone(c.lossS)}" d="${part(c)}"/>`).join('')}
      ${m.top.map((c, i) => `<circle class="${faster ? 'good' : 'bad'}" cx="${mx(c.at).toFixed(1)}" cy="${mz(c.at).toFixed(1)}" r="11"/><text x="${mx(c.at).toFixed(1)}" y="${(mz(c.at) + 5).toFixed(1)}" text-anchor="middle">${i + 1}</text>`).join('')}</svg>
    ${m.top.length ? `<ol>${m.top.map((c, i) => `<li><span>${i + 1}</span><b class="${faster ? 'good' : 'bad'}">${sec(c.lossS)}</b><span>${Math.round(c.a)} km/h against ${Math.round(c.b)}</span></li>`).join('')}</ol>` : '<p>No single corner stands out.</p>'}
  </div></div>`;
}

/** The boards for laps driven with fewer aids, as the server's aids filter names them. */
export const AID_BOARDS = [['', 'All laps'], ['tcoff', 'Traction control off'], ['pro', 'PRO: all aids off'], ['pro-fixed', 'PRO: only aids the car cannot switch off']];
/** A lap's aids in a few characters ("TC 3, ABS 4"), PRO when there are none; – when they were not sent. */
export function aidsText(a) {
  if (!a) return '–';
  if (a.cls === 'pro') return 'PRO';
  const on = [['TC', a.tc], ['ABS', a.abs], ['ESC', a.esc]].filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(', ');
  return on || 'TC, ABS off';
}

/** The best time of each sector on a board and who drove it, and the lap they add up to; null when the laps have different sectors. */
export function bestSectors(rows) {
  const n = rows[0]?.sectors?.length;
  if (!n || rows.some((r) => r.sectors?.length !== n)) return null;
  const best = Array.from({ length: n }, (_, k) => { const r = rows.reduce((x, y) => (y.sectors[k] < x.sectors[k] ? y : x)); return { ms: r.sectors[k], name: r.name, driver: r.driver }; });
  return { best, ms: best.reduce((s, b) => s + b.ms, 0) };
}

/** Records as a grid, cars down and tracks across (the server's /v1/records). cell(r): what stands in a cell; name(s): how a car or track is written. */
export function recordsGrid(list, cell, name = (s) => s) {
  const by = (k, label) => [...new Map(list.map((r) => [k(r), label(r)]))].sort((a, b) => a[1].localeCompare(b[1]));
  const tracks = by((r) => `${r.trackKey}|${r.layoutKey}`, (r) => `${name(r.track)} ${r.layout ? name(r.layout) : ''}`.trim()), cars = by((r) => r.carKey, (r) => name(r.car));
  const at = new Map(list.map((r) => [`${r.trackKey}|${r.layoutKey}|${r.carKey}`, r]));
  return `<div class="rec-grid" tabindex="0" role="region" aria-label="Records by car and track"><table><thead><tr><th>Car</th>${tracks.map(([, n]) => `<th scope="col">${esc(n)}</th>`).join('')}</tr></thead>
    <tbody>${cars.map(([c, n]) => `<tr><th scope="row">${esc(n)}</th>${tracks.map(([t]) => { const r = at.get(`${t}|${c}`); return `<td>${r ? cell(r) : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
}
