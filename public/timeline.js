// Session timeline (TL2, session page → Timeline): the whole session on one clock-time strip, from src/timeline.js.
// Laps as blocks (valid / invalid, session best, personal best), gaps where no lap was timed, then rows under it:
// lap time, setup changes, track temperature, tyre core and brake peaks per lap (10 Hz car data, with provenance),
// and events (notes, bookmarks, goals met, experiment stints). Click a lap to open it in Telemetry; drag over the lap
// strip to compare those laps on the Consistency page.
import { esc, api, fmt, prov, cName } from './util.js';

const PAD = 96, RIGHT = 62, W_MIN = 640;
const hm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dur = (ms) => (ms < 60e3 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60e3)} min ${Math.round((ms % 60e3) / 1000)} s`);
const mean = (a) => { const v = (a || []).filter(Number.isFinite); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };

export async function mountTimeline(el, sessionId, { onLap, comboHref } = {}) {
  el.innerHTML = '<div class="card"><span class="spinner"></span> Loading the timeline…</div>';
  let t;
  try { t = await api(`/api/timeline?session=${sessionId}`); } catch (e) { el.innerHTML = `<div class="card state-error">${esc(e.message)}</div>`; return; }
  if (!t.laps.length) { el.innerHTML = '<div class="card empty"><p class="muted">No saved laps in this session.</p></div>'; return; }
  const t0 = Math.min(t.startedAt ?? Infinity, t.laps[0].start), t1 = t.endedAt;
  const span = Math.max(1, t1 - t0);
  const W = Math.max(W_MIN, el.clientWidth - 40), inner = W - PAD - RIGHT;
  const AX = PAD + inner + 6; // axis values right of the plot
  const X = (ms) => PAD + ((ms - t0) / span) * inner;
  const carBy = new Map((t.car || []).map((c) => [c.id, c]));

  // rows: [label, height, svg body]
  const rows = [];
  // laps strip
  rows.push(['Laps', 34, `${t.gaps.map((g) => `<rect class="tl-gap" x="${X(g.from)}" y="4" width="${Math.max(1, X(g.to) - X(g.from))}" height="26"><title>${g.first ? 'Before the first timed lap' : 'Between laps'}: ${dur(g.ms)} not timed (pits, out lap or a pause)</title></rect>`).join('')}
    ${t.laps.map((l) => `<rect class="tl-lap ${l.valid ? 'ok' : 'bad'}${l.sessionBest ? ' sb' : ''}${l.pb ? ' pb' : ''}" data-lap="${l.id}" x="${X(l.start) + 0.5}" y="4" width="${Math.max(2, X(l.end) - X(l.start) - 1)}" height="26"><title>Lap ${l.n}: ${fmt(l.ms)}${l.valid ? '' : ' (invalid' + (l.offAt ? `, off at ${esc(l.offAt.label || l.offAt.name)}` : '') + ')'}${l.pb ? ' · new personal best' : l.sessionBest ? ' · session best' : ''}${l.setup ? ` · ${esc(l.setup)}` : ''}</title></rect>`).join('')}`]);
  // lap time as dots
  const valid = t.laps.filter((l) => l.valid).map((l) => l.ms);
  if (valid.length) {
    const lo = Math.min(...valid), hi = Math.max(lo + 500, Math.min(Math.max(...valid), lo * 1.07));
    const Y = (ms) => 6 + (1 - (Math.min(ms, hi) - lo) / (hi - lo)) * 48;
    rows.push(['Lap time', 60, `<text class="tl-ax" x="${AX}" y="12">${fmt(lo)}</text>${t.laps.map((l) => `<circle class="tl-dot ${l.valid ? '' : 'bad'}" cx="${X((l.start + l.end) / 2)}" cy="${Y(l.ms)}" r="${l.sessionBest ? 5 : 3.5}"><title>Lap ${l.n}: ${fmt(l.ms)}</title></circle>`).join('')}`]);
  }
  // setup changes
  rows.push(['Setup', 24, t.setups.map((s, i) => { const x0 = X(s.at), x1 = i + 1 < t.setups.length ? X(t.setups[i + 1].at) : X(t1);
    return `<rect class="tl-setup s${i % 4}" x="${x0}" y="4" width="${Math.max(2, x1 - x0)}" height="16"><title>${esc(s.name ?? 'Not recorded')}</title></rect>${x1 - x0 > 60 ? `<text class="tl-in" x="${x0 + 4}" y="16">${esc((s.name ?? 'Not recorded').slice(0, Math.floor((x1 - x0) / 7)))}</text>` : ''}`; }).join('')]);
  // series rows (one value per lap)
  const series = (label, vals, unit, provKey) => {
    const pts = t.laps.map((l, k) => [l, vals[k]]).filter(([, v]) => Number.isFinite(v));
    if (pts.length < 1) return;
    const lo = Math.min(...pts.map(([, v]) => v)), hi = Math.max(lo + 1, ...pts.map(([, v]) => v));
    const Y = (v) => 4 + (1 - (v - lo) / (hi - lo)) * 30;
    rows.push([label, 40, `<polyline class="tl-line" points="${pts.map(([l, v]) => `${X((l.start + l.end) / 2)},${Y(v)}`).join(' ')}"/>${pts.map(([l, v]) => `<circle class="tl-pt" cx="${X((l.start + l.end) / 2)}" cy="${Y(v)}" r="2.5"><title>Lap ${l.n}: ${v.toFixed(1)} ${unit}</title></circle>`).join('')}
      <text class="tl-ax" x="${AX}" y="10">${hi.toFixed(0)}</text><text class="tl-ax" x="${AX}" y="36">${lo.toFixed(0)}</text>`, provKey]);
  };
  series('Track °C', t.laps.map((l) => l.roadC), '°C', 'conditions');
  if (t.car) {
    series('Tyre core °C', t.laps.map((l) => mean(carBy.get(l.id)?.core)), '°C (average of 4)', 'tyres');
    series('Brake peak °C', t.laps.map((l) => mean(carBy.get(l.id)?.brakePeak)), '°C (average of 4)', 'brakes');
  }
  // events
  if (t.events.length) {
    const icon = { note: '✎', bookmark: '⚑', goal: '★', stint: '⇄' };
    rows.push(['Events', 26, t.events.map((e) => (e.kind === 'stint' ? `<rect class="tl-stint" x="${X(e.at)}" y="6" width="${Math.max(2, X(e.until) - X(e.at))}" height="14"><title>${esc(e.text)}</title></rect>`
      : `<text class="tl-ev" x="${Math.min(X(t1) - 6, Math.max(PAD, X(e.at)))}" y="18"><title>${esc(e.kind === 'bookmark' ? `Bookmark ${e.corner}${e.text ? `: ${e.text}` : ''}` : e.text)}</title>${icon[e.kind] || '•'}</text>`)).join('')]);
  }
  // time axis
  const ticks = []; const step = span > 3 * 3600e3 ? 1800e3 : span > 3600e3 ? 900e3 : span > 1200e3 ? 300e3 : 60e3;
  for (let a = Math.ceil(t0 / step) * step; a <= t1; a += step) ticks.push(a);
  rows.push(['', 18, ticks.map((a) => `<text class="tl-ax tl-tick" x="${X(a)}" y="12">${hm(a)}</text>`).join('')]);

  let y = 0;
  const body = rows.map(([label, h, svg, pk]) => { const g = `<g transform="translate(0,${y})"><text class="tl-label" x="0" y="${Math.min(h - 6, 18)}">${esc(label)}</text>${svg}</g>`; y += h + 6; return g; }).join('');
  const invalid = t.laps.filter((l) => !l.valid);
  const provs = Object.entries(t.provenance || {}).filter(([, s]) => s && s !== 'verified');
  el.innerHTML = `<div class="card tl-card">
    <div class="row"><h2 style="margin:0">Timeline</h2><span class="spacer"></span><span class="muted">${hm(t0)}–${hm(t1)} · ${t.laps.length} timed lap${t.laps.length === 1 ? '' : 's'}${t.gaps.length ? ` · ${t.gaps.length} untimed gap${t.gaps.length === 1 ? '' : 's'}` : ''}</span></div>
    <p class="muted" style="margin:6px 0">Click a lap to open it in Telemetry. Drag across laps to compare them. Grey gaps are time between timed laps (pits, out laps, pauses): Curb & Apex does not record what happened there.</p>
    <div class="tl-scroll"><svg class="tl-svg" width="${W}" height="${y}" role="img" aria-label="Session timeline">${body}<rect class="tl-sel" id="tlSel" y="0" height="40" width="0" x="0"/></svg></div>
    ${provs.length ? `<p class="muted" style="font-size:12px;margin:6px 0 0">${provs.map(([g, s]) => `${prov(s)} ${esc(g)}`).join(' · ')}: read the trend, not the exact values.</p>` : ''}
    ${invalid.length ? `<p style="margin:8px 0 0;font-size:13px"><b>Invalid laps:</b> ${invalid.map((l) => `lap ${l.n}${l.offAt ? ` (${cName(l.offAt)})` : ''}`).join(', ')}</p>` : ''}
    ${comboHref ? `<p style="margin:6px 0 0"><a href="${comboHref}" id="tlCompare" hidden>Compare the selected laps</a></p>` : ''}
  </div>`;
  const svg = el.querySelector('.tl-svg');
  svg.querySelectorAll('.tl-lap').forEach((r) => { r.onclick = () => onLap?.(Number(r.dataset.lap)); });
  // drag over the lap strip: the laps under it are selected for Compare (up to 3) / Consistency
  let drag = null;
  const xOf = (e) => e.clientX - svg.getBoundingClientRect().left;
  svg.addEventListener('pointerdown', (e) => { if (e.target.classList.contains('tl-lap') && !e.shiftKey) return; drag = { x0: xOf(e) }; window.addEventListener('pointerup', onUp, { once: true }); });
  svg.addEventListener('pointermove', (e) => { if (!drag) return; const x = xOf(e), sel = el.querySelector('#tlSel'); sel.setAttribute('x', Math.min(x, drag.x0)); sel.setAttribute('width', Math.abs(x - drag.x0)); });
  function onUp(e) {
    if (!drag) return;
    const a = Math.min(drag.x0, xOf(e)), b = Math.max(drag.x0, xOf(e)); drag = null;
    const picked = t.laps.filter((l) => X(l.end) >= a && X(l.start) <= b && l.valid).sort((p, q) => p.ms - q.ms).slice(0, 3).map((l) => l.id);
    const link = el.querySelector('#tlCompare');
    if (link && picked.length) { link.hidden = false; link.href = `#/compare?laps=${picked.join(',')}&ref=best`; link.textContent = `Compare ${picked.length} lap${picked.length === 1 ? '' : 's'} from the selection (fastest first)`; }
  }
}
