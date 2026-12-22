// Error map (#/errors?combo=): where laps of one track + car go wrong, and how those laps differ from the clean ones.
import { $, esc, api, post, prettyName, cName, emptyHtml } from './util.js';
import { trackMap, spotterHint } from './trackmap.js';

const m = (v, after) => (v == null ? '–' : after ? (v < 0 ? `${-v} m before the apex` : `${v} m after the apex`) : `${v} m before the apex`);

/** What stands out on the laps with an error, in one sentence ('' when the differences are too small to mean anything). */
export function difference(bad, clean) {
  if (!bad || !clean || bad.n < 2 || clean.n < 2) return '';
  const out = [], dv = Math.round(bad.minKmh - clean.minKmh), db = bad.brakeM - clean.brakeM, df = bad.fullM - clean.fullM;
  if (Math.abs(dv) >= 2) out.push(`carry ${Math.abs(dv)} km/h ${dv > 0 ? 'more' : 'less'} through the corner`);
  if (bad.brakeM != null && clean.brakeM != null && Math.abs(db) >= 8) out.push(`brake ${Math.abs(db)} m ${db < 0 ? 'later' : 'earlier'}`);
  if (bad.fullM != null && clean.fullM != null && Math.abs(df) >= 10) out.push(`are back on full throttle ${Math.abs(df)} m ${df > 0 ? 'later' : 'earlier'}`);
  return out.length ? `On the laps that went wrong you ${out.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : '';
}

export async function viewErrors(view, params) {
  const key = params.get('combo') || '', [track, layout = '', car] = key.split('|');
  if (!track || !car) { view.innerHTML = emptyHtml('Pick a track and car', 'Open the error map from a track and car on Sessions.', '<a href="#/"><button>Sessions</button></a>'); return; }
  let data = await api(`/api/errormap?${new URLSearchParams({ track, layout, car })}`);
  const head = `<div class="cmp-head"><div><h1>Error map at ${esc(prettyName(track))} <span class="muted">${esc(prettyName(layout))}</span></h1><div class="secondary">${esc(prettyName(car))} · ${data.laps} lap${data.laps === 1 ? '' : 's'}</div></div></div>`;
  const n = data.errors.length;
  if (!n || !data.map.line) {
    view.innerHTML = head + emptyHtml(n ? 'No map for this track yet' : 'No errors here', n ? 'Drive one valid lap here, so Curb & Apex knows the shape of the track.' : 'No lap here became invalid or ended in a crash. When one does, this page shows where.');
    return;
  }
  const label = (c) => c.label || c.name;
  let sel = [...data.corners].sort((a, b) => b.errors - a.errors)[0]?.name;
  view.innerHTML = '<div></div>'; // redrawn on its own: the bar app.js puts above the page stays
  const page = view.firstElementChild;
  const draw = () => {
    const { P, svg, text } = trackMap(data.map);
    const rank = data.corners.filter((c) => c.errors).sort((a, b) => b.errors - a.errors);
    const dots = data.errors.map((e) => { const [x, y] = P(e.x, e.z); return `<circle class="tm-err ${e.kind}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5"><title>${e.kind === 'stop' ? 'Spin or crash' : 'Track limits'}, ${e.kmh} km/h${e.lapId ? '' : ' (lap not finished)'}</title></circle>`; }).join('');
    const names = rank.map((c) => { // the label sits by the corner's errors
      const es = data.errors.filter((e) => e.corner === c.name), x = es.reduce((s, e) => s + e.x, 0) / es.length, z = es.reduce((s, e) => s + e.z, 0) / es.length, [a, b] = P(x, z);
      return `<circle class="tm-heat" cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="${Math.min(50, 14 + 40 * (c.errors / n))}"/>${text(x, z, `${label(c)} · ${c.errors}×`, c.name === sel ? 'on' : '', 40)}`;
    }).join('');
    const c = data.corners.find((x) => x.name === sel), lap = [...data.errors].filter((e) => e.corner === sel && e.lapId).sort((a, b) => b.at - a.at)[0];
    const row = (k, f) => `<tr><td>${k}</td><td>${c.bad ? f(c.bad) : '–'}</td><td>${c.clean ? f(c.clean) : '–'}</td></tr>`;
    const diff = c && difference(c.bad, c.clean);
    page.innerHTML = `${head}<div class="track-detail">
      <div class="card">${svg(names + dots, `Track map with ${n} errors: ${rank.map((r) => `${label(r)} ${r.errors}`).join(', ')}`)}
        <p class="muted" style="margin:8px 0 0"><span class="tm-key limits"></span>track limits <span class="tm-key stop"></span>spin or crash. The bigger the circle, the more often.</p></div>
      <div><div class="card"><h2>Where your laps go wrong</h2>
          ${rank.map((r) => `<button class="err-row ${r.name === sel ? 'on' : ''}" data-corner="${esc(r.name)}" aria-pressed="${r.name === sel}"><span><b>${cName(r)}</b></span><span class="muted">${r.errors} of ${n}</span><i style="width:${(r.errors / n) * 100}%"></i></button>`).join('')}
          <p class="muted" style="margin:10px 0 0">${data.invalid} of ${data.laps} saved laps are invalid.${data.unplaced ? ` For ${data.unplaced} of them the place is not known.` : ''}${data.cut ? ` ${data.cut} more error${data.cut === 1 ? '' : 's'} from laps you did not finish.` : ''}</p></div>
        ${c ? `<div class="card"><h2>${esc(label(c))}: laps that went wrong against clean ones</h2>
          ${c.bad ? `<table><thead><tr><th></th><th>Went wrong (${c.bad.n})</th><th>Clean (${c.clean?.n ?? 0})</th></tr></thead><tbody>
            ${row('Braking starts', (s) => m(s.brakeM))}${row('Slowest speed', (s) => (s.minKmh == null ? '–' : `${Math.round(s.minKmh)} km/h`))}${row('Full throttle', (s) => m(s.fullM, true))}</tbody></table>
            <p style="margin:12px 0 0">${diff || (c.bad.n < 2 ? 'One lap is too few to say why. The numbers are there to compare.' : 'No clear difference in braking, speed or throttle.')}</p>`
            : `<p class="muted" style="margin:0">${data.bestId ? 'Only laps you did not finish went wrong here, so there is nothing to compare.' : 'Needs a valid lap here to compare with.'}</p>`}
          <div class="row" style="margin-top:14px">${lap && data.bestId ? `<a href="#/compare?laps=${lap.lapId}&ref=best&c=${encodeURIComponent(sel)}"><button class="primary">Show on lap</button></a>` : ''}
            <button id="errWarn" aria-pressed="${c.warn}" title="A low tone about four seconds before you brake for this corner">${c.warn ? 'Stop warning me here' : 'Warn me here'}</button></div>
          ${c.warn ? spotterHint(data.spotterOn) : ''}<p class="error" id="errMsg" hidden></p></div>` : ''}</div></div>`;
    view.querySelectorAll('[data-corner]').forEach((b) => { b.onclick = () => { sel = b.dataset.corner; draw(); view.querySelector(`[data-corner="${CSS.escape(sel)}"]`)?.focus(); }; });
    if ($('#errWarn')) $('#errWarn').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try { data = await post('/api/errormap', { track, layout, car, corner: sel, on: !c.warn }); draw(); $('#errWarn')?.focus(); }
      catch (err) { $('#errWarn').disabled = false; $('#errMsg').hidden = false; $('#errMsg').textContent = err.message; }
    };
  };
  draw();
}
