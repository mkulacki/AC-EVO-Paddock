// Direct starts. AC EVO has a launch option, -startup_season=<name>, that boots straight into the session described by
// <Saved Games\ACE>\<name>.seasondefinition.json: no intro, no menus. Tested 2026-12-14 on 0.10.1: the pit screen came
// 25-30 s after launch, against 45-65 s through the menus. The "=" form is needed; "-startup_season <name>" makes the
// game quit at once.
//
// The game writes that same JSON (last_season.seasondefinition.json) each time a session starts. Curb & Apex keeps parts of
// those files (data/seasons) and builds new ones from them:
//  - Practice: the session of a captured practice at that track and layout, the car of any captured single-car session
//    with that car, and the conditions (weather, grip) of a captured session with the same ones. The time of day,
//    the time speed and the length are then written in.
//  - Race / Race weekend: only an exact repeat of a setup Curb & Apex started before, kept as the game saved it.
//    The AI grid, rules and sessions are too many parts to put together safely.
// Anything else (the first time at a track or with a car, the game already running) goes through the menus as before.
// The game saves that session too, so the next start of it is direct.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './db.js';
import { ACE } from './gamebridge.js';
import { writeJsonAtomic } from './jsonfile.js';

export const SEASON_NAME = 'paddock_start'; // the file Curb & Apex starts from: <ACE>\paddock_start.seasondefinition.json
export const LAST_SEASON = 'last_season.seasondefinition.json';
const DIR = path.join(DATA_DIR, 'seasons');
const PART = { tracks: 'tracks', cars: 'cars', conditions: 'conditions', exact: 'exact' };
const EXACT_KEEP = 60; // exact repeats kept (the oldest go first)
const PENDING_MS = 3 * 60 * 1000; // a session started through the menus is matched with the game's save within this

const slug = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'x';
const base = (p) => (p ? path.win32.basename(String(p)).replace(/\.[^.]+$/, '') : null);
const fileOf = (part, key) => path.join(DIR, part, `${key}.json`);
const readPart = (part, key) => { try { return JSON.parse(fs.readFileSync(fileOf(part, key), 'utf8')); } catch { return null; } };
function writePart(part, key, value) {
  fs.mkdirSync(path.join(DIR, part), { recursive: true });
  writeJsonAtomic(fileOf(part, key), value);
}

export const trackKey = (track, layout) => `${slug(track)}__${slug(layout)}`;
export const carKey = (id, mech, visual) => `${slug(id)}__${slug(mech)}__${slug(visual)}`;
export const condKey = (weatherType, dynamic, grip) => `${slug(weatherType)}__${dynamic ? 'dynamic' : 'static'}__${slug(grip)}`;

/** What a season file holds, as far as Curb & Apex needs it (null when it is not one the game wrote for a solo session). */
export function describe(j) {
  const ev = j?.event_map?.['0'];
  const s = ev?.session_map?.['0'];
  const cars = j?.entrylist?.cars;
  if (!s?.scene || !Array.isArray(cars) || !cars.length) return null;
  const car = cars[0]?.car_final_states?.[0];
  const results = Object.values(j.event_results_map || {}).flatMap((e) => Object.values(e?.session_results_map || {}));
  return {
    mode: j.gamemode_type || null,
    track: s.scene.track_content_data?.name || null,
    layout: s.scene.track_layout_name || null,
    carId: String(car?.car_data || '').match(/content\\cars\\([^\\]+)\\/i)?.[1]?.toLowerCase() || null,
    mech: base(car?.body?.path), visual: base(car?.body?.design),
    cars: cars.length,
    events: Object.keys(j.event_map || {}).length,
    sessions: Object.keys(ev.session_map || {}).length,
    weatherType: s.weather_type || null,
    dynamic: !s.weather?.static_data,
    grip: s.initial_grip || null,
    // a session not driven yet: the game saves the file again later on, with results and the next session's id
    fresh: !j.season_cache?.current_session_id && !j.season_cache?.current_event_id
      && results.every((r) => !Object.keys(r?.car_result || {}).length && !(r?.platform_race_leaderboard?.lines || []).length),
  };
}

const singlePractice = (d) => d.mode === 'GameModeType_PRACTICE' && d.cars === 1 && d.events === 1 && d.sessions === 1;

// ---------------------------------------------------------------- keeping what the game wrote

let pending = null; // a race / weekend Curb & Apex started through the menus: {key, track, layout, carId, at}

/** A session Curb & Apex started through the menus: its season file is kept for an exact repeat (races and weekends). */
export function expect(direct) {
  if (!direct?.exactKey || direct.mode === 'practice') return;
  pending = { key: direct.exactKey, track: direct.track, layout: direct.layout, carId: direct.car?.id || null, at: Date.now() };
}

/**
 * The game just saved its season file (log line "SeasonDefinition saved into ..."): keep the parts of a session that
 * has not been driven yet. Returns what was kept, for the log and the tests.
 */
export function capture(file = path.join(ACE, LAST_SEASON)) {
  let j;
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  const d = describe(j);
  if (!d?.fresh || !d.track || !d.layout || !d.carId) return null;
  delete j.wip_player_car; // written by the game while it loads; a file from the menus has none
  const kept = [];
  if (singlePractice(d)) {
    writePart(PART.tracks, trackKey(d.track, d.layout), { at: Date.now(), info: d, season: j });
    kept.push('track');
    const s = j.event_map['0'].session_map['0'];
    writePart(PART.conditions, condKey(d.weatherType, d.dynamic, d.grip), { at: Date.now(),
      conditions: { weather: s.weather, weather_type: s.weather_type, initial_grip: s.initial_grip, dynamic_track_condition: s.dynamic_track_condition } });
    kept.push('conditions');
  }
  if (d.cars === 1 && d.events === 1) {
    const em = j.event_mutable_data?.['0'];
    const sessionCar = Object.values(em?.session_mutable_data || {})[0]?.cars;
    if (Array.isArray(em?.cars) && Array.isArray(sessionCar)) {
      writePart(PART.cars, carKey(d.carId, d.mech, d.visual), { at: Date.now(), info: { carId: d.carId, mech: d.mech, visual: d.visual },
        car: { entry: j.entrylist.cars, drivers: j.entrylist.drivers, competitors: j.entrylist.competitors, event: em.cars, session: sessionCar } });
      kept.push('car');
    }
  }
  if (pending && Date.now() - pending.at < PENDING_MS && slug(pending.track) === slug(d.track) && slug(pending.layout) === slug(d.layout)
    && (!pending.carId || pending.carId === d.carId)) {
    writePart(PART.exact, pending.key, { at: Date.now(), info: d, season: j });
    kept.push('exact');
    pruneExact();
  }
  pending = null;
  return { ...d, kept };
}

function pruneExact() {
  try {
    const dir = path.join(DIR, PART.exact);
    const files = fs.readdirSync(dir).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const { f } of files.slice(EXACT_KEEP)) fs.rmSync(path.join(dir, f), { force: true });
  } catch { /* nothing kept yet */ }
}

// ---------------------------------------------------------------- building a session for a start

/** Same setup, same key: what the menus would set (the order's steps) plus the car. */
export function exactKey(order) {
  return crypto.createHash('sha1').update(JSON.stringify({ car: order.car || null, steps: order.steps || [] })).digest('hex').slice(0, 20);
}

function newestCar(c) {
  let dir;
  try { dir = fs.readdirSync(path.join(DIR, PART.cars)); } catch { return null; }
  const prefix = `${slug(c.id)}__`;
  let best = null;
  for (const f of dir) {
    if (!f.startsWith(prefix) || !f.endsWith('.json')) continue;
    const p = readPart(PART.cars, f.slice(0, -5));
    if (!p?.car || slug(p.info?.carId) !== slug(c.id)) continue;
    if (c.mech && slug(p.info.mech) !== slug(c.mech)) continue;
    if (c.visual && slug(p.info.visual) !== slug(c.visual)) continue;
    if (!best || p.at > best.at) best = p;
  }
  return best;
}

/**
 * The season file for a start, or why there is none (then the menus are used).
 * direct: {mode, track, layout, car: {id, mech, visual}, minuteOfDay, mult, practiceMs, weather, dynamic, grip, exactKey}
 */
export function build(direct) {
  if (!direct?.track || !direct.layout || !direct.car?.id) return { season: null, why: 'no car or track' };
  if (direct.mode !== 'practice') {
    const x = direct.exactKey && readPart(PART.exact, direct.exactKey);
    return x?.season ? { season: x.season, how: 'exact' } : { season: null, why: 'not started with this setup before' };
  }
  const t = readPart(PART.tracks, trackKey(direct.track, direct.layout));
  if (!t?.season) return { season: null, why: `no practice at ${direct.track} ${direct.layout} yet` };
  const j = structuredClone(t.season);
  const s = j.event_map['0'].session_map['0'];

  const have = t.info || {};
  const sameCar = slug(have.carId) === slug(direct.car.id) && (!direct.car.mech || slug(have.mech) === slug(direct.car.mech))
    && (!direct.car.visual || slug(have.visual) === slug(direct.car.visual));
  if (!sameCar) {
    const c = newestCar(direct.car);
    if (!c) return { season: null, why: `no session with this car yet` };
    j.entrylist.cars = structuredClone(c.car.entry);
    if (c.car.drivers) j.entrylist.drivers = structuredClone(c.car.drivers);
    if (c.car.competitors) j.entrylist.competitors = structuredClone(c.car.competitors);
    const em = j.event_mutable_data['0'];
    em.cars = structuredClone(c.car.event);
    for (const k of Object.keys(em.session_mutable_data || {})) em.session_mutable_data[k].cars = structuredClone(c.car.session);
  }

  const wantWeather = direct.weather, wantGrip = direct.grip, wantDyn = !!direct.dynamic;
  if (s.weather_type !== wantWeather || s.initial_grip !== wantGrip || !s.weather?.static_data !== wantDyn) {
    const w = readPart(PART.conditions, condKey(wantWeather, wantDyn, wantGrip));
    if (!w?.conditions) return { season: null, why: 'these conditions not driven yet' };
    const keepTime = s.weather?.initial_date_time;
    Object.assign(s, structuredClone(w.conditions));
    if (keepTime) s.weather.initial_date_time = keepTime;
  }

  const m = Math.max(0, Math.min(1435, Math.round(Number(direct.minuteOfDay) || 0)));
  s.weather.initial_date_time = { ...(s.weather.initial_date_time || {}), hour: Math.floor(m / 60), minute: m % 60, second: 0 };
  if (Number(direct.mult) > 0) s.weather.time_multiplier = Number(direct.mult);
  if (Number(direct.practiceMs) > 0 && s.specialization?.base) s.specialization.base.session_duration_ms = Number(direct.practiceMs);
  return { season: j, how: sameCar ? 'track' : 'track+car' };
}

/** Writes the season file the game is then started with (-startup_season=paddock_start). */
export function install(season, aceDir = ACE) {
  const file = path.join(aceDir, `${SEASON_NAME}.seasondefinition.json`);
  writeJsonAtomic(file, season);
  return file;
}

/** For the Race tab: can this start skip the menus? */
export function canBuild(direct) {
  const r = build(direct);
  return { direct: !!r.season, why: r.why || null };
}
