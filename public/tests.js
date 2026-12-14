// Test & approve (#/tests): what to check in AC EVO that Paddock's features really work there, in the order a drive goes.
// At the top the guided test drive (mountTestDrive, src/testdrive.js): Paddock approves by itself what it can compare
// with the game's own data (src/autoverify.js); what is left waits for the driver ('Needs you', or the tablet dash).
// The list of tests comes from the server (src/testlist.js), so the tablet dash shows the same ones.
// Each test says what to do and what you should see; you answer Works / Doesn't work / Skip, with an optional note.
// Answers are kept in data\ingame-tests.json with the game, Paddock and HUD version they were given on
// (src/ingametests.js): after a game update (or a HUD update, for HUD tests) a test asks to be checked again.
// The telemetry readings (the former Check drive page, public/checkdrive.js) are one section of this page.
// "Copy results" gives a plain-text list for a bug report. Nothing is sent anywhere.
import { esc, api, post, fmt } from './util.js';
import { mountCheckDrive } from './checkdrive.js';

let GROUPS = [], ALL = []; // from /api/ingametests (src/testlist.js)
const useGroups = (d) => { if (d?.groups) { GROUPS = d.groups; ALL = GROUPS.flatMap((g) => (g.tests || []).map((t) => ({ ...t, group: g }))); } };
const WORD = { works: 'Works', broken: "Doesn't work", skipped: 'Skipped', todo: 'Not checked', again: 'Check again' };
const FILTER = 'tests.filter';

/** 'todo' | 'again' | the answer's state. Stale: given on another game version, or (HUD tests) another HUD version. */
function stateOf(t, r, ctx) {
  if (!r) return 'todo';
  if (r.state !== 'skipped' && ((ctx.game && r.game && r.game !== ctx.game) || (t.hud && ctx.hud && r.hud && r.hud !== ctx.hud))) return 'again';
  return r.state;
}
const when = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function testHtml(t, r, ctx, open) {
  const s = stateOf(t, r, ctx);
  const tags = [r?.by === 'paddock' && s === 'works' ? '<span class="tst-tag auto" title="Paddock checked this by itself">By Paddock</span>' : '', t.never ? '<span class="tst-tag never" title="Nobody has checked this in AC EVO yet">Never tested</span>' : '',
    t.optional ? '<span class="tst-tag">Optional</span>' : ''].join('');
  return `<details class="cd-step tst" data-test="${esc(t.id)}" data-state="${s}" ${open ? 'open' : ''}>
    <summary><span class="tst-badge ${s}">${WORD[s]}</span> <b>${esc(t.title)}</b> ${tags}</summary>
    <div class="cd-body tst-body">
      ${t.auto ? `<p class="tst-auto">${esc(t.auto)}</p>` : ''}
      ${t.needs ? `<p class="tst-needs"><b>Needs:</b> ${esc(t.needs)}</p>` : ''}
      <div class="tst-cols"><div><div class="tst-k">Do this</div><ol>${t.do.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>
        <div><div class="tst-k">You should see</div><p>${esc(t.see)}</p></div></div>
      ${r ? `<p class="muted tst-last">${WORD[r.state]}${r.by === 'paddock' ? ' (checked by Paddock)' : ''} · ${r.by === 'paddock' && r.note ? `${esc(r.note)} · ` : ''}${esc(when(r.at))}${r.game ? ` · AC EVO ${esc(r.game)}` : ''}${r.paddock ? ` · Paddock ${esc(r.paddock)}` : ''}${t.hud && r.hud ? ` · HUD ${esc(r.hud)}` : ''}${s === 'again' ? ' · <b>updated since: check again</b>' : ''}</p>` : ''}
      <input class="tst-note" type="text" maxlength="500" placeholder="Note (optional): what happened, which car and track…" value="${esc(r?.note || '')}" aria-label="Note for ${esc(t.title)}">
      <div class="row chan-btns">
        <button class="small" data-ans="works">Works</button>
        <button class="small danger-ghost" data-ans="broken">Doesn't work</button>
        <button class="small ghost" data-ans="skipped">Skip</button>
        ${r ? '<span class="spacer"></span><button class="small ghost" data-ans="reset" title="Forget this answer">Undo</button>' : ''}
      </div></div></details>`;
}

function resultsText(d, cd) {
  const lines = [`AC EVO Paddock in-game tests · Paddock ${d.paddock || '?'} · AC EVO ${d.game || 'version not known'} · HUD ${d.hud || 'not installed'}`];
  const by = { works: [], broken: [], skipped: [], again: [], todo: [] };
  for (const t of ALL) by[stateOf(t, d.results[t.id], d)].push(t);
  lines.push(`Works ${by.works.length} · Doesn't work ${by.broken.length} · Skipped ${by.skipped.length} · Check again ${by.again.length} · Not checked ${by.todo.length}`);
  if (cd) lines.push(`Telemetry readings: ${cd.finished} of ${cd.total} checked${cd.problems ? `, ${cd.problems} not matching the game` : ''}`);
  for (const k of ['broken', 'works', 'again', 'skipped', 'todo']) {
    if (!by[k].length) continue;
    lines.push('', `${WORD[k]}:`);
    for (const t of by[k]) { const n = d.results[t.id]?.note; lines.push(`- ${t.group.title}: ${t.title}${n ? ` (${n})` : ''}`); }
  }
  return lines.join('\n');
}

// ---- the guided test drive (src/testdrive.js): one car and track, the "Paddock test" setup, a few laps. Paddock
// approves what it can compare with the game's own data as you go; each step ticks itself.
const LOG_GROUPS = ['tyres', 'brakes', 'suspension', 'slip', 'conditions', 'aids'];
const SHORT = { setupProbe: 'Pit-box readings', conditions: 'Air and track temperature', tyres: 'Tyres', brakes: 'Brakes', suspension: 'Suspension',
  slip: 'Slip', aids: 'TC and ABS levels', gforce: 'G', assists: 'Assists' };
const ICON = { done: '✓', now: '▸', wait: '', warn: '!' };
const comboText = (c) => `${c.car} · ${c.track}${c.layout ? ` ${c.layout}` : ''}`;

function mountTestDrive(el, cleanup, { onFilter }) {
  let td = null, busy = false, changing = false, last = '', msg = '';
  async function load(refresh = false) {
    if (busy || !el.isConnected) return;
    busy = true;
    try { td = await api(`/api/testdrive${refresh ? '?refresh=1' : ''}`); } catch (e) { busy = false; el.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    busy = false;
    draw();
  }
  function draw() {
    if (!td || !el.isConnected) return;
    const html = render();
    if (html === last) return; // nothing new: the picker keeps its choice
    last = html;
    el.innerHTML = html;
  }
  const step = (state, title, body = '') => `<li class="td-step ${state}"><span class="td-ic" aria-hidden="true">${ICON[state]}</span><div><b>${title}</b>${body ? `<div class="td-body">${body}</div>` : ''}</div></li>`;
  function render() {
    const ch = Object.fromEntries((td.channels || []).map((c) => [c.id, c]));
    const ok = (id) => ch[id]?.status === 'verified';
    const how = (id) => (ch[id]?.auto ? 'approved by Paddock' : 'approved by you');
    const dr = td.drive, s = td.session;
    const same = !!(dr && s && s.car === dr.car && s.track === dr.track && (s.layout || '') === (dr.layout || ''));
    const want = dr?.telemetryLaps || 5, laps = same ? s.laps : 0;
    const logDone = LOG_GROUPS.every(ok);

    // 1 prepare
    let one;
    if (dr && !changing) {
      one = step('done', `“${esc(dr.setup)}” is ready for ${esc(comboText(dr))}`,
        `The game default setup with the game's own telemetry log on (${esc(String(dr.telemetryLaps ?? '?'))} laps). <button class="small ghost" data-td="change">Another car or track</button>`);
    } else if (!td.combos.length) {
      one = step('now', 'Pick a car and a track', 'Drive one session with any car first: Paddock offers the cars and tracks you have driven.');
    } else {
      one = step('now', 'Pick the car and track to test with', `<div class="row" style="flex-wrap:wrap;margin-top:6px"><select id="tdCombo" aria-label="Car and track">${td.combos.map((c, i) => `<option value="${i}"${c.ready ? '' : ' disabled'}>${esc(comboText(c))}${c.ready ? '' : ' (not in the game files)'}</option>`).join('')}</select>
        <button class="go" data-td="prepare">Prepare</button>${dr ? '<button class="small ghost" data-td="keep">Keep the current one</button>' : ''}</div>
        <p class="muted" style="margin:6px 0 0">Paddock saves a setup called “${esc(td.setupName)}” for it: the game default with the game's own telemetry log switched on, so the game records the laps you drive and Paddock can compare its readings with the game's.${td.running ? ' <b>AC EVO is running:</b> if the setup is missing from the game\'s list, leave the session and come back.' : ''}</p>`);
    }
    const ready = dr && !changing;
    // 2 start the session
    const two = !ready ? step('wait', 'Start a practice session')
      : same ? step('done', `You are driving ${esc(comboText(dr))}`)
        : step('now', `Start a practice with ${esc(comboText(dr))}`, `<button class="small" data-td="race">Open it in Race</button>${s ? ` <span class="muted">Now driving ${esc(comboText(s))}: Paddock needs the car and track above.</span>` : ''}`);
    // 3 load the setup in the pit box
    const ev = td.setup?.evidence;
    const three = !ready ? step('wait', `Load “${esc(td.setupName)}” in the pit box`)
      : ok('setupProbe') ? step('done', `Pit-box readings ${how('setupProbe')}`, esc(ch.setupProbe.reason))
        : !same ? step('wait', `Load “${esc(dr.setup)}” in the pit box`)
          : step(td.setup?.name === dr.setup && ev && !ev.ok ? 'warn' : 'now', `In the pit box, open the setup screen and load “${esc(dr.setup)}”`,
            `Stand still for a few seconds. ${ev ? `<span class="muted">${esc(ev.why)}</span>` : ''}`);
    // 4 drive the laps
    const g = ch.gforce;
    const fourState = !ready ? 'wait' : logDone || (same && laps >= want) ? 'done' : same ? 'now' : 'wait';
    const four = fourState === 'wait' ? step('wait', `Drive ${want} laps`)
      : step(fourState, `Drive ${want} laps${same ? ` (${laps} so far)` : ''}`,
        `Lap timing and G are checked on every lap${g ? `: G ${g.status === 'verified' ? 'checks out' : 'not checked yet (it needs 10 laps of this game version)'}` : ''}.`);
    // 5 leave the session: the game's log
    const m = td.motec || {};
    const chip = (id) => {
      const v = m.verdicts?.[id] || {};
      if (ok(id)) return `<span class="td-chip done" title="${esc(ch[id].reason)}">✓ ${SHORT[id]}</span>`;
      if (v.fail) return `<span class="td-chip warn" title="${esc(v.issues.join('\n'))}">! ${SHORT[id]}</span>`;
      if (v.pass) return `<span class="td-chip">${SHORT[id]} ${v.pass} of ${td.minLaps} laps</span>`;
      return `<span class="td-chip">${SHORT[id]}</span>`;
    };
    const issues = LOG_GROUPS.filter((id) => !ok(id) && m.verdicts?.[id]?.fail).map((id) => `<li><b>${SHORT[id]}</b>: ${esc(m.verdicts[id].issues.join('; '))}</li>`).join('');
    const seen = LOG_GROUPS.some((id) => m.verdicts?.[id]?.pass || m.verdicts?.[id]?.fail);
    const five = step(logDone ? 'done' : ready && ((same && laps >= want) || (!s && seen)) ? 'now' : 'wait', 'Leave the session: Paddock reads the game\'s own log',
      `<div class="td-chips">${LOG_GROUPS.map(chip).join('')}</div>
      ${issues ? `<p style="margin:6px 0 2px">These differ from the game's log, so they wait for you (Telemetry readings below):</p><ul class="td-issues">${issues}</ul>` : ''}
      <div class="row" style="margin-top:6px"><button class="small ghost" data-td="refresh">Read the game's log now</button><span class="muted">${m.error ? esc(m.error) : m.logs ? `${m.logs} log${m.logs === 1 ? '' : 's'} with laps` : m.found ? `${m.found} log${m.found === 1 ? '' : 's'}, none with laps yet` : 'No log from the game yet'}${m.checked ? ` · read ${esc(new Date(m.checked).toLocaleTimeString())}` : ''}</span></div>`);
    // 6 what needs the driver
    const six = step('now', 'What is left needs your eyes', `Answer it below, or on the tablet dash's <b>Tests</b> screen while you sit in the car. <button class="small" data-td="needs">Show only what needs me</button>`);
    return `<div class="row"><h2 style="margin:0">Test drive</h2><span class="muted">· about 10 minutes, most of it approves itself</span></div>
      ${msg ? `<p class="error">${esc(msg)}</p>` : ''}<ol class="td-steps">${one}${two}${three}${four}${five}${six}</ol>`;
  }
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-td]');
    if (!b) return;
    const a = b.dataset.td;
    msg = '';
    if (a === 'change') { changing = true; last = ''; draw(); return; }
    if (a === 'keep') { changing = false; last = ''; draw(); return; }
    if (a === 'needs') { onFilter('open'); return; }
    if (a === 'refresh') { b.disabled = true; await load(true); return; }
    if (a === 'prepare') {
      const c = td.combos[Number(el.querySelector('#tdCombo')?.value)];
      if (!c) return;
      b.disabled = true;
      try { td = await post('/api/testdrive', { action: 'prepare', car: c.car, track: c.track, layout: c.layout }); changing = false; } catch (err) { msg = `Not prepared: ${err.message}`; }
      last = ''; draw(); return;
    }
    if (a === 'race') {
      const dr = td.drive;
      try {
        const r = await api(`/api/race/resolve?${new URLSearchParams({ track: dr.track, layout: dr.layout, car: dr.car })}`);
        if (!r.track) { msg = `${dr.track} is not in your game's track list.`; last = ''; draw(); return; }
        const to = new URLSearchParams({ track: r.track.id, layout: r.track.layout });
        if (r.car) to.set('car', r.car.id);
        location.hash = `#/race?${to}`;
      } catch (err) { msg = `Could not open the Race tab: ${err.message}`; last = ''; draw(); }
    }
  });
  load();
  const timer = setInterval(() => load(), 3000);
  cleanup.push(() => clearInterval(timer));
}

export async function viewTests(view, cleanup) {
  let d = await api('/api/ingametests');
  useGroups(d);
  let filter = 'all';
  try { filter = localStorage.getItem(FILTER) || 'all'; } catch { /* private mode */ }
  let cd = null; // telemetry progress, from the check drive section
  view.innerHTML = `<div class="race-head"><div><h1>Test &amp; approve</h1><div class="sub">What to check in AC EVO, in the order a drive goes. Paddock approves by itself whatever it can compare with the game's own data; the rest waits for you, here or on the tablet dash. Each answer is kept with the game version it was given on, so after an update you see what to check again.</div></div></div>
    <section class="card tst-drive" id="tstDrive"><div class="state-loading"><span class="spinner"></span> Loading…</div></section>
    <div class="card cd-progress" id="tstTop"></div>
    <div id="tstGroups"></div>`;
  const top = view.querySelector('#tstTop'), groupsEl = view.querySelector('#tstGroups');
  let firstOpen = true;

  function drawTop() {
    const counts = { works: 0, broken: 0, skipped: 0, again: 0, todo: 0 };
    for (const t of ALL) counts[stateOf(t, d.results[t.id], d)]++;
    const total = ALL.length + (cd?.total || 0), done = counts.works + counts.broken + counts.skipped + (cd?.finished || 0);
    const problems = counts.broken + (cd?.problems || 0);
    top.innerHTML = `<div class="row" style="flex-wrap:wrap"><b>${done} of ${total} checked</b>
        ${problems ? `<span class="tst-badge broken">${problems} not working</span>` : ''}${counts.again ? `<span class="tst-badge again">${counts.again} to check again</span>` : ''}
        <span class="spacer"></span>
        <span class="muted">AC EVO ${d.game ? esc(d.game) : '<i>version not known yet</i>'}${d.running ? ' (running)' : ''} · Paddock ${esc(d.paddock)} · HUD ${d.hud ? esc(d.hud) : 'not installed'}</span></div>
      <div class="cd-bar" role="progressbar" aria-label="Tests checked" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><span style="width:${total ? Math.round((done / total) * 100) : 0}%"></span></div>
      <div class="row tst-tools"><span class="seg" role="group" aria-label="Show">${[['all', 'All'], ['open', 'Needs you'], ['broken', 'Not working']].map(([k, l]) => `<button type="button" class="${filter === k ? 'on' : ''}" data-filter="${k}">${l}</button>`).join('')}</span>
        <span class="spacer"></span><span class="muted" id="tstCopied" role="status"></span><button class="small ghost" id="tstCopy" title="A plain-text list of every test and its answer, for a bug report">Copy results</button></div>`;
  }

  function drawGroups() {
    const openNow = new Set([...groupsEl.querySelectorAll('details[data-test][open]')].map((x) => x.dataset.test));
    // Needs you: not answered (or to check again), leaving out what Paddock answers by itself
    const mine = (t) => !(t.auto && (!d.results[t.id] || d.results[t.id].by === 'paddock'));
    const show = (t) => { const s = stateOf(t, d.results[t.id], d); return filter === 'all' || (filter === 'open' ? (s === 'todo' || s === 'again') && mine(t) : s === 'broken'); };
    // the first test still to check opens by itself on the first draw
    const first = firstOpen ? ALL.find((t) => ['todo', 'again'].includes(stateOf(t, d.results[t.id], d))) : null;
    firstOpen = false;
    const keepTelemetry = groupsEl.querySelector('#tstTelemetry'), keepMotec = groupsEl.querySelector('#tstMotec');
    groupsEl.querySelectorAll('[data-group]').forEach((x) => x.remove());
    let html = '';
    for (const g of GROUPS) {
      if (g.telemetry) { html += '<div data-group="telemetry" data-slot></div>'; continue; }
      const list = g.tests.filter(show);
      if (!list.length) continue;
      const doneN = g.tests.filter((t) => ['works', 'broken', 'skipped'].includes(stateOf(t, d.results[t.id], d))).length;
      html += `<section class="card tst-group" data-group="${g.id}"><div class="row"><h2 style="margin:0">${esc(g.title)}</h2><span class="muted">· ${esc(g.where)}</span><span class="spacer"></span><span class="muted">${doneN} of ${g.tests.length}</span></div>
        ${list.map((t) => testHtml(t, d.results[t.id], d, openNow.has(t.id) || t === first)).join('')}</section>`;
    }
    groupsEl.insertAdjacentHTML('beforeend', html || '');
    // the telemetry section is drawn once and moved into its slot, so its live values and open steps survive redraws
    const slot = groupsEl.querySelector('[data-slot]');
    const tel = keepTelemetry || Object.assign(document.createElement('div'), { id: 'tstTelemetry' });
    slot.replaceWith(tel);
    tel.dataset.group = 'telemetry';
    tel.hidden = filter !== 'all' && !(filter === 'broken' && cd?.problems) && !(filter === 'open' && cd && cd.finished < cd.total);
    if (!keepTelemetry) mountCheckDrive(tel, cleanup, (p) => { const changed = !cd || p.finished !== cd.finished || p.total !== cd.total || p.problems !== cd.problems; cd = p; if (changed) drawTop(); });
    // the game's own MoTeC logs, right after the telemetry readings they back up (drawn once, like them)
    let mo = keepMotec;
    if (!mo) { mo = document.createElement('section'); mo.id = 'tstMotec'; mo.className = 'card tst-group'; mountMotec(mo); }
    tel.after(mo);
    mo.dataset.group = 'motec';
    mo.hidden = tel.hidden;
    const anyTest = !!groupsEl.querySelector('section[data-group]');
    if (!anyTest && tel.hidden) groupsEl.insertAdjacentHTML('afterbegin', '<div class="card tst-none" data-group="none"><p class="muted" style="margin:0">Nothing here with this filter.</p></div>');
  }

  // ---- the game's own telemetry (MoTeC logs, src/motec.js): a second opinion on the readings Paddock cannot check
  const VERDICT = { match: ['works', 'Matches'], swapped: ['again', 'Matches the other way round'], differs: ['broken', 'Differs'] };
  async function mountMotec(el) {
    el.innerHTML = `<div class="row"><h2 style="margin:0">The game's own telemetry (MoTeC)</h2><span class="muted">· a second opinion on the readings above</span><span class="spacer"></span><button class="small" data-motec-again>Check again</button></div><div data-motec-body><p class="muted">Reading AC EVO's MoTeC logs…</p></div>`;
    el.querySelector('[data-motec-again]').onclick = () => mountMotec(el);
    const body = el.querySelector('[data-motec-body]');
    let r;
    try { r = await api('/api/motec'); } catch (e) { body.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    const how = `<p class="muted" style="margin:8px 0 0">AC EVO writes its own telemetry log for as many laps as the car setup says. In the game's setup screen, set <b>Electronics → Telemetry Laps</b> to 2 or more, save the setup, and drive those laps with Paddock open. Paddock then lines its own laps up with the game's log and compares tyre temperatures and pressures, brake temperatures, suspension travel, slip and G wheel by wheel. When a group matches on every lap, mark it as matching in Telemetry readings above.</p>`;
    if (!r.logs.length) {
      body.innerHTML = `<p style="margin:8px 0 0">${r.found ? `Found ${r.found} log${r.found === 1 ? '' : 's'} from the game, but none holds any laps yet (Telemetry Laps was 0).` : 'No MoTeC logs from the game yet.'}</p>${how}`;
      return;
    }
    body.innerHTML = r.logs.map((g) => `<div class="tst-motec" style="margin-top:12px"><b>${esc(g.car)}</b> <span class="muted">· ${esc(g.track)} · ${esc(new Date(g.startMs ?? g.mtime).toLocaleString())} · ${g.seconds} s logged</span>
      ${g.laps.length ? g.laps.map((l) => `<div style="margin:6px 0 0 12px"><span>Lap ${fmt(l.lapTimeMs)}</span>
        ${!l.aligned ? ` <span class="muted">· ${esc(l.reason || 'not lined up')}</span>` : ` <span class="muted">· lined up, speed within ${l.speedErrKmh} km/h</span>
        <table class="tst-motec-t" style="margin-top:4px"><tbody>${l.groups.map((x) => `<tr><td>${esc(x.what)}</td><td class="muted">typical gap ${x.diff}${x.unit ? ' ' + esc(x.unit) : ''} (allowed ${x.tol})</td>
          <td><span class="tst-badge ${VERDICT[x.verdict][0]}">${VERDICT[x.verdict][1]}</span>${x.note ? ` <span class="muted">${esc(x.note)}</span>` : ''}</td></tr>`).join('')}</tbody></table>`}</div>`).join('')
        : '<div class="muted" style="margin:4px 0 0 12px">No Paddock lap was saved while this log ran.</div>'}</div>`).join('') + how;
  }

  async function answer(id, state, note, btn) {
    btn.disabled = true;
    try { d = await post('/api/ingametests', { id, state, note }); useGroups(d); } catch (e) { alert(`Not saved: ${e.message}`); btn.disabled = false; return; }
    drawTop(); drawGroups();
    // after an answer, the next test still to check in that group opens
    if (state && state !== 'reset') {
      const el = groupsEl.querySelector(`details[data-test="${CSS.escape(id)}"]`);
      if (el) el.open = false;
      const next = el?.parentElement && [...el.parentElement.querySelectorAll('details[data-test]')].find((x) => x.dataset.state === 'todo' || x.dataset.state === 'again');
      if (next) next.open = true;
    }
  }

  view.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) { filter = f.dataset.filter; try { localStorage.setItem(FILTER, filter); } catch { /* private mode */ } drawTop(); drawGroups(); return; }
    if (e.target.closest('#tstCopy')) {
      const text = resultsText(d, cd), msg = view.querySelector('#tstCopied');
      try { await navigator.clipboard.writeText(text); msg.textContent = 'Copied ✓'; } catch { msg.textContent = 'Could not copy'; }
      return;
    }
    const b = e.target.closest('[data-ans]');
    const box = b?.closest('details[data-test]');
    if (!box) return;
    const id = box.dataset.test, note = box.querySelector('.tst-note').value;
    await answer(id, b.dataset.ans === 'reset' ? null : b.dataset.ans, b.dataset.ans === 'reset' ? '' : note, b);
  });
  // a note typed after answering is kept when the field loses focus
  view.addEventListener('change', async (e) => {
    const inp = e.target.closest('.tst-note'); const box = inp?.closest('details[data-test]');
    if (!box) return;
    const r = d.results[box.dataset.test];
    if (!r || r.note === inp.value.trim()) return;
    // the note only: the answer keeps the versions it was given on
    try { d = await post('/api/ingametests', { id: box.dataset.test, note: inp.value }); } catch (err) { alert(`Note not saved: ${err.message}`); }
  });
  mountTestDrive(view.querySelector('#tstDrive'), cleanup, { onFilter: (f) => { filter = f; try { localStorage.setItem(FILTER, filter); } catch { /* private mode */ } drawTop(); drawGroups(); view.querySelector('#tstTop')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
  drawTop();
  drawGroups();
}
