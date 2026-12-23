// Game tab + Race tab launches: is AC EVO running, which version, are the loader / Curb & Apex HUD installed,
// and starting the game with an order (scan the catalogue, a Solo session, or joining a server) that the
// Curb & Apex HUD carries out in game on the menu / Solo / multiplayer pages.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { ACE, APP_DIR, LOG_DIR, SLOTS, slotFile } from './gamebridge.js';

const EXE = 'AssettoCorsaEVO.exe';
const STEAM_APP_ID = 3058630;
const ORDER_TTL_MS = 10 * 60 * 1000;

let running = { value: false, at: 0 };
const launch = { order: null, events: [] };

function checkRunning() {
  if (Date.now() - running.at < 2000) return running.value;
  running.at = Date.now();
  execFile('tasklist', ['/FI', `IMAGENAME eq ${EXE}`, '/NH', '/FO', 'CSV'], { windowsHide: true }, (err, out) => {
    running.value = !err && out.toLowerCase().includes(EXE.toLowerCase());
  });
  return running.value;
}
checkRunning();

export function gameVersion() {
  try {
    const newest = fs.readdirSync(LOG_DIR).filter((f) => /^log-.*\.txt$/.test(f))
      .map((f) => ({ f, t: fs.statSync(path.join(LOG_DIR, f)).mtimeMs })).sort((a, b) => b.t - a.t)[0];
    if (!newest) return null;
    const fd = fs.openSync(path.join(LOG_DIR, newest.f), 'r');
    const buf = Buffer.alloc(8192); const n = fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
    return buf.toString('utf8', 0, n).match(/version (\S+?),/)?.[1] ?? null;
  } catch { return null; }
}

function installed() {
  const loader = path.join(ACE, 'mods', 'ACEUIAppLoader.kspkg');
  let hudVersion = null;
  try { hudVersion = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'app.json'), 'utf8')).version; } catch { /* not installed */ }
  let liveAgeMs = null;
  try { liveAgeMs = Math.min(...Array.from({ length: SLOTS }, (_, k) => Date.now() - fs.statSync(slotFile(k)).mtimeMs)); } catch { /* none */ }
  return { loader: fs.existsSync(loader), hudVersion, liveAgeMs };
}

export function onLaunchEvent(e) {
  launch.events.push({ ...e, at: Date.now() });
  if (launch.events.length > 40) launch.events.shift();
  console.log(`[launch] ${e.step}${e.msg ? ': ' + e.msg : ''}`);
  // finished: the order must not be carried out again (e.g. when the player is back on the menu)
  if (e.step === 'started' || e.step === 'scandone' || e.step === 'probed') launch.done = launch.order?.issued ?? null;
  if (e.step === 'started' && launch.order?.conditions) launch.started = { at: Date.now(), conditions: launch.order.conditions };
  // once per order: the race weekend history keeps the sessions Curb & Apex started (src/weekends.js)
  if (e.step === 'started' && launch.order && launch.reported !== launch.order.issued) {
    launch.reported = launch.order.issued;
    for (const fn of startedListeners) { try { fn(launch.order); } catch (err) { console.log(`[launch] ${err.message}`); } }
  }
}
const startedListeners = [];
/** Called with the order each time the game confirms a session Curb & Apex asked for has started. */
export function onStarted(fn) { startedListeners.push(fn); }
/** The weather / grip / time of day of a session Curb & Apex just started (Race tab), once, for the session report. */
export function launchConditions() {
  const s = launch.started;
  if (!s || Date.now() - s.at > 30 * 60 * 1000) return null;
  launch.started = null;
  return s.conditions;
}

const live = () => (launch.order && Date.now() - launch.order.issued < ORDER_TTL_MS && launch.done !== launch.order.issued ? launch.order : null);
// the launch order travels to the game inside the live slot files (see gamebridge.js). A direct start (-startup_season)
// has nothing for the HUD to click: it must not set up the menus if the player goes back to them
export const currentOrder = () => { const o = live(); return o && !o.viaSeason ? o : null; };

const DRIVE_MS = 10 * 60 * 1000;
/** The HUD presses Drive once on the pit screen after a start from Curb & Apex that asked for it: {issued} or null. */
export function driveRequest() {
  const o = launch.order;
  return o?.drive && Date.now() - o.issued < DRIVE_MS ? { issued: o.issued } : null;
}

/**
 * Lines of the game log about season files (src/gamebridge.js): 'loaded' when the game starts from one, 'saved' when
 * it writes last_season. A direct start counts as started once the game has loaded Curb & Apex's file.
 */
export function onSeasonLine(kind, file) {
  const o = launch.order;
  if (!o?.viaSeason || launch.done === o.issued) return;
  if (kind === 'loaded' && /paddock_start/i.test(file || '')) onLaunchEvent({ step: 'started', msg: 'session loading (direct start)' });
  // the game came up on its main menu instead (it did not take the file): the HUD sets the session up from there
  else if (kind === 'menu') {
    delete o.viaSeason;
    onLaunchEvent({ step: 'menu', msg: 'the game did not start the session itself: setting it up from the menu' });
  }
}

function steamExe() {
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamExe'], { encoding: 'utf8', windowsHide: true });
    const exe = out.match(/SteamExe\s+REG_SZ\s+(.+)/)?.[1]?.trim().replace(/\//g, '\\');
    return exe && fs.existsSync(exe) ? exe : null;
  } catch { return null; }
}
export const canStartDirect = () => !!steamExe();

export function status() {
  const o = live();
  return { running: checkRunning(), version: gameVersion(), ...installed(),
    launch: { order: o ? { kind: o.kind, summary: o.summary, issued: o.issued } : null, events: launch.events.slice(-14) } };
}

// cached (tasklist at most every 2 s), cheap enough to poll
export function isRunning() { return checkRunning(); }
// a fresh answer before starting anything (the cached one may predate the first tasklist reply)
export function isRunningNow() { return runningNow(); }
function runningNow() {
  try {
    const out = execFileSync('tasklist', ['/FI', `IMAGENAME eq ${EXE}`, '/NH', '/FO', 'CSV'], { windowsHide: true, encoding: 'utf8' });
    running.value = out.toLowerCase().includes(EXE.toLowerCase()); running.at = Date.now();
  } catch { /* keep the cached value */ }
  return running.value;
}

// order: null = just start the game; otherwise {kind: 'scan'|'probe'|'solo'|'mp', ...} for the in-game launcher.
// season: the name of a season file Curb & Apex wrote (src/seasons.js): the game is started straight into it
export function start(order, { season = null } = {}) {
  const isRunning = runningNow();
  if (order) {
    launch.order = { ...order, issued: Date.now(), ttlMs: ORDER_TTL_MS, ...(season && !isRunning ? { viaSeason: true } : {}) };
    launch.events = [];
  } else {
    launch.order = null;
  }
  if (season && !isRunning) {
    const exe = steamExe();
    if (exe) {
      // only Steam may start it: started directly the game fails Steam's ownership check. The "=" form is needed
      spawn(exe, ['-applaunch', String(STEAM_APP_ID), `-startup_season=${season}`], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      running.at = 0;
      launch.events.push({ step: 'direct', msg: 'starting AC EVO straight into the session', at: Date.now() });
      return { started: true, direct: true, msg: 'Starting AC EVO straight into the session…' };
    }
    delete launch.order.viaSeason; // no Steam found: the menus, as before
  }
  const what = !order ? '' : order.kind === 'scan' || order.kind === 'probe' ? 'the game check' : order.kind === 'mp' ? 'joining the server' : 'the session';
  if (isRunning) {
    return { started: false, msg: order ? `AC EVO is already running: go to the main menu and the Curb & Apex HUD starts ${what}.` : 'AC EVO is already running.' };
  }
  // Steam starts the game (same as pressing Play in the library)
  spawn('cmd', ['/c', 'start', '', `steam://rungameid/${STEAM_APP_ID}`], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  running.at = 0;
  return { started: true, msg: order ? `Starting AC EVO, then ${what}…` : 'Starting AC EVO…' };
}

export function cancel() {
  launch.order = null;
}
