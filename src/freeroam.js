// Free Roam (AC EVO 0.10, the Eifel area): Curb & Apex stays out of it, by the user's choice (2026-12-14). While the
// player is in Free Roam nothing is recorded, and the in-game HUD, the desktop overlay, the spotter and brake marks
// stay quiet. Free Roam has no lap timing, so there would be nothing to compare anyway.
//
// How Free Roam is recognised:
//  1. The game's log: "[LoadingProfiler] ===== Loading started: content\tracks\<folder>\<scene>.scene =====" names
//     the map that loads. A Free Roam map is one the game ships road traffic for (content\tracks\<folder>\
//     traffic.roadcache in content.kspkg; eifel today), so a later Free Roam area is recognised too. Any other track
//     loading, or the game's main menu, ends it.
//  2. Telemetry, as a fallback: a track name that says Eifel or Free Roam.
// The game being closed ends it too (reset()).
import { archive } from './trackdata.js';

const KNOWN = new Set(['eifel']);
const IGNORED = new Set(['interns', 'common_assets']); // the menu's garage / showroom scenes: not a session
const SCENE = /Loading started: content\\tracks\\([^\\]+)\\[^\\\s]+\.scene/i;
const NAME = /\beifel\b|free\s*-?\s*roam/i;

let state = { active: false, since: 0, area: null, via: null };
const folders = new Map(); // folder -> is a Free Roam map (looked up once)

/** Is content\tracks\<folder> a Free Roam map? (known, or the game ships road traffic for it) */
export function isFreeRoamFolder(folder, pkg = undefined) {
  const f = String(folder || '').toLowerCase();
  if (!f) return false;
  if (KNOWN.has(f)) return true;
  if (folders.has(f)) return folders.get(f);
  let yes = false;
  try { const p = pkg === undefined ? archive() : pkg; yes = !!p?.has(`content\\tracks\\${f}\\traffic.roadcache`); } catch { /* no archive: not known */ }
  folders.set(f, yes);
  return yes;
}

function enter(area, via) {
  if (state.active) return;
  state = { active: true, since: Date.now(), area, via };
  console.log(`[freeroam] Free Roam (${area}, from ${via}): Curb & Apex does not record and the HUD and cues stay off`);
}
function leave(why) {
  if (!state.active) return;
  console.log(`[freeroam] left Free Roam (${why}): Curb & Apex is back on`);
  state = { active: false, since: Date.now(), area: null, via: null };
}

/** A line of the game's log. Returns true when it was a scene load. */
export function onLogLine(line, pkg = undefined) {
  const m = SCENE.exec(line);
  if (!m) return false;
  const folder = m[1].toLowerCase();
  if (IGNORED.has(folder)) return true;
  if (isFreeRoamFolder(folder, pkg)) enter(folder, 'game log');
  else leave(`${folder} loaded`);
  return true;
}
/** The game went back to its main menu. */
export const onMenu = () => leave('main menu');
/** The game closed, or its telemetry stopped. */
export const reset = () => leave('game closed');

/** Telemetry frame check (the fallback): true while the player is in Free Roam. */
export function check(f) {
  if (!state.active && f && NAME.test(String(f.track || ''))) enter(String(f.track), 'telemetry');
  return state.active;
}
export const active = () => state.active;
export const status = () => ({ ...state });
