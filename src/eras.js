// Physics eras: AC EVO updates that changed how every car drives, so laps from before one are no fair target for
// laps after it. AC EVO 0.10 (9 Dec 2026) reworked the tyre model for all compounds (transient response, damping,
// stiffness, grip hierarchy), and several cars' handling.
//
// A lap's era: from the game version Curb & Apex recorded with it (laps.cond.game); a lap without one (recorded before
// Curb & Apex kept the version, or imported) by the day it was recorded. The newest era is always the current one: the
// game only moves forward.
//
// Used by src/service.js: a track + car's best lap and ideal lap (HUD reference, spotter, Lap analysis, Compare) come
// from laps of the current era as soon as there is one; until then the older laps are used and say so. Setting
// `eraBests` (on by default) switches this off.
export const ERAS = [
  { id: '0.10', from: [0, 10, 0], date: Date.UTC(2026, 11, 9), label: 'AC EVO 0.10', change: 'a new tyre model for every car' },
];
export const CURRENT = ERAS.length; // era index: 0 = before the first era, i = since ERAS[i - 1]

/** "0.10.1+release.112" -> [0, 10, 1]; null when not a version. */
export function parseVersion(s) {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(s ?? '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}
const atLeast = (v, w) => { for (let i = 0; i < 3; i++) if (v[i] !== w[i]) return v[i] > w[i]; return true; };

const parse = (v) => { if (!v) return null; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return null; } };
/** The era index of a game version (string), or by date (ms) when the version is not known. */
export function eraOf(game, at = null) {
  const v = parseVersion(game);
  let i = 0;
  if (v) { while (i < ERAS.length && atLeast(v, ERAS[i].from)) i++; return i; }
  if (Number.isFinite(at)) { while (i < ERAS.length && at >= ERAS[i].date) i++; return i; }
  return 0;
}
/** The era of a lap row (cond, recorded_at). */
export const eraOfLap = (l) => eraOf(parse(l?.cond)?.game, Number(l?.recorded_at));
/** "AC EVO 0.10" / "before AC EVO 0.10" */
export const eraLabel = (i) => (i >= 1 ? ERAS[i - 1].label : `before ${ERAS[0].label}`);

/**
 * The laps a best / ideal lap is taken from: the current era's when there is one, else all of them.
 * -> { laps, current (the laps are of the current era), older (laps left out), era (index the laps are from; null = mixed) }
 */
export function pick(laps, { enabled = true } = {}) {
  const eras = laps.map(eraOfLap);
  const now = laps.filter((_, k) => eras[k] === CURRENT);
  if (enabled && now.length) return { laps: now, current: true, older: laps.length - now.length, era: CURRENT };
  const same = eras.length && eras.every((e) => e === eras[0]) ? eras[0] : null;
  return { laps, current: same === CURRENT, older: 0, era: same };
}

// Cars whose saved setups an update made unusable: Kunos says so in its notes (AC EVO 0.10: "M4 GT3 setup rework on
// the new suspension model, old setups are out of bounds and incompatible"). A setup file saved before that update
// is flagged on the Setups page (src/setups.js).
export const SETUP_RESETS = [
  { car: 'ks_bmw_m4_gt3', before: ERAS[0].date, era: ERAS[0].id,
    why: 'AC EVO 0.10 reworked this car\'s setup for its new suspension model. Setups saved before then are out of bounds and do not carry over, so start again from the game default.' },
];
/** The reset a saved setup file of carId, last saved at mtime (ms), falls under; null when none. */
export function setupReset(carId, mtime) {
  const r = SETUP_RESETS.find((x) => x.car === String(carId || '').toLowerCase());
  return r && Number.isFinite(mtime) && mtime < r.before ? { era: r.era, why: r.why } : null;
}
