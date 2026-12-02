// How the field drives it (TL7, Lap analysis page): your typical pass of each corner against the leaderboard's laps
// with telemetry (downloaded once, when you ask), as percentiles, and what the drivers faster there do differently.
// From src/benchmarks.js. No names here (decision TD4): the board's own page shows who is who.
import { esc, api, post, cName, info } from './util.js';

const fmtV = (k, v) => (v == null ? '–' : k === 'minGear' ? String(Math.round(v)) : k === 'timeMs' ? `${(v / 1000).toFixed(2)} s` : Math.round(v));
// your value placed in the field's p10..p90 span (a small bar with a tick)
function range(k, you, f) {
  if (!f || you == null) return '';
  const lo = Math.min(f.p10, f.p90), hi = Math.max(f.p10, f.p90);
  if (!(hi > lo)) return '';
  const pos = Math.max(0, Math.min(100, ((you - lo) / (hi - lo)) * 100));
  return `<span class="fb-range" title="The field from ${fmtV(k, lo)} to ${fmtV(k, hi)} (10th to 90th percentile); the tick is you"><i style="left:${pos}%"></i></span>`;
}

export async function mountField(el, combo) {
  const draw = (d, msg = '') => {
    const intro = `<h2>How the field drives it ${info('Your typical pass of each corner against the leaderboard laps of this car and track that carry telemetry (one per driver, on your game version). The bar is the field from its 10th to its 90th percentile; the tick is you. "Faster drivers" are the board laps quicker than your typical pass through that corner: what they do differently goes with being faster there, it does not prove what makes the time.', 'How this is worked out')}</h2>`;
    const button = `<button class="small" id="fbFetch" title="Downloads up to 20 board laps with telemetry, fastest first (once; they are kept as online laps)">${d?.drivers ? 'Update the field' : 'Download the field'}</button>`;
    if (!d || d.state !== 'ok') {
      el.innerHTML = `${intro}<p class="muted">${esc(d?.text || '')}</p><div class="row">${button}<span class="muted" id="fbMsg">${esc(msg)}</span></div>`;
    } else {
      el.innerHTML = `${intro}<p class="muted s" style="margin-top:0">${esc(d.text)}</p>
        <table class="fb-table"><thead><tr><th>Corner</th><th title="Share of the field slower than your typical pass here">Ahead of</th><th>Brake point</th><th>Apex speed</th><th>Exit speed</th><th>Drivers faster here</th></tr></thead><tbody>
        ${d.corners.map((c) => `<tr><td>${cName(c)}</td><td>${c.percentile != null ? `${c.percentile}% of the field` : '–'}</td>
          ${['brakePoint', 'minSpeed', 'exitSpeed'].map((k) => `<td>${range(k, c.you[k], c.field[k])}${fmtV(k, c.you[k])} <span class="muted">· field ${fmtV(k, c.field[k]?.p50)}</span></td>`).join('')}
          <td class="fb-says">${c.faster.n >= 3 ? (c.faster.says.length ? `<b>${c.faster.n}</b> drivers faster here ${esc(c.faster.says.join(', '))}.` : `<b>${c.faster.n}</b> faster; no single difference stands out.`) : '<span class="muted">Too few faster drivers to say.</span>'}</td></tr>`).join('')}
        </tbody></table><div class="row" style="margin-top:8px">${button}<span class="muted" id="fbMsg">${esc(msg)}</span></div>`;
    }
    const b = el.querySelector('#fbFetch');
    if (b) b.onclick = async () => {
      b.disabled = true; el.querySelector('#fbMsg').textContent = 'Downloading the field…';
      try { const r = await post('/api/benchmarks/fetch', combo); draw(r.view, `${r.got} of ${r.asked} board laps ready${r.failed ? `, ${r.failed} could not be read` : ''}.`); }
      catch (e) { b.disabled = false; el.querySelector('#fbMsg').textContent = e.message; }
    };
  };
  try { draw(await api(`/api/benchmarks?${new URLSearchParams(combo)}`)); } catch (e) { el.innerHTML = `<h2>How the field drives it</h2><p class="muted">${esc(e.message)}</p>`; }
}
