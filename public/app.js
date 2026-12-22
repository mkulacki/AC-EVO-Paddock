// Curb & Apex - browser app (no build step)
import { $, esc, api, post, fmt, prettyName, bindInfoTips } from './util.js';
import { viewConsistency } from './consistency.js';
import { viewErrors } from './errors.js';
import { viewGuide } from './guide.js';
import { viewSetupHistory } from './setuphistory.js';
import { viewExperiments, viewExperiment } from './experiments.js';
import { viewCoach } from './coach.js';
import { viewDevelopment } from './development.js';
import { viewTracks, viewTrack } from './tracks.js';
import { viewRace } from './race.js';
import { viewCars, viewCar } from './cars.js';
import { viewProgress } from './progress.js';
import { viewAnalysis } from './analysis.js';
import { viewMods } from './mods.js';
import { viewLeaderboard } from './leaderboard.js';
import { viewSetups } from './setups.js';
import { initSpotter } from './spotter.js';
import { initAssist } from './assist.js';
import { initSwitches } from './switches.js';
import { viewSessions } from './sessions.js';
import { viewHome } from './home.js';
import { viewWelcome } from './welcome.js';
import { viewCompare } from './compare.js';
import { viewGame, STATUS_TEXT } from './game.js';
import { viewTabletDash } from './tabletdash.js';
import { viewWorkbench } from './workbench.js';
import { viewSettings } from './settingspage.js';
import { viewReport } from './reports.js';
import { forgetCompare } from './telemetry.js';
import { initShortcuts } from './palette.js';
import { errorHtml } from './util.js';
import { setMode, isSimple } from './simple.js';

const view = $('#view');

// ------------------------------------------------------------------ live status + events
let status = { hasKey: false };
const statusEl = $('#status');
// ?noevents disables the live stream (used for headless screenshots)
const events = location.search.includes('noevents') ? new EventTarget() : new EventSource('/api/events');
initSpotter(events); // audio brake cues play from this page
initAssist(events); // PL9: the switch for the HUD and every cue (sidebar, Alt+Q, Ctrl+K)
initSwitches(events); // the sidebar's Live switches: HUD, overlay, spotter, marking, recording, sharing, target, layout
// brake points marked in the game: the track page listens for these
events.addEventListener('brakemarks', (e) => window.dispatchEvent(new CustomEvent('paddock:brakemarks', { detail: JSON.parse(e.data) })));
events.addEventListener('status', (e) => {
  const { state, live } = JSON.parse(e.data);
  const recording = state.status === 'live' && live;
  // "Record laps" switched off in the sidebar: on track, nothing is saved, and the status says so in amber
  const paused = !!state.paused;
  statusEl.className = `status ${recording ? (paused ? 'paused' : 'live') : state.connected ? 'idle' : ''}`;
  statusEl.querySelector('.txt').textContent = recording
    ? `${paused ? 'Not recording (paused)' : 'Recording'} ${prettyName(live.car)} at ${prettyName(live.track)}, ${fmt(live.lapTimeMs)}`
    : `${STATUS_TEXT[state.status] || `AC EVO: ${state.status}`}${paused ? ' · recording paused' : ''}`;
  // the title also carries the text in the collapsed sidebar, where only the dot shows
  statusEl.title = `${statusEl.querySelector('.txt').textContent}${recording ? (paused ? '. Laps you finish are NOT saved.' : '. Every lap you finish is saved.') : ''}`;
  showStartButton(NOT_RUNNING.has(state.status));
});

// ------------------------------------------------------------------ "Start" next to "AC EVO isn't running"
// Starts the game through Steam (like pressing Play), with no car, track or session picked: the same as the
// Game page's "Start AC EVO". The game takes a while to load, so the button stays "Starting…" until the status
// changes or STARTING_MS passes.
const NOT_RUNNING = new Set(Object.keys(STATUS_TEXT).filter((k) => STATUS_TEXT[k] === STATUS_TEXT.offline));
const STARTING_MS = 120000;
const startBtn = $('#statusStart');
const START_TITLE = startBtn.title;
let startingUntil = 0, startT = null;
function showStartButton(notRunning) {
  if (!notRunning) { startingUntil = 0; clearTimeout(startT); }
  const starting = Date.now() < startingUntil;
  if (!starting) startBtn.title = START_TITLE;
  startBtn.hidden = !notRunning;
  startBtn.disabled = starting;
  startBtn.textContent = starting ? 'Starting…' : 'Start';
}
startBtn.onclick = async () => {
  startingUntil = Date.now() + STARTING_MS;
  showStartButton(true);
  clearTimeout(startT);
  startT = setTimeout(() => { startingUntil = 0; showStartButton(!startBtn.hidden); }, STARTING_MS);
  try {
    const r = await post('/api/game/launch', {});
    startBtn.title = r.msg; // "Starting AC EVO…" or "AC EVO is already running."
  } catch (e) {
    startingUntil = 0; clearTimeout(startT); showStartButton(true);
    alert(`AC EVO could not be started: ${e.message}`);
  }
};
events.addEventListener('lap', () => { if (currentRoute === 'laps' || currentRoute === 'home') clearTimeout(reloadT), (reloadT = setTimeout(render, 500)); });
// a session report was just made: a dot on the Sessions tab until it is opened (the desktop app also notifies)
events.addEventListener('report', () => {
  if (currentRoute === 'laps' || currentRoute === 'home') { render(); return; } // Home shows the report's summary and targets
  const a = document.querySelector('nav a[data-nav=laps]');
  if (a && !a.querySelector('.nav-dot')) a.insertAdjacentHTML('beforeend', '<span class="nav-dot" title="New session report"></span>');
});
let reloadT;
// a goal met or an achievement reached (P9): Home and Development show it; elsewhere a dot on Development
for (const ev of ['goal', 'achievement']) events.addEventListener(ev, () => {
  if (currentRoute === 'home') { clearTimeout(reloadT); reloadT = setTimeout(render, 500); return; }
  if (currentRoute === 'development') { window.dispatchEvent(new Event('paddock:development')); return; }
  const a = document.querySelector('nav a[data-nav=development]');
  if (a && !a.querySelector('.nav-dot')) a.insertAdjacentHTML('beforeend', `<span class="nav-dot" title="${ev === 'goal' ? 'Goal met' : 'New achievement'}"></span>`);
});

// ------------------------------------------------------------------ restart the app (Settings), e.g. to load code changes
async function restartPaddock(btn) {
  if (statusEl.classList.contains('live') && !confirm('A lap is being recorded.\n\nRestart anyway? The lap in progress is lost.')) return;
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Restarting…';
  try { await post('/api/dev/restart', {}); } catch { /* already going down */ }
  // wait until the server has gone and is back, then load the new page code
  const t0 = Date.now();
  let wentDown = false;
  const poll = async () => {
    try {
      await fetch('/api/status', { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(); });
      if (wentDown || Date.now() - t0 > 4000) return location.reload();
    } catch { wentDown = true; }
    if (Date.now() - t0 > 60000) { btn.disabled = false; btn.textContent = label; alert('Curb & Apex did not come back within a minute. Check its console or log.'); return; }
    setTimeout(poll, 400);
  };
  setTimeout(poll, 600);
}

api('/api/status').then((s) => {
  status = s.settings;
  // PL11 demo: a banner on every page, with the way back (src/demo.js)
  if (s.demo && !document.getElementById('demoBar')) {
    document.title = `DEMO · ${document.title}`;
    document.body.insertAdjacentHTML('beforeend', `<div class="demo-bar" id="demoBar" role="status"><b>Demo</b><span>Synthetic laps on a fictional circuit, kept apart from your own data. Nothing here reaches your laps, stats or the leaderboard.</span>
      ${s.demoInApp ? '<button class="small" id="demoLeave">Leave the demo</button>' : '<span class="muted">Stop this run to leave.</span>'}</div>`);
    document.getElementById('demoLeave')?.addEventListener('click', async (e) => { (await import('./system.js')).switchDemo(false, e.currentTarget); });
  }
});

// A big red banner across every page while you are not signed in with Steam: laps don't reach the online leaderboards
// until you are. "Sign in with Steam" starts the sign-in at once; "Dismiss" hides it only until Curb & Apex starts again
// (kept against the server's start time, so it comes back at every start, also in a browser tab left open). It goes
// away by itself once you sign in. Not in the demo.
const STEAM_BAR_OFF = 'steamBar.dismissed';
async function steamBar() {
  let st, b;
  try { [st, b] = await Promise.all([api('/api/status'), api('/api/board/status')]); } catch { return; } // unknown: say nothing
  let dismissed = null; try { dismissed = localStorage.getItem(STEAM_BAR_OFF); } catch { /* private mode */ }
  const show = !st.demo && !b.signedIn && dismissed !== String(st.startedAt);
  const bar = document.getElementById('steamBar');
  if (!show) { bar?.remove(); return; }
  if (bar) return;
  document.body.insertAdjacentHTML('beforeend', `<div class="steam-bar" id="steamBar" role="alert">
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 18 17H2z"/><path d="M10 8v4M10 14.4v.1"/></svg>
    <div class="steam-bar-txt"><b>You are not signed in with Steam</b>
      <span id="steamBarMsg">Your laps are NOT saved to the online leaderboards. Sign in once and your best laps count.</span></div>
    <button type="button" class="steam-bar-in" id="steamIn">Sign in with Steam</button>
    <button type="button" class="steam-bar-x" id="steamDismiss" title="Hide this until Curb & Apex starts again">Dismiss</button></div>`);
  document.getElementById('steamIn').addEventListener('click', async (e) => {
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const r = await post('/api/board/login', {});
      window.open(r.url, '_blank'); // the desktop app opens it in the normal browser
      document.getElementById('steamBarMsg').textContent = 'Finish the sign-in in your browser. This banner goes away by itself once you are signed in.';
    } catch (err) { document.getElementById('steamBarMsg').textContent = `Sign-in could not start: ${err.message}`; }
    btn.disabled = false;
  });
  document.getElementById('steamDismiss').addEventListener('click', () => {
    try { localStorage.setItem(STEAM_BAR_OFF, String(st.startedAt)); } catch { /* private mode: hidden for this page only */ }
    document.getElementById('steamBar')?.remove();
  });
}
events.addEventListener('board', steamBar); // the sign-in finished (src/server.js /api/board/callback)
steamBar();
window.addEventListener('hashchange', steamBar);
window.addEventListener('focus', steamBar);
setInterval(steamBar, 60e3);

// a dot on the Mods tab while the Curb & Apex HUD is missing or older than this Curb & Apex's copy
async function hudBadge() {
  let h; try { h = await api('/api/mods/hud'); } catch { return; }
  const a = document.querySelector('nav a[data-nav=mods]'); if (!a) return;
  a.querySelector('.nav-dot')?.remove();
  if ((h.state === 'missing' && !h.removed) || h.state === 'outdated') a.insertAdjacentHTML('beforeend', `<span class="nav-dot" title="${h.state === 'missing' ? 'Curb & Apex HUD not installed' : `Curb & Apex HUD update: ${h.installed} → ${h.bundled}`}"></span>`);
}
hudBadge();
setInterval(hudBadge, 60000);
window.addEventListener('paddock:hud', hudBadge);

// a dot on Settings while a newer Curb & Apex is out (src/updates.js; checked once a day, if switched on)
async function updateBadge() {
  let u; try { u = await api('/api/updates'); } catch { return; }
  const a = document.querySelector('nav a[data-nav=settings]'); if (!a) return;
  a.querySelector('.nav-dot')?.remove();
  if (u.enabled && u.latest) a.insertAdjacentHTML('beforeend', `<span class="nav-dot" title="Curb & Apex ${esc(u.latest.version)} is out (Settings → Updates)"></span>`);
}
updateBadge();
setInterval(updateBadge, 3600e3);
window.addEventListener('paddock:updates', updateBadge);

// ------------------------------------------------------------------ Simple / Full (public/simple.js)
// The switch under Search. Simple (the default) hides the pages and tools most drivers can do without; the page you are
// on is drawn again, so Home and the session page show (or drop) their Simple cards at once.
const modeSw = $('#modeSw');
function drawMode() { modeSw.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.mode === 'simple') === isSimple()))); }
modeSw.addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]');
  if (!b || (b.dataset.mode === 'simple') === isSimple()) return;
  setMode(b.dataset.mode); drawMode(); render();
});
drawMode();

// ------------------------------------------------------------------ combo bar
// One bar across the pages about one track + car: back to that card on Sessions, and the other pages of the same combo,
// so you can go from Analysis to Consistency without going back. A page that picks its combo itself (Analysis and
// Progress open the newest when none is given) says which in view.dataset.combo; otherwise the address's combo= is used.
const COMBO_PAGES = [['analysis', 'Analysis'], ['consistency', 'Consistency'], ['errors', 'Error map'], ['progress', 'Progress'], ['setuphistory', 'Setup history'], ['coach', 'Coach']];
const COMBO_TAB = { analysis: 'analysis', consistency: 'consistency', errors: 'errors', progress: 'progress', setuphistory: 'setuphistory', experiments: 'setuphistory', coach: 'coach' };
function comboBar(route, params) {
  const on = COMBO_TAB[route];
  const key = on && (view.dataset.combo || params.get('combo'));
  if (!key) return;
  const [track, layout = '', car] = key.split('|');
  if (!track || !car) return;
  const k = encodeURIComponent(key);
  view.insertAdjacentHTML('afterbegin', `<div class="combo-bar" role="navigation" aria-label="Pages for this track and car">
    <a class="cb-back" href="#/?${new URLSearchParams({ track, car })}" title="Back to Sessions, showing this track and car">‹ Sessions</a>
    <span class="cb-name"><b>${esc(prettyName(track))}</b> ${esc(prettyName(layout))} · ${esc(prettyName(car))}</span>
    <span class="spacer"></span>
    <div class="tabs cb-tabs">${COMBO_PAGES.map(([r, l]) => `<a href="#/${r}?combo=${k}" class="${r === on ? 'on' : ''}"${r === on ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</div></div>`);
}

// ------------------------------------------------------------------ router
let currentRoute = '';
let cleanup = [];
let renderId = 0;
let lastPath = null, enterTimer = 0;
async function render() {
  cleanup.forEach((f) => f()); cleanup = [];
  const id = ++renderId;
  const mine = cleanup; // this page's own list: if it finishes loading after you left, its timers and listeners are stopped below
  // loading: a thin bar along the top of the page while a page loads (shown only if it takes a moment)
  view.classList.add('busy');
  const [path, query] = (location.hash.slice(1) || '/home').split('?'); // Curb & Apex opens on Home; #/ is Sessions
  view.classList.remove('sess-simple', 'more'); // the session page's Simple layout (public/reports.js)
  delete view.dataset.combo; // set by a page about one track + car (the combo bar below reads it)
  const params = new URLSearchParams(query || '');
  const prevRoute = currentRoute;
  currentRoute = { '/home': 'home', '/compare': 'compare', '/settings': 'settings', '/consistency': 'consistency', '/errors': 'errors', '/guide': 'guide', '/setuphistory': 'setuphistory', '/experiments': 'experiments', '/experiment': 'experiment', '/coach': 'coach', '/development': 'development', '/progress': 'progress', '/analysis': 'analysis', '/game': 'game', '/mods': 'mods', '/race': 'race', '/setups': 'setups', '/tracks': 'tracks', '/track': 'track', '/cars': 'cars', '/car': 'car', '/report': 'report', '/leaderboard': 'leaderboard', '/welcome': 'welcome', '/tabletdash': 'tabletdash', '/workbench': 'workbench' }[path] || 'laps';
  const navKey = currentRoute === 'track' || currentRoute === 'guide' ? 'tracks' : currentRoute === 'car' ? 'cars' : currentRoute === 'experiments' || currentRoute === 'experiment' ? 'setups' : ['home', 'settings', 'game', 'mods', 'tabletdash', 'race', 'setups', 'tracks', 'cars', 'development', 'leaderboard', 'welcome'].includes(currentRoute) ? currentRoute : 'laps';
  if (navKey === 'laps') document.querySelector('nav a[data-nav=laps] .nav-dot')?.remove();
  if (navKey === 'development') document.querySelector('nav a[data-nav=development] .nav-dot')?.remove();
  document.querySelectorAll('nav a[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === navKey));
  try {
    if (currentRoute === 'home') await viewHome(view, mine);
    else if (currentRoute === 'welcome') await viewWelcome(view, params, mine);
    else if (currentRoute === 'game') await viewGame(view, mine);
    else if (currentRoute === 'tabletdash') await viewTabletDash(view, mine);
    else if (currentRoute === 'workbench') await viewWorkbench(view, params, mine);
    else if (currentRoute === 'mods') await viewMods(view, mine);
    else if (currentRoute === 'leaderboard') await viewLeaderboard(view, mine, params);
    else if (currentRoute === 'race') await viewRace(view, mine, params);
    else if (currentRoute === 'setups') await viewSetups(view, params, mine);
    else if (currentRoute === 'tracks') await viewTracks(view);
    else if (currentRoute === 'cars') await viewCars(view);
    else if (currentRoute === 'car') await viewCar(view, params);
    else if (currentRoute === 'track') await viewTrack(view, params, mine);
    else if (currentRoute === 'compare') await viewCompare(view, params, mine, { hasKey: status.hasKey });
    else if (currentRoute === 'consistency') await viewConsistency(view, params, mine);
    else if (currentRoute === 'errors') await viewErrors(view, params);
    else if (currentRoute === 'guide') await viewGuide(view, params);
    else if (currentRoute === 'progress') await viewProgress(view, params, mine);
    else if (currentRoute === 'analysis') await viewAnalysis(view, params);
    else if (currentRoute === 'setuphistory') await viewSetupHistory(view, params, mine);
    else if (currentRoute === 'experiments') await viewExperiments(view, params, mine);
    else if (currentRoute === 'experiment') await viewExperiment(view, params, mine);
    else if (currentRoute === 'coach') await viewCoach(view, params, mine);
    else if (currentRoute === 'development') await viewDevelopment(view, mine);
    else if (currentRoute === 'settings') await viewSettings(view, mine, { restartPaddock, setStatus: (s) => { status = s; } });
    else if (currentRoute === 'report') await viewReport(view, params, mine);
    else await viewSessions(view, params, { rerender: render, entering: prevRoute !== 'laps' });
    if (id === renderId) comboBar(currentRoute, params);
  } catch (e) {
    if (id === renderId) {
      view.innerHTML = errorHtml(e);
      view.querySelector('[data-retry]')?.addEventListener('click', render);
    }
  } finally {
    if (id === renderId) {
      view.classList.remove('busy');
      // a page you open rises in; a re-render of the same page (a new lap, a filter) does not
      if (path !== lastPath) { lastPath = path; view.classList.remove('enter'); void view.offsetWidth; view.classList.add('enter'); clearTimeout(enterTimer); enterTimer = setTimeout(() => view.classList.remove('enter'), 700); }
      window.dispatchEvent(new Event('paddock:rendered'));
    }
    else mine.splice(0).forEach((f) => { try { f(); } catch { /* the page is gone anyway */ } });
  }
}
window.addEventListener('hashchange', render);
// Curb & Apex always opens on Home; the setup guide (#/welcome) never opens by itself (OD-PL-24 (c)): Home's empty state,
// Settings and Ctrl+K offer it.
queueMicrotask(render); // after all module-level declarations are initialised

events.addEventListener('lap', () => { forgetCompare(); window.dispatchEvent(new Event('paddock:lapsaved')); }); // a new lap can change the best and the ideal lap
bindInfoTips(); // the (i) explanations on every page
initShortcuts(); // sidebar, command palette (Ctrl+K), keyboard shortcuts (public/palette.js)

// ⋯ menus (details.more-menu) close when you click anywhere else
document.addEventListener('click', (e) => { document.querySelectorAll('details.more-menu[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });
