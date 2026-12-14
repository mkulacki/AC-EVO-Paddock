// Tests (#/tests): what to check in AC EVO that Paddock's features really work there, in the order a drive goes.
// Each test says what to do and what you should see; you answer Works / Doesn't work / Skip, with an optional note.
// Answers are kept in data\ingame-tests.json with the game, Paddock and HUD version they were given on
// (src/ingametests.js): after a game update (or a HUD update, for HUD tests) a test asks to be checked again.
// The telemetry readings (the former Check drive page, public/checkdrive.js) are one section of this page.
// "Copy results" gives a plain-text list for a bug report. Nothing is sent anywhere.
import { esc, api, post, fmt } from './util.js';
import { mountCheckDrive } from './checkdrive.js';

// needs: what must be in place first; hud: the answer goes stale when the Paddock HUD version changes;
// never: never tried in AC EVO by anyone yet (the most useful ones to check)
const GROUPS = [
  { id: 'before', title: 'Before you drive', where: 'AC EVO closed, Paddock open', tests: [
    { id: 'hud-install', title: 'Paddock installs the HUD and the App Loader', do: ['Close AC EVO.', 'Open Paddock and wait 15 seconds.', 'Open the Game page.'],
      see: 'The ACE UI App Loader and Paddock HUD tiles say installed, with no red dot on Mods.' },
    { id: 'setup-edit', title: 'A setup changed in Paddock is the one the game loads', needs: 'A saved setup for a car', do: ['On Setups, pick the car and open a saved setup.', 'Change one value you will recognise (e.g. front pressure +0.5 psi) and save.', 'Start AC EVO, go to the car\'s setup screen and load that setup.'],
      see: 'The game shows the value you set in Paddock.' },
    { id: 'mod-install', title: 'A mod installed on the Mods page shows up in the game', needs: 'A car or track mod (.zip or .kspkg)', do: ['With AC EVO closed, add the mod on Mods.', 'Start AC EVO.'],
      see: 'The mod\'s car or track is in the game\'s lists. Removing or disabling it on Mods takes it out again.' },
  ] },
  { id: 'start', title: 'Starting a session from Paddock', where: 'Race tab, with AC EVO closed or in its menus', tests: [
    { id: 'race-practice', title: 'Race tab: Practice', do: ['On Race, pick a car and a track, choose Practice, set the time of day and weather.', 'Press Start practice.'],
      see: 'AC EVO starts (or switches) straight into practice with that car, track, time and weather. The Paddock HUD shows on track.' },
    { id: 'race-quick', title: 'Race tab: Quick race with your own grid', do: ['Choose Quick race, set the opponents, and under Their cars pick the cars yourself.', 'Start.'],
      see: 'The race starts with the number of AI cars you set, driving the cars you picked.' },
    { id: 'race-ai-behaviour', title: 'Race tab: AI behaviour Balanced (AC EVO 0.10)', do: ['Choose Quick race, set Behaviour to Balanced.', 'Start, then open the race settings in the game (or look at the AI as it drives).'],
      see: 'The game shows Balanced as the opponent behaviour, not Safe.' },
    { id: 'race-pitstops', title: 'Race tab: mandatory pit stops (AC EVO 0.10)', do: ['Choose Quick race, set the race length to Time, 20 minutes or more.', 'Set Pit stops to 1 mandatory stop with "must change tyres" ticked, and start.'],
      see: 'The game shows a mandatory pit stop for the race (with a tyre change), and the race result counts it.' },
    { id: 'race-weekend', title: 'Race tab: Race weekend', do: ['Choose Race weekend, set the length of practice, qualifying, warm-up and race.', 'Start.'],
      see: 'The weekend runs its sessions in that order with those lengths.' },
    { id: 'race-running', title: 'Start a new session while one is running', do: ['While you are in a session in AC EVO, start another one from the Race tab.'],
      see: 'Paddock asks first, then the game leaves the running session and starts the new one.' },
    { id: 'race-online', title: 'Join an online server', never: true, needs: 'An online server (and its password, if it has one)', do: ['On Race, open Online, add or pick the server.', 'Press Join.'],
      see: 'AC EVO opens the server list and joins that server.' },
    { id: 'race-sessions', title: 'Sessions: Start practice', do: ['On Sessions, press Start practice on a car and track card.'],
      see: 'Practice starts with that car and track: 90 minutes, clear weather, optimum grip.' },
    { id: 'race-beatit', title: 'Leaderboards: Beat it! and the weekly challenge', do: ['On Leaderboards, pick a board and press Beat it!.', 'Start the session from the Race tab that opens.', 'Also try the weekly challenge\'s Beat it! button.'],
      see: 'The Race tab opens with the board\'s track and car picked, and the game starts with them.' },
  ] },
  { id: 'telemetry', telemetry: true, title: 'Telemetry readings', where: 'In the pit box and on track' },
  { id: 'hud', title: 'The in-game HUD', where: 'On track, HUD switched on in the sidebar', tests: [
    { id: 'hud-basics', hud: true, title: 'Lap, delta and times', do: ['Drive two or three laps.'],
      see: 'The HUD shows the current lap, the delta (green ahead, red behind) and your best, last and session best. Its lap times match the game\'s.' },
    { id: 'hud-ref', hud: true, title: 'Changing the reference with F8', needs: 'A best lap on this car and track', do: ['On track, press F8 a few times.'],
      see: 'The reference label changes (best, ideal, session best) and the delta follows it.' },
    { id: 'hud-cues', hud: true, title: 'Brake and throttle cues after each corner', needs: 'A best lap on this car and track', do: ['Brake clearly later or earlier than on your best lap into one corner.'],
      see: 'After the corner the HUD says how much later or earlier you braked (e.g. "braked 6 m later") for about 6 seconds.' },
    { id: 'hud-corners', hud: true, title: 'Corner names', do: ['Drive a lap at Brands Hatch Indy (it has default names), or name corners on Tracks first.'],
      see: 'The corner line shows each corner\'s name as you reach it, without being cut off.' },
    { id: 'hud-strip', hud: true, title: 'Sectors, shift lights, inputs and fuel', do: ['Drive two laps with these parts on (Settings → Paddock HUD).'],
      see: 'Sector times turn purple / green / yellow, the shift lights fill as the revs rise, the pedal bars follow your inputs, fuel per lap and laps left appear after the first lap.' },
    { id: 'hud-limits', hud: true, title: 'Track limits', do: ['Put four wheels off at one corner.'],
      see: 'The HUD marks the lap invalid at the same moment as the game, and Sessions lists the lap as invalid.' },
    { id: 'hud-target', hud: true, title: 'Leaderboard target', needs: 'Signed in with Steam, a board with other drivers', do: ['Set HUD target to Next in the sidebar and drive.', 'Switch it to P1, then Off.'],
      see: 'Next shows the driver just above you with the predicted gap; P1 shows the fastest; Off hides it.' },
    { id: 'hud-board', hud: true, title: 'Leaderboard window', needs: 'Leaderboard window switched on (Settings → Paddock HUD)', do: ['Drive on a board with other drivers.', 'Drag the window somewhere else.'],
      see: 'A small window with P1–P3, you and the two drivers either side, and your gap. It stays where you dragged it.' },
    { id: 'hud-boardref', hud: true, title: 'A board lap as the HUD reference', needs: 'Signed in, Leaderboards → Settings: a board lap as reference', do: ['Drive with a leaderboard lap set as the HUD reference.'],
      see: 'The HUD labels the reference with that driver\'s lap, and the delta runs against it.' },
    { id: 'hud-summary', hud: true, title: 'Post-lap summary and lap-time spread', do: ['Switch both on under Settings → Paddock HUD (they are off by default).', 'Drive three laps.'],
      see: 'After each lap: the lap against your reference with the corner that gained most and the one that lost most; the spread of your recent laps.' },
    { id: 'hud-stale', hud: true, title: 'Old data is labelled, not shown as live', do: ['On track, pause the game (Esc) for 5 seconds, then go on.', 'Alt+Tab out for a moment.'],
      see: 'If the numbers stop updating, the HUD dims them and labels them (e.g. "TELEMETRY STALE" or "DATA 1.4 s OLD") instead of freezing silently. It recovers when you drive on.' },
    { id: 'hud-switch', hud: true, title: 'The sidebar\'s In-game HUD switch', do: ['While driving, switch In-game HUD off in the sidebar, then on again.'],
      see: 'The HUD disappears from the game within a second and comes back. The desktop overlay, if open, keeps running.' },
    { id: 'hud-layout', hud: true, title: 'Layout quick pick', do: ['Pick another Layout in the sidebar while driving.'],
      see: 'The HUD\'s size and parts change at once.' },
    { id: 'hud-window', hud: true, title: 'The in-game settings window', do: ['Right-click the HUD strip (or open the loader\'s drawer) and switch one part off.'],
      see: 'The part goes away in game, and Settings → Paddock HUD in Paddock shows it off too.' },
    { id: 'hud-alloff', hud: true, title: 'All off (Alt+Q)', do: ['While driving, press Alt+Q in Paddock (or the shortcut you set for it in Settings), then again.'],
      see: 'The HUD, the overlay and the spotter all go off; the sidebar button turns amber. Pressing again brings them back.' },
  ] },
  { id: 'aids', title: 'Spotter, brake marks and overlay', where: 'On track', tests: [
    { id: 'spot-best', title: 'Brake spotter on your best lap', needs: 'A best lap on this car and track', do: ['Switch Brake spotter on in the sidebar, with Best lap.', 'Drive a lap.'],
      see: 'A countdown (voice or beeps) before each braking point of your best lap, ending as you should brake.' },
    { id: 'spot-mine', title: 'Brake spotter on your own marks', needs: 'Marked brake points on this car and track', do: ['Set the spotter to My marks and drive.'],
      see: 'Cues only at the points you marked, nowhere else.' },
    { id: 'mark-button', title: 'Marking brake points with a wheel button', needs: 'A mark button or key set in Settings → Brake spotter', do: ['Switch Mark brake points on in the sidebar.', 'Press your button where you want to brake.', 'Press it again near that point on the next lap.'],
      see: 'Each press beeps; the point shows on the track\'s map (Tracks), and a press near a point moves it.' },
    { id: 'overlay', title: 'Desktop overlay over the game', needs: 'AC EVO in borderless or windowed mode', do: ['Switch Desktop overlay on in the sidebar.', 'Press Ctrl+Shift+H twice.'],
      see: 'A HUD window sits over the game and follows your laps; Ctrl+Shift+H hides it and shows it again.' },
  ] },
  { id: 'rec', title: 'Recording and sharing', where: 'On track', tests: [
    { id: 'rec-laps', title: 'Every lap is saved with the game\'s time', do: ['Drive three laps.'],
      see: 'Each lap appears on Sessions while you drive, with the same time as the game\'s timing screen, and invalid laps marked as in the game.' },
    { id: 'rec-pause', title: 'Pausing recording', do: ['Switch Record laps off in the sidebar and finish a lap.', 'Switch it on again and finish another.'],
      see: 'While off, the status line is amber ("Not recording") and that lap is not saved; the next one is.' },
    { id: 'rec-freeroam', title: 'Free Roam: Paddock stays out of it (AC EVO 0.10)', do: ['With the HUD and the spotter switched on, drive in Free Roam (Eifel) for a few minutes.', 'Then go back to the menu and start a normal session.'],
      see: 'In Free Roam the Paddock HUD is hidden, no cues play, the status line says Free Roam and no session or lap is saved. In the normal session everything is back.' },
    { id: 'rec-share', title: 'Your best lap reaches the online board', needs: 'Signed in with Steam, Share laps online on', do: ['Drive a valid lap that beats your best on a board.'],
      see: 'Within a minute it is on Leaderboards (and in Recent laps).' },
  ] },
  { id: 'after', title: 'After the session', where: 'Leaving the session or closing AC EVO', tests: [
    { id: 'after-report', title: 'Session report', do: ['Drive at least three laps, then leave the session.'],
      see: 'Sessions gets a dot and the session has its report (best, consistency, corners, targets).' },
    { id: 'after-open', title: 'Paddock opens the session you just drove', needs: 'Desktop app; Settings → When the game closes switched on', do: ['Close AC EVO after a session with laps.'],
      see: 'Paddock comes to the front on that session\'s page.' },
    { id: 'after-recovery', title: 'A session cut short is recovered', optional: true, do: ['During a session, end Paddock in Task Manager.', 'Start Paddock again.'],
      see: 'Home says an interrupted session was closed; its laps are there, with a report if it had enough laps.' },
  ] },
];
const ALL = GROUPS.flatMap((g) => (g.tests || []).map((t) => ({ ...t, group: g })));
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
  const tags = [t.never ? '<span class="tst-tag never" title="Nobody has checked this in AC EVO yet">Never tested</span>' : '',
    t.optional ? '<span class="tst-tag">Optional</span>' : ''].join('');
  return `<details class="cd-step tst" data-test="${esc(t.id)}" data-state="${s}" ${open ? 'open' : ''}>
    <summary><span class="tst-badge ${s}">${WORD[s]}</span> <b>${esc(t.title)}</b> ${tags}</summary>
    <div class="cd-body tst-body">
      ${t.needs ? `<p class="tst-needs"><b>Needs:</b> ${esc(t.needs)}</p>` : ''}
      <div class="tst-cols"><div><div class="tst-k">Do this</div><ol>${t.do.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>
        <div><div class="tst-k">You should see</div><p>${esc(t.see)}</p></div></div>
      ${r ? `<p class="muted tst-last">${WORD[r.state]} · ${esc(when(r.at))}${r.game ? ` · AC EVO ${esc(r.game)}` : ''}${r.paddock ? ` · Paddock ${esc(r.paddock)}` : ''}${t.hud && r.hud ? ` · HUD ${esc(r.hud)}` : ''}${s === 'again' ? ' · <b>updated since: check again</b>' : ''}</p>` : ''}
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

export async function viewTests(view, cleanup) {
  let d = await api('/api/ingametests');
  let filter = 'all';
  try { filter = localStorage.getItem(FILTER) || 'all'; } catch { /* private mode */ }
  let cd = null; // telemetry progress, from the check drive section
  view.innerHTML = `<div class="race-head"><div><h1>Tests</h1><div class="sub">What to check in AC EVO, in the order a drive goes. Each answer is kept with the game version it was given on, so after an update you see what to check again.</div></div></div>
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
      <div class="row tst-tools"><span class="seg" role="group" aria-label="Show">${[['all', 'All'], ['open', 'To check'], ['broken', 'Not working']].map(([k, l]) => `<button type="button" class="${filter === k ? 'on' : ''}" data-filter="${k}">${l}</button>`).join('')}</span>
        <span class="spacer"></span><span class="muted" id="tstCopied" role="status"></span><button class="small ghost" id="tstCopy" title="A plain-text list of every test and its answer, for a bug report">Copy results</button></div>`;
  }

  function drawGroups() {
    const openNow = new Set([...groupsEl.querySelectorAll('details[data-test][open]')].map((x) => x.dataset.test));
    const show = (t) => { const s = stateOf(t, d.results[t.id], d); return filter === 'all' || (filter === 'open' ? s === 'todo' || s === 'again' : s === 'broken'); };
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
    try { d = await post('/api/ingametests', { id, state, note }); } catch (e) { alert(`Not saved: ${e.message}`); btn.disabled = false; return; }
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
  drawTop();
  drawGroups();
}
