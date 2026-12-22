// Track guide (#/guide?track=&layout=&car=): braking, gears and speeds for a track + car without laps yet (src/guide.js).
import { $, esc, api, post, prettyName, emptyHtml } from './util.js';
import { trackMap, spotterHint } from './trackmap.js';

const time = (ms) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}`;

export async function viewGuide(view, params) {
  const track = params.get('track') || '', layout = params.get('layout') || '';
  let d = await api(`/api/guide?${new URLSearchParams({ track, layout, car: params.get('car') || '' })}`);
  const go = (car) => { location.hash = `#/guide?${new URLSearchParams({ track, layout, car })}`; };
  view.innerHTML = '<div></div>';
  const page = view.firstElementChild;
  const draw = () => {
    const name = (z) => z.names.join('–');
    const head = `<div class="cmp-head"><div><h1>Track guide: ${esc(d.trackName)} <span class="muted">${esc(d.layoutName)}</span></h1>
        <div class="secondary">${d.state === 'ok' ? `Calculated from your ${d.laps} valid lap${d.laps === 1 ? '' : 's'} with this car on ${d.tracks === 1 ? 'another track' : `${d.tracks} other tracks`}` : 'For a track you have not driven yet'}</div></div><span class="spacer"></span>
      ${d.cars.length ? `<label class="row">Car <select id="gCar">${d.cars.map((c) => `<option value="${esc(c.car)}" ${c.car === d.car ? 'selected' : ''}>${esc(prettyName(c.car))}</option>`).join('')}</select></label>` : ''}</div>`;
    if (d.state !== 'ok') {
      page.innerHTML = head + emptyHtml('No guide yet', esc(d.text), '<a href="#/race"><button>Set up a session</button></a>');
    } else {
      const { svg, part, text } = trackMap(d.map), n = d.map.line.x.length, step = d.L / n, back = (z, m) => (z.at - Math.round(m / step) + n) % n;
      const marks = d.corners.map((z) => (z.kind === 'brake' ? part(back(z, z.earlyM), back(z, z.brakeM), 'tm-early') + part(back(z, z.brakeM), z.at, 'tm-brake') : z.kind === 'lift' ? part(back(z, z.brakeM), z.at, 'tm-early') : '')
        + text(d.map.line.x[z.at], d.map.line.z[z.at], name(z), 'on')).join('');
      const exits = d.corners.filter((z) => z.exit), brake = (z) => (z.kind === 'flat' ? '<span class="muted">no braking of its own</span>' : z.kind === 'lift' ? `lift ${z.earlyM} m before` : `<b class="tm-warn">${z.earlyM} m</b> <span class="muted">then ${z.brakeM} m</span>`);
      page.innerHTML = `${head}<div class="track-detail">
        <div class="card">${svg(marks, 'Track map with the calculated braking zones')}
          <p class="muted" style="margin:8px 0 0"><span class="tm-key early"></span>start braking here on your first laps <span class="tm-key brake"></span>calculated braking zone</p></div>
        <div><div class="card stat"><span class="k">First target</span><span class="v">about ${time(d.lapMs)}</span>
            <span class="muted">An estimate. It can be off by about 6%, or ${Math.round(d.lapMs * 0.06 / 1000)} seconds.</span></div>
          <div class="card"><h2>Your first 10 laps</h2><ol class="g-steps">
              <li><b>Laps 1–3:</b> brake at the early (yellow) marks. Just learn which way it goes.</li>
              ${exits.length ? `<li><b>Laps 4–7:</b> work on ${exits.map((z) => esc(name(z))).join(', ')}. A good exit there pays off on the longest full-throttle stretches.</li>` : ''}
              <li><b>Laps 8–10:</b> move your braking towards the red zones, a little each lap.</li></ol>
            ${d.driven ? `<p class="muted">You have ${d.driven} valid lap${d.driven === 1 ? '' : 's'} here already, so the HUD and the spotter use your best lap instead of these marks.</p>`
              : `<p class="muted">With the guide on, the HUD and the spotter count down to the early marks. After your first valid lap they switch to your best lap by themselves.${d.placed ? '' : ' The game does not say where this lap starts, so the marks appear once your first timed lap has begun.'}</p>
                <button id="gOn" class="${d.active ? '' : 'primary'}" aria-pressed="${d.active}">${d.active ? 'Stop using the guide' : 'Drive with guide'}</button>${d.active ? `<p style="margin:10px 0 0">The guide is on for this track and car.</p>${spotterHint(d.spotterOn)}` : ''}`}
            <p class="error" id="gMsg" hidden></p></div></div></div>
        <div class="card"><h2>Corner by corner</h2><div style="overflow:auto"><table><thead><tr><th>Corner</th><th>Brake before the slowest point</th><th>Gear</th><th>Slowest speed</th><th>Until the next braking</th></tr></thead><tbody>
          ${d.corners.map((z) => `<tr><td><b>${esc(name(z))}</b> <span class="muted">${esc(z.dir || '')}</span></td><td>${brake(z)}</td><td>${z.gear ?? '–'}</td><td>${z.minKmh[0]}–${z.minKmh[1]} km/h</td><td>${z.runM} m${z.exit ? ' <span class="badge accent">Exit matters</span>' : ''}</td></tr>`).join('')}</tbody></table></div>
          <p class="muted" style="margin:10px 0 0">These are estimates, not exact braking points. In a check on real laps, half of the calculated points were more than 23 m off; the early marks were early enough in 9 of 10 corners.</p></div>`;
    }
    if ($('#gCar')) $('#gCar').onchange = (e) => go(e.target.value);
    if ($('#gOn')) $('#gOn').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try { d = await post('/api/guide', { track, layout, car: d.car, on: !d.active }); draw(); $('#gOn')?.focus(); }
      catch (err) { $('#gOn').disabled = false; $('#gMsg').hidden = false; $('#gMsg').textContent = err.message; }
    };
  };
  draw();
}
