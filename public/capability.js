// What the car can do (TL5, Lap analysis page): grip use per corner phase against the car's own grip envelope, best
// upshift points, and the track width left at turn-in, apex and exit. From src/capability.js; all Calculated.
import { esc, api, prov, info, cName } from './util.js';

const pct = (v) => (v == null ? '–' : `${Math.round(v * 100)}%`);
const m1 = (v) => (v == null ? '–' : `${v > 0 ? '' : '−'}${Math.abs(v).toFixed(1)} m`);

function envelopeSvg(env) {
  // the envelope at three speeds as g-g outlines (left/right mirrored: the data is folded)
  const bands = env.bands.filter((b) => b.dirs.filter((d) => d.g != null).length >= 4);
  if (!bands.length) return '';
  const pick = [bands[0], bands[Math.floor(bands.length / 2)], bands[bands.length - 1]].filter((b, i, a) => a.indexOf(b) === i);
  const max = Math.max(1, ...pick.flatMap((b) => b.dirs.map((d) => d.g ?? 0))) * 1.1;
  const S = 170, C = S / 2, R = (g) => (g / max) * (C - 12);
  const col = ['var(--series-1)', 'var(--series-3)', 'var(--series-2)'];
  const poly = (b) => { const pts = []; for (const sgn of [1, -1]) { const list = sgn === 1 ? b.dirs : [...b.dirs].reverse(); for (const d of list) { if (d.g == null) continue; const a = (d.deg * Math.PI) / 180; pts.push(`${C + sgn * R(d.g) * Math.cos(a)},${C - R(d.g) * Math.sin(a)}`); } } return pts.join(' '); };
  return `<svg class="cap-env" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" role="img" aria-label="Grip envelope">
    ${[1, 2, 3].filter((g) => g < max).map((g) => `<circle cx="${C}" cy="${C}" r="${R(g)}" class="cap-ring"/><text x="${C + 3}" y="${C - R(g) + 10}" class="cap-ax">${g} g</text>`).join('')}
    <line x1="4" y1="${C}" x2="${S - 4}" y2="${C}" class="cap-ring"/><line x1="${C}" y1="4" x2="${C}" y2="${S - 4}" class="cap-ring"/>
    ${pick.map((b, i) => `<polygon points="${poly(b)}" style="fill:none;stroke:${col[i]};stroke-width:2"/>`).join('')}
    <text x="${C}" y="12" class="cap-ax" text-anchor="middle">accelerating</text><text x="${C}" y="${S - 4}" class="cap-ax" text-anchor="middle">braking</text></svg>
    <div class="cap-legend">${pick.map((b, i) => `<span><i style="background:${col[i]}"></i>${b.kmh} km/h</span>`).join('')}</div>`;
}

// TL6: the simulated lap at the car's limit, corner by corner, sorted by the time your typical pass leaves
function limitHtml(L) {
  if (L?.state !== 'ok') return `<p class="muted s">${esc(L?.text || 'No simulation for this track yet.')}</p>`;
  const s2 = (ms) => (ms != null ? `${(ms / 1000).toFixed(2)} s` : '–');
  const rows = [...L.corners].sort((a, b) => (b.gapMs ?? -1e9) - (a.gapMs ?? -1e9));
  return `<p class="cap-lead"><b>${s2(L.lapMs)}</b> <span class="muted">a lap at this car's limit (estimate)</span></p>
    <table class="cap-table"><thead><tr><th>Corner</th><th>At the limit</th><th>Your typical</th><th>Your fastest</th><th>Time left (typical)</th></tr></thead><tbody>
    ${rows.map((c, i) => `<tr><td>${cName(c)}</td><td>${s2(c.limitMs)}</td><td>${s2(c.typicalMs)}</td><td>${s2(c.bestMs)}</td><td class="${i < 3 && c.gapMs > 50 ? 'cap-room' : ''}">${s2(c.gapMs)}</td></tr>`).join('')}</tbody></table>
    <p class="muted s">${esc(L.text)} Sorted by time left; the top three are highlighted.</p>`;
}
// TL6: understeer per corner phase (steering per curve against the car's low-grip need)
function understeerHtml(list) {
  if (!list?.length) return '';
  const tip = "Steering needed for a given curve at a given grip, against what this car needs when cornering gently (under 0.6 g). 100 % = the same as at low grip; 130 % = 30 % more steering for the same curve: the front is running out of grip (understeer). Below 100 %: the rear helps the car turn (oversteer). Worked out from steering, speed and the driven line only; no slip angles.";
  return `<h3>Understeer ${info(tip, 'How this is measured')}</h3>
    <table class="cap-table"><thead><tr><th>Corner</th><th>Entry</th><th>Mid-corner</th><th>Exit</th></tr></thead><tbody>
    ${list.map((c) => `<tr><td>${cName(c)}</td>${['entry', 'mid', 'exit'].map((ph) => `<td class="${c[ph] != null && c[ph] >= 1.25 ? 'pos' : ''}">${c[ph] != null ? `${Math.round(c[ph] * 100)}%` : '–'}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <p class="muted s">Steering against the car's low-grip need (100 %). Red: 25 % or more, understeer there.</p>`;
}

export async function mountCapability(el, combo) {
  el.innerHTML = '<h2>What the car can do</h2><p class="muted"><span class="spinner"></span> Working out the car\'s grip and gears…</p>';
  let d;
  try { d = await api(`/api/capability?${new URLSearchParams(combo)}`); } catch (e) { el.innerHTML = `<h2>What the car can do</h2><p class="muted">${esc(e.message)}</p>`; return; }
  if (!el.isConnected) return;
  const g = d.grip.filter((c) => c.passes >= 3);
  // the biggest gap between the typical and the fastest pass, phase by phase
  let top = null;
  for (const c of g) for (const ph of ['entry', 'mid', 'exit']) { const t = c[ph].typical, b = c[ph].best; if (t != null && b != null && b - t > 0.03 && (!top || b - t > top.gap)) top = { c, ph, t, b, gap: b - t }; }
  const PH = { entry: 'entry', mid: 'mid-corner', exit: 'exit' };
  const bar = (v) => `<span class="cap-bar"><span style="width:${Math.min(100, Math.round((v ?? 0) * 100))}%"></span></span>`;
  const shifts = d.shift.pairs;
  const w = d.width?.corners?.filter((c) => c.passes) || [];
  el.innerHTML = `<h2>What the car can do ${prov('calculated', 'From G worked out from speed and the driven line, both checked against the game.')} ${info('The grip envelope is the most combined G this car has shown at each speed and in each direction (braking, cornering, accelerating), from your own valid laps: the 98th percentile, so a kerb strike does not set it. Grip use is how much of it a pass uses. Tyre temperature, fuel load and track surface are not modelled.', 'How this is worked out')}</h2>
    <p class="muted s" style="margin-top:0">${esc(d.notes.join(' '))}</p>
    ${!d.laps ? '<p class="muted">No valid laps of this car yet.</p>' : `
    <div class="cap-grid">
      <div>${envelopeSvg(d.envelope) || '<p class="muted s">Not enough cornering yet to draw the envelope.</p>'}</div>
      <div>
        ${top ? `<p class="cap-lead"><b>${cName(top.c)} ${PH[top.ph]}:</b> you typically use ${pct(top.t)} of this car's grip; your fastest pass used ${pct(top.b)}.</p>` : ''}
        ${g.length ? `<table class="cap-table"><thead><tr><th>Corner</th><th>Entry</th><th>Mid-corner</th><th>Exit</th><th title="Passes of this corner">n</th></tr></thead><tbody>
          ${g.map((c) => `<tr><td>${cName(c)}</td>${['entry', 'mid', 'exit'].map((ph) => `<td title="Typical ${pct(c[ph].typical)} · fastest pass ${pct(c[ph].best)}">${bar(c[ph].typical)} ${pct(c[ph].typical)} <span class="muted">/ ${pct(c[ph].best)}</span></td>`).join('')}<td class="muted">${c.passes}</td></tr>`).join('')}
        </tbody></table><p class="muted s">Typical pass / your fastest pass. Entry is 60 to 15 m before the slowest point, mid-corner ±15 m, exit 15 to 60 m after.</p>` : '<p class="muted s">Grip use per corner needs 3 or more valid laps of this car here.</p>'}
      </div>
    </div>
    <h3>Simulated car limit ${prov('calculated', "A lap simulation on the game's racing line with this car's grip envelope.")}</h3>
    ${limitHtml(d.limit)}
    ${understeerHtml(d.understeer)}
    <h3>Upshift points</h3>
    ${shifts.length ? `<table class="cap-table"><thead><tr><th>Shift</th><th>Best</th><th>You</th><th>Cost a lap</th><th></th></tr></thead><tbody>
      ${shifts.map((s) => `<tr><td>${s.from} → ${s.to}</td><td>${s.bestKmh != null ? `${Math.round(s.bestKmh)} km/h${s.bestRpm ? ` · ${s.bestRpm} rpm` : ''}` : '–'}</td>
        <td>${s.yourKmh != null ? `${Math.round(s.yourKmh)} km/h${s.yourRpm ? ` · ${s.yourRpm} rpm` : ''}` : '–'} <span class="muted">(${s.shifts})</span></td>
        <td>${s.lossMs ? `≈ ${s.lossMs} ms` : s.lossMs === 0 ? 'none' : '–'}</td><td class="muted s">${esc(s.verdict)}</td></tr>`).join('')}</tbody></table>
      <p class="muted s">Best = the lowest speed from which the next gear accelerates at least as hard, from your full-throttle acceleration in each gear (all tracks). The cost is a rough estimate.</p>`
      : '<p class="muted s">Needs full-throttle running in two neighbouring gears at the same speeds.</p>'}
    ${d.width ? `<h3>Track width left ${info(`Space between the car (half width ${d.width.halfWidth} m) and the game's track edge: at turn-in and exit to the outside edge, at the slowest point to the inside edge. Negative = beyond the edge. Typical pass.`, 'How this is measured')}</h3>
      ${w.length ? `<table class="cap-table"><thead><tr><th>Corner</th><th>Turn-in (outside)</th><th>Apex (inside)</th><th>Exit (outside)</th></tr></thead><tbody>
        ${w.map((c) => `<tr><td>${cName(c)}</td>${['turnIn', 'apex', 'exit'].map((k) => `<td class="${c[k] != null && c[k] > 0.8 ? 'cap-room' : c[k] != null && c[k] < 0 ? 'pos' : ''}">${m1(c[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>
        <p class="muted s">Highlighted: more than 0.8 m left, room to use.</p>` : '<p class="muted s">No laps of this car here yet.</p>'}` : '<p class="muted s">Track width: this track has no track model in the game data.</p>'}`}`;
}
