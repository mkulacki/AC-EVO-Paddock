// Check drive (TL1): every telemetry check in one drive. Since 2026-12 the telemetry section of the Tests page (#/tests;
// the old #/checkdrive address opens it).
// Three are measured by Paddock itself while you drive (update rate, lap timing, G readings: src/dataquality.js); the
// others need your eyes on the game (Setups → Setup recognition, src/channels.js): for each, the live values Paddock
// reads, what to compare in the game, and Matches / Doesn't match. Nothing is sent anywhere.
import { esc, api, post, prov } from './util.js';
import { aidsCheck } from './setups.js';

const W = ['FL', 'FR', 'RL', 'RR'];
const n = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const table = (rows) => `<table class="cd-vals"><thead><tr><th></th>${W.map((w) => `<th>${w}</th>`).join('')}</tr></thead><tbody>${rows.map(([l, f]) => `<tr><td>${l}</td>${W.map((_, i) => `<td>${f(i)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

// where to stand and what to look at, in the order a drive goes (pit box first, then on track)
const ORDER = ['setupProbe', 'conditions', 'tyres', 'brakes', 'suspension', 'aids', 'assists'];
// Paddock approves these by itself during the test drive (src/autoverify.js): by hand only when it reports a difference
const SELF = new Set(['setupProbe', 'conditions', 'tyres', 'brakes', 'suspension', 'aids']);
const WHERE = { setupProbe: 'In the pit box', conditions: 'In the pit box or on track', tyres: 'Standing still after a few laps', brakes: 'On track and after braking', suspension: 'On track', aids: 'On track, HUD on', assists: 'In the game\'s menus, HUD on' };

function liveValues(id, c) {
  const p = c.probe, cd = c.carData;
  if (id === 'setupProbe') return p ? table([['Pressure psi', (w) => n(p.pressures?.[w], 1)], ['Camber °', (w) => n(p.camber?.[w], 2)]])
    + `<p class="cd-line">Brake bias ${n((p.brakeBias ?? NaN) * 100, 1)} % · ride height front ${n(p.rideHeight?.[0])} mm, rear ${n(p.rideHeight?.[1])} mm</p>` : '';
  if (id === 'conditions') return p ? `<p class="cd-line">Air ${n(p.airTemp, 1)} °C · Track ${n(p.roadTemp, 1)} °C</p>` : '';
  if (id === 'tyres') return cd?.tyres ? table([['Inner / mid / outer °C', (w) => `${n(cd.tyres[w].i)} / ${n(cd.tyres[w].m)} / ${n(cd.tyres[w].o)}`], ['Core °C', (w) => n(cd.tyres[w].core)], ['Pressure psi', (w) => n(cd.tyres[w].p, 1)]]) : '';
  if (id === 'brakes') return cd?.tyres ? table([['Brake °C', (w) => n(cd.tyres[w].brake)], ['Locked now', (w) => (cd.tyres[w].lock ? '<b class="pos">yes</b>' : 'no')]]) : '';
  if (id === 'suspension') return cd?.susp ? table([['Travel mm', (w) => n(cd.susp[w], 1)]]) : '';
  if (id === 'aids' || id === 'assists') return aidsCheck(c.aids);
  return '';
}

const AUTO = [
  ['rates', 'Update rate', 'How often AC EVO updates its telemetry. Measured by itself after 30 seconds of driving.'],
  ['timing', 'Lap timing', "The game's official lap time against its running timer, and speed against distance. Measured on every lap."],
  ['g', 'G readings', "The game shows no G values, so Paddock compares them with G worked out from speed and the driven line. Measured on every lap."],
];
const AUTO_STATE = { ok: ['verified', 'Checks out'], faster: ['unverified', 'Measured'], warn: ['mismatch', 'Needs a look'], unknown: ['missing', 'Not measured yet'] };

// Draws the checks into body (a section of the Tests page, public/tests.js) and keeps them fresh every 3 s.
// onProgress({finished, total, problems}) after each draw, for the page's overall count.
export async function mountCheckDrive(body, cleanup, onProgress = () => {}) {
  body.innerHTML = '<div class="card state-loading"><span class="spinner"></span> Loading…</div>';
  let busy = false, open = new Set();
  async function draw() {
    if (busy || !body.isConnected) return;
    busy = true;
    let c, q;
    try { [c, q] = await Promise.all([api('/api/setupcheck'), api('/api/dataquality')]); } catch (e) { busy = false; body.innerHTML = `<div class="card state-error">${esc(e.message)}</div>`; return; }
    busy = false;
    if (!body.isConnected) return;
    body.querySelectorAll('details[data-id]').forEach((d) => (d.open ? open.add(d.dataset.id) : open.delete(d.dataset.id)));
    const groups = ORDER.map((id) => (c.channels || []).find((g) => g.id === id && g.confirmable)).filter(Boolean);
    const done = (g) => g.status === 'verified' || (g.status === 'mismatch' && !g.needsRecheck);
    const autoDone = AUTO.filter(([k]) => q[k]?.state && q[k].state !== 'unknown').length;
    const total = groups.length + AUTO.length, finished = groups.filter(done).length + autoDone;
    const first = groups.find((g) => !done(g));
    onProgress({ finished, total, problems: groups.filter((g) => g.status === 'mismatch' && !g.needsRecheck).length });
    body.innerHTML = `
      <div class="card"><h2 style="margin-top:0">Telemetry: measured by Paddock</h2>
        <p class="muted tst-where">${c.inSession ? 'AC EVO: on track or in the pits' : 'Start a session in AC EVO to see live values'}${c.checkContext?.game ? ` · game ${esc(c.checkContext.game)}` : ''} · ${finished} of ${total} telemetry checks done</p>
        ${AUTO.map(([k, label, what]) => { const s = q[k] || {}; const [pk, word] = AUTO_STATE[s.state] || AUTO_STATE.unknown;
          return `<div class="chan"><div class="chan-head">${s.state && s.state !== 'unknown' ? prov(pk) : ''} <b>${esc(label)}</b> <span class="muted">${esc(word)}</span></div>
            <div class="muted chan-hint">${esc(what)}</div><div class="chan-reason">${esc(s.text || '')}</div></div>`; }).join('')}</div>
      <div class="card"><h2 style="margin-top:0">Telemetry: compare with the game</h2>
        <p class="muted" style="margin-top:0">For each group: get to where it says, compare Paddock's live values with what the game shows, then say whether they match. A check counts for this game version.</p>
        ${groups.map((g) => `<details class="cd-step" data-id="${esc(g.id)}" ${open.has(g.id) || (!open.size && g === first) ? 'open' : ''}>
          <summary>${prov(g.status)} <b>${esc(g.label)}</b> <span class="muted">· ${esc(WHERE[g.id] || '')}${done(g) ? ' · done' : g.needsRecheck ? ' · check again' : ''}</span></summary>
          <div class="cd-body">${SELF.has(g.id) && !done(g) ? '<p class="tst-auto" style="margin:0 0 4px">Paddock approves this by itself during the test drive (top of the page). Compare it by hand only if Paddock reports a difference.</p>' : ''}<p class="muted chan-hint">${esc(g.check || '')}</p>
            ${g.reason && (g.record || g.needsRecheck) ? `<div class="chan-reason${g.needsRecheck ? ' again' : ''}">${esc(g.reason)}</div>` : ''}
            ${c.inSession ? liveValues(g.id, c) || '<p class="muted">No live values yet.</p>' : '<p class="muted">Live values show here while AC EVO runs a session.</p>'}
            <div class="row chan-btns">${done(g) ? `<button class="small ghost" data-group="${esc(g.id)}" data-ok="reset">Undo</button>`
              : `<button class="small" data-group="${esc(g.id)}" data-ok="1" ${g.confirmBlock ? `disabled title="${esc(g.confirmBlock)}"` : ''}>${g.needsRecheck ? 'Still matches' : 'Matches the game'}</button><button class="small ghost" data-group="${esc(g.id)}" data-ok="0">Doesn't match</button>`}</div>
            ${g.confirmBlock && !done(g) ? `<div class="chan-reason again">${esc(g.confirmBlock)}</div>` : ''}</div></details>`).join('')}
      </div>`;
    body.querySelectorAll('[data-ok]').forEach((b) => {
      b.onclick = async () => {
        b.disabled = true;
        const ok = b.dataset.ok === 'reset' ? null : b.dataset.ok === '1';
        open.delete(b.dataset.group);
        try { await post('/api/setupcheck/confirm', { group: b.dataset.group, ok }); } catch (e) { alert(e.message); }
        draw();
      };
    });
  }
  await draw();
  const timer = setInterval(draw, 3000);
  cleanup.push(() => clearInterval(timer));
}
