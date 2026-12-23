import * as db from './db.js';
import * as compat from './compat.js';
import * as channels from './channels.js';
import * as notes from './notes.js';
import * as opportunities from './opportunities.js';
import { cornersOnGrid } from './track.js';
import * as trackdata from './trackdata.js';
import * as cornernames from './cornernames.js';
import * as eras from './eras.js';
import { resample, detectCorners, cornerMetrics, lapStats, deltaSeries, buildIdeal, pickIdealCorners, gridStep, CHANNELS,
  lateralOffsets, turnSign, envelope, performanceScore, SCORE_FORMULA, TECHNIQUE, phaseTimes, channelPresence } from './analysis.js';

const comboKey = (m) => `${m.track}|${m.layout}|${m.car}`;
export const parseCombo = (key) => { const [track, layout, car] = key.split('|'); return { track, layout, car }; };

// --- caches -------------------------------------------------------------
const resampleCache = new Map(); // lapId -> {R, meta}, least recently used first
const RESAMPLE_MAX = 300;        // a resampled lap is ~250 kB: this bounds the cache to ~75 MB
const comboCache = new Map();    // comboKey -> {version, best, corners, ideal}
const comboGen = new Map();      // comboKey -> count of invalidations (a result worked out meanwhile is not kept)
const modelCache = new Map();    // 'track|layout' -> track model data | null
let version = 0;
/** The cache generation (bumped by invalidate()): views that keep results add it to their key. */
export const dataVersion = () => version;
const progressCache = new Map(); // comboKey -> {version, value}
// A few numbers per lap taken from its resampled trace (PL3): the time through each corner (the ideal lap) and at
// the sector lines (the HUD). Small, so every lap of a long history fits, and a new lap does not read them all again.
// Key: lap id, then sig (what was measured, on which grid). Lap data never changes once saved; a deleted lap's
// entries are dropped at once (db.onLapDeleted), because SQLite gives its id to the next lap if it was the newest.
const points = new Map();        // lapId -> Map(sig -> value), oldest lap first
const POINTS_MAX = 100000;       // values in all
let pointsCount = 0;
const inflight = new Map();      // comboKey -> running comboInfoAsync promise
const analysisCache = new Map(); // comboKey|window|match -> {version, gen, value} (PL6 lap analysis)
const analysisRuns = new Map();  // the same key -> running lapAnalysisAsync promise
/** Laps changed. With a combo (a new lap): only that track + car is worked out again; without: everything. */
export const invalidate = (combo = null) => {
  // a run that started before the change is not joined by later callers (it would miss the change)
  if (combo) {
    const k = comboKey(combo); comboCache.delete(k); progressCache.delete(k); inflight.delete(k); comboGen.set(k, (comboGen.get(k) || 0) + 1);
    for (const m of [analysisCache, analysisRuns]) for (const a of [...m.keys()]) if (a.startsWith(`${k}|`)) m.delete(a);
    return;
  }
  version++; comboCache.clear(); modelCache.clear(); progressCache.clear(); inflight.clear(); analysisCache.clear(); analysisRuns.clear();
};
/** Drops everything kept for a lap (it was deleted). */
function forgetLap(id) {
  resampleCache.delete(id);
  pointsCount -= points.get(id)?.size ?? 0;
  points.delete(id);
}
db.onLapDeleted(forgetLap);

// Shared track model (edges, centre line, corners, gates) for a track/layout, read from AC EVO's own
// track data (content.kspkg), or null when the game data has no such track (e.g. the mock track).
export function trackModel(track, layout) {
  const key = `${track}|${layout}`;
  if (!modelCache.has(key)) {
    let m = null;
    try { m = trackdata.model(track, layout); } catch (e) { console.error('[tracks]', e.message); }
    modelCache.set(key, m);
  }
  return modelCache.get(key);
}
// Where a layout's timing line is when the game's data does not say (src/trackdata.js startSource): the start of the
// first timed lap seen there, kept in the database.
const startKey = (id, layout) => `trackstart|${id}|${layout}`;
trackdata.setStartSource((id, layout) => {
  try { const kept = JSON.parse(db.getMeta(startKey(id, layout))); if (kept) return kept; } catch { /* look at the laps */ }
  const l = db.listLaps().find((x) => { const h = trackdata.find(x.track, x.layout); return h?.track.id === id && h.layout.key === layout; });
  const b = l && db.getLap(l.id)?.data;
  if (!b?.d?.length) return null;
  const start = { x: b.x[0], z: b.z[0], d: b.d[0] };
  db.setMeta(startKey(id, layout), JSON.stringify(start));
  return start;
});
/** A timed lap started here (x, z, d metres past the line): settles the start of a layout that has none. */
export function learnStart({ track, layout }, start) {
  const m = trackModel(track, layout);
  if (!m || m.startKnown) return;
  db.setMeta(startKey(m.trackId, trackdata.find(track, layout).layout.key), JSON.stringify(start));
  trackdata.forget(m.trackId, trackdata.find(track, layout).layout.key);
  invalidate();
}
function comboLength(meta) {
  // all laps of a combo share one grid; use the length of the best own lap (or the lap itself)
  const laps = db.lapsForCombo(meta.track, meta.layout, meta.car, false);
  const lens = laps.map((l) => l.track_length).filter((x) => x > 0).sort((a, b) => a - b);
  return lens.length ? lens[Math.floor(lens.length / 2)] : meta.track_length;
}

export function getResampled(id) {
  const hit = resampleCache.get(id);
  if (hit) { resampleCache.delete(id); resampleCache.set(id, hit); return hit; } // most recently used last
  const lap = db.getLap(id);
  if (!lap) return null;
  const L = comboLength(lap);
  // scale distance if this lap's length slightly differs (e.g. imported lap)
  const scale = lap.track_length > 0 ? L / lap.track_length : 1;
  const data = scale !== 1 ? { ...lap.data, d: lap.data.d.map((d) => d * scale) } : lap.data;
  const R = resample(data, L, lap.lap_time_ms, gridStep(L));
  const { data: _, ...meta } = lap;
  const entry = { R, meta };
  resampleCache.set(id, entry);
  if (resampleCache.size > RESAMPLE_MAX) resampleCache.delete(resampleCache.keys().next().value);
  return entry;
}

// Works out a track + car: best lap, corners, ideal lap. A generator that yields before each lap it has to read from
// the database (the slow part, ~8 ms a lap): comboInfo runs it in one go, comboInfoAsync lets the telemetry loop
// run in between (PL3: a long history used to hold the 60 Hz loop for seconds).
// Physics eras (src/eras.js): the best and the ideal lap come from laps of the current era (AC EVO 0.10's tyre model)
// once there is one; older laps are left out of them, and info.era / info.olderBest say so.
let eraBests = () => true;
/** eraBests(): whether bests and ideal laps are kept to the current physics era (setting eraBests). */
export function configure({ eraBests: f } = {}) { if (f) eraBests = () => { try { return f() !== false; } catch { return true; } }; }
export const eraBestsOn = () => eraBests();
function* comboSteps(m, key) {
  const valid = db.lapsForCombo(m.track, m.layout, m.car, true).filter((l) => l.valid);
  const picked = eras.pick(valid, { enabled: eraBests() });
  const own = picked.laps;
  const info = { version, key, best: null, corners: [], cornersSource: 'speed', ideal: null, validLaps: valid.length,
    era: { current: picked.current, index: picked.era, label: picked.era == null ? null : eras.eraLabel(picked.era), older: picked.older }, olderBest: null };
  if (!own.length) return info;
  if (picked.older) {
    const all = valid.reduce((a, b) => (b.lap_time_ms < a.lap_time_ms ? b : a));
    if (!own.includes(all)) info.olderBest = { id: all.id, lap_time_ms: all.lap_time_ms, recorded_at: all.recorded_at, era: eras.eraLabel(eras.eraOfLap(all)) };
  }
  const cached = (id) => resampleCache.has(id);
  info.best = own.reduce((a, b) => (b.lap_time_ms < a.lap_time_ms ? b : a));
  if (!cached(info.best.id)) yield;
  const bestE = getResampled(info.best.id);
  // deleted meanwhile (async only): no best for now; the delete invalidated, so this result is not kept
  if (!bestE) { info.best = null; return info; }
  const bestR = bestE.R;
  // corners: the shared track model (same T1..Tn in every car) when recorded, else from this car's best lap
  const model = trackModel(m.track, m.layout);
  if (model?.corners?.length) { info.corners = cornernames.label(cornersOnGrid(model, bestR), cornernames.labelsFor(model)); info.cornersSource = 'track'; } // TL2: corner names
  else info.corners = detectCorners(bestR);
  const sig = `corners|${bestR.n}|${bestR.step}|${info.corners.map((c) => `${c.a}-${c.b}`).join(',')}`;
  cornerSig.set(info, sig);
  const laps = [];
  for (const l of own) {
    if (!hasLapPoints(l.id, sig) && !cached(l.id)) yield;
    const p = lapCornerTimes(info, l.id);
    if (p) laps.push({ id: l.id, dts: p.dts }); // null: deleted meanwhile (the result is not kept: laps changed)
  }
  // only the laps that hold a best corner are read in full
  let gone = false;
  for (const w of pickIdealCorners(laps, info.corners)) if (!cached(w.lap.id)) { yield; if (!getResampled(w.lap.id)) gone = true; }
  info.ideal = gone ? null : buildIdeal(laps, info.corners, { grid: bestR, getR: (lap) => getResampled(lap.id).R });
  return info;
}
export const hasLapPoints = (id, sig) => !!points.get(id)?.has(sig);
/** fn(R) of a lap's resampled trace, kept by lap id + sig; null when the lap does not exist. */
export function lapPoints(id, sig, fn) {
  const kept = points.get(id);
  if (kept?.has(sig)) return kept.get(sig);
  const e = getResampled(id);
  if (!e) return null;
  const v = fn(e.R);
  if (kept) kept.set(sig, v); else points.set(id, new Map([[sig, v]]));
  pointsCount++;
  while (pointsCount > POINTS_MAX && points.size > 1) { const [oldId, m] = points.entries().next().value; pointsCount -= m.size; points.delete(oldId); }
  return v;
}
const cornerSig = new WeakMap(); // comboInfo result -> the sig of its corners
/** A lap's time through each corner of comboInfo's corners: {n (its grid size), dts}; null if the lap does not exist. */
export function lapCornerTimes(info, id) {
  const sig = cornerSig.get(info);
  if (!sig) return null;
  return lapPoints(id, sig, (R) => ({ n: R.n, dts: info.corners.map((c) => R.t[c.b] - R.t[c.a]) }));
}
const fresh = (c) => !!c && c.version === version;
/** True when the track + car is worked out already (comboInfo will not read any lap). */
export const comboReady = (m) => fresh(comboCache.get(comboKey(m)));
export function comboInfo(m) {
  const key = comboKey(m);
  const cached = comboCache.get(key);
  if (fresh(cached)) return cached;
  const steps = comboSteps(m, key);
  let r = steps.next();
  while (!r.done) r = steps.next();
  comboCache.set(key, r.value);
  return r.value;
}

const SLICE_MS = 8; // work this long, then let the event loop (and the 60 Hz telemetry tick) run
const yieldToLoop = () => new Promise((resolve) => setImmediate(resolve));
/** Runs a generator to its end, giving the event loop a turn at its first yield and then whenever SLICE_MS have
 *  passed at one of its yields (so a caller never waits for work it started in the same turn). */
export async function runInSlices(steps) {
  let t = -Infinity, r = steps.next();
  while (!r.done) {
    if (performance.now() - t >= SLICE_MS) { await yieldToLoop(); t = performance.now(); }
    r = steps.next();
  }
  return r.value;
}
/** comboInfo in slices of SLICE_MS: the same result, without holding up the telemetry loop on a long history. */
export function comboInfoAsync(m) {
  const key = comboKey(m);
  const cached = comboCache.get(key);
  if (fresh(cached)) return Promise.resolve(cached);
  if (inflight.has(key)) return inflight.get(key);
  const run = (async () => {
    const v0 = version, g0 = comboGen.get(key) || 0;
    const info = await runInSlices(comboSteps(m, key));
    // laps changed meanwhile: the result is returned but not kept (the next call works it out again)
    if (version === v0 && (comboGen.get(key) || 0) === g0) comboCache.set(key, info);
    return info;
  })().finally(() => { if (inflight.get(key) === run) inflight.delete(key); });
  inflight.set(key, run);
  return run;
}
/** Works out every track + car with laps (or the ones given) in slices, before a page that needs them all. */
export async function warmCombos(combos = null) {
  const list = combos ?? [...new Map(db.listLaps().map((l) => [comboKey(l), l])).values()];
  for (const c of list) {
    if (comboReady(c)) continue;
    try { await comboInfoAsync(c); } catch { /* unreadable lap data: the page itself reports it */ }
  }
}
/** Reads laps into the cache, one per turn of the event loop (the HUD's reference laps). */
export async function warmLaps(ids) {
  for (const id of ids) if (id != null && !resampleCache.has(id)) { await yieldToLoop(); getResampled(id); }
}

// Overview for the laps page: combos with best / ideal / lap counts.
export function overview() {
  const laps = db.listLaps();
  const combos = new Map();
  for (const l of laps) {
    const key = comboKey(l);
    if (!combos.has(key)) combos.set(key, { key, track: l.track, layout: l.layout, car: l.car, laps: 0, lastAt: l.recorded_at });
    combos.get(key).laps++;
  }
  const out = [];
  for (const c of combos.values()) {
    const info = comboInfo(c);
    out.push({ ...c, bestLapId: info.best?.id ?? null, bestMs: info.best?.lap_time_ms ?? null,
      idealMs: info.ideal?.timeMs ?? null, validLaps: info.validLaps, corners: info.corners.length });
  }
  return { combos: out, sessions: db.listSessions(), laps };
}

// Resolve a reference spec: 'best' | 'ideal' | lap id
export function resolveRef(spec, combo) {
  const info = comboInfo(combo);
  if (spec === 'ideal') {
    if (!info.ideal) return null;
    return { id: 'ideal', label: 'Ideal lap', lapTimeMs: info.ideal.timeMs, R: info.ideal.R, sources: info.ideal.sources, info };
  }
  const id = spec === 'best' || !spec ? info.best?.id : Number(spec);
  if (!id) return null;
  const e = getResampled(id);
  if (!e) return null;
  const label = id === info.best?.id ? 'Best lap' : e.meta.source === 'online' ? `${e.meta.driver || 'Online driver'}'s lap` : `Lap #${id}`;
  return { id, label, lapTimeMs: e.meta.lap_time_ms, R: e.R, meta: e.meta, info };
}

const round = (arr, p) => arr.map((v) => Math.round(v * p) / p);
function packTrace(R) {
  return { d: round(R.d, 10), t: round(R.t, 1), spd: round(R.spd, 10), thr: round(R.thr, 1000), brk: round(R.brk, 1000),
    str: round(R.str, 1000), gear: R.gear, rpm: round(R.rpm, 1), x: round(R.x, 100), z: round(R.z, 100),
    glat: round(R.glat, 100), glon: round(R.glon, 100) };
}

// Convert a signed (left +) offset into "+ = towards the outside of the corner" per corner segment.
function toWide(off, corners, turns) {
  const wide = new Array(off.length).fill(0);
  corners.forEach((c, k) => { for (let i = c.a; i <= c.b && i < off.length; i++) wide[i] = -turns[k] * off[i]; });
  return wide;
}

// Used-track-width band around a reference line, from all own valid laps of the combo (cached).
function trackBand(info, ref) {
  info.bands ??= new Map();
  if (info.bands.has(ref.id)) return info.bands.get(ref.id);
  const own = db.lapsForCombo(...info.key.split('|'), true).filter((l) => l.valid)
    .sort((a, b) => b.recorded_at - a.recorded_at).slice(0, 40);
  const offs = own.map((l) => getResampled(l.id)?.R).filter((R) => R && R.n === ref.R.n).map((R) => lateralOffsets(R, ref.R));
  const env = envelope(ref.R, offs);
  const band = { laps: offs.length, left: { x: round(env.left.x, 10), z: round(env.left.z, 10) }, right: { x: round(env.right.x, 10), z: round(env.right.z, 10) },
    source: { left: 'used', right: 'used' } };
  const [track, layout] = info.key.split('|');
  // real track edges from the game's track data replace the used-width band
  const model = trackModel(track, layout);
  if (model) Object.assign(band, { left: model.left, right: model.right, ideal: model.ideal || null, kerbs: model.kerbs || [], source: { left: 'track', right: 'track' } });
  info.bands.set(ref.id, band);
  return band;
}
// What is known about a lap for comparisons (src/compat.js), with its session's type.
function provOf(meta) {
  if (!meta) return null;
  const s = meta.session_id != null ? db.getSession(meta.session_id) : null;
  return compat.provenance(meta, { sessionType: s?.session_type ?? null });
}
/** The reference's provenance: its lap's, or for the ideal lap the laps its corners come from (merged). */
function refProvenance(ref, combo) {
  // read again, not the resample cache's copy: a lap's conditions and aids are added a moment after it is saved
  if (ref.id !== 'ideal') return provOf(db.getLapMeta(ref.id) ?? ref.meta);
  const ids = [...new Set((ref.sources || []).map((s) => s.lapId))];
  const merged = compat.merge(ids.map((id) => provOf(db.getLapMeta(id))).filter(Boolean));
  return merged || { id: 'ideal', car: combo.car, track: combo.track, layout: combo.layout, setup: null };
}
// Full comparison payload for the browser.
export function compare(lapIds, refSpec) {
  const first = getResampled(lapIds[0]);
  if (!first) throw new Error('Lap not found');
  const combo = first.meta;
  const ref = resolveRef(refSpec, combo);
  if (!ref) throw new Error('No reference available (no valid laps for this track/car yet)');
  const corners = ref.info.corners;
  const turns = corners.map((c) => turnSign(ref.R, c.apexIdx));
  const refMetrics = corners.map((c) => cornerMetrics(ref.R, c, new Array(ref.R.n).fill(0)));
  const refProv = refProvenance(ref, combo);
  const laps = lapIds.filter((id) => id !== ref.id).map((id) => {
    const e = getResampled(id);
    if (!e) return null;
    if (e.R.n !== ref.R.n) throw new Error('Laps are from different tracks/layouts');
    const offset = lateralOffsets(e.R, ref.R);
    const wide = toWide(offset, corners, turns);
    return {
      id, meta: e.meta, trace: packTrace(e.R), delta: deltaSeries(e.R, ref.R), stats: lapStats(e.R),
      offset: round(offset, 100), corners: corners.map((c) => cornerMetrics(e.R, c, wide)),
      compat: compat.classify(provOf(db.getLapMeta(id) ?? e.meta), refProv), // PL4.2: can it be compared with the reference, and the caveats
    };
  }).filter(Boolean);
  return {
    combo: { track: combo.track, layout: combo.layout, car: combo.car },
    ref: { id: ref.id, label: ref.label, lapTimeMs: ref.lapTimeMs, meta: ref.meta ?? null, sources: ref.sources ?? null,
      trace: packTrace(ref.R), stats: lapStats(ref.R), corners: refMetrics },
    corners: corners.map((c, k) => ({ n: c.n, name: c.name, label: c.label, apex: Math.round(ref.R.d[c.apexIdx]), start: Math.round(ref.R.d[c.a]), end: Math.round(ref.R.d[c.b]), turn: turns[k] })),
    band: trackBand(ref.info, ref), cornersSource: ref.info.cornersSource,
    bestMs: ref.info.best?.lap_time_ms ?? null, idealMs: ref.info.ideal?.timeMs ?? null, technique: TECHNIQUE,
    laps,
    compat: { level: compat.worst(laps.map((l) => l.compat.level)), basis: compat.basis(combo.car), parts: refProv?.parts ?? null },
  };
}

// Per-lap corner metrics for many laps (consistency page). Baseline = best lap.
export function consistency(combo, session = 'all', includeInvalid = false) {
  const info = comboInfo(combo);
  if (!info.best) throw new Error('No valid laps for this track/car yet');
  const ref = getResampled(info.best.id).R;
  const corners = info.corners;
  const turns = corners.map((c) => turnSign(ref, c.apexIdx));
  const all = db.lapsForCombo(combo.track, combo.layout, combo.car, true).sort((a, b) => a.recorded_at - b.recorded_at);
  const laps = all.filter((l) => (includeInvalid || l.valid) && (session === 'all' || String(l.session_id) === String(session)))
    .map((l) => {
      const R = getResampled(l.id)?.R;
      if (!R || R.n !== ref.n) return null;
      const wide = toWide(lateralOffsets(R, ref), corners, turns);
      return { id: l.id, lapNumber: l.lap_number, sessionId: l.session_id, lapTimeMs: l.lap_time_ms, valid: !!l.valid,
        recordedAt: l.recorded_at, isBest: l.id === info.best.id, corners: corners.map((c) => cornerMetrics(R, c, wide)) };
    }).filter(Boolean);
  const sessionIds = new Set(all.map((l) => l.session_id));
  // the score of the laps in view (invalid ones included: validity is part of it)
  const scored = all.filter((l) => session === 'all' || String(l.session_id) === String(session));
  return {
    combo: { track: combo.track, layout: combo.layout, car: combo.car },
    bestId: info.best.id, bestMs: info.best.lap_time_ms, idealMs: info.ideal?.timeMs ?? null,
    corners: corners.map((c) => ({ n: c.n, name: c.name, label: c.label, apex: Math.round(ref.d[c.apexIdx]) })),
    score: scoreOf(scored, info.ideal?.timeMs), scoreFormula: SCORE_FORMULA, technique: TECHNIQUE,
    compat: compat.mix(scored.filter((l) => includeInvalid || l.valid).map((l) => compat.provenance(l))), // PL4.2: what varies between these laps
    sessions: db.listSessions().filter((s) => sessionIds.has(s.id)).map((s) => ({ id: s.id, startedAt: s.started_at, type: s.session_type })),
    laps,
  };
}

// Performance score (src/analysis.js performanceScore) of db lap rows against the ideal lap.
export const SCORE_LAPS = 10;
export const scoreOf = (rows, idealMs) => performanceScore(rows.map((l) => ({ ms: l.lap_time_ms, valid: !!l.valid })), idealMs);

// Progress over time for one track + car: per driving day (local time) the day's best lap, the all-time
// best and the ideal lap as they stood at the end of that day, and how repeatable the day's laps were.
// "Clean" laps = valid laps within 7 % of the day's best (leaves out laps with a big mistake or traffic).
const CLEAN_WITHIN = 1.07;
export function progress(combo) {
  const pk = comboKey(combo), hit = progressCache.get(pk);
  if (hit && hit.version === version) return hit.value;
  const value = progressNow(combo);
  progressCache.set(pk, { version, value });
  return value;
}
function progressNow(combo) {
  const info = comboInfo(combo);
  const all = db.lapsForCombo(combo.track, combo.layout, combo.car, true).sort((a, b) => a.recorded_at - b.recorded_at);
  const p2 = (n) => String(n).padStart(2, '0');
  const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const byDay = new Map();
  for (const l of all) { const k = dayOf(l.recorded_at); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(l); }
  const corners = info.corners;
  const refN = info.best ? getResampled(info.best.id).R.n : null;
  const cornerBest = corners.map(() => Infinity); // fastest pass of each corner so far (= the ideal lap's parts)
  let allTime = null;
  const days = [];
  for (const [day, laps] of byDay) {
    const valid = laps.filter((l) => l.valid);
    const best = valid.length ? valid.reduce((a, b) => (b.lap_time_ms < a.lap_time_ms ? b : a)) : null;
    const improved = !!best && (allTime == null || best.lap_time_ms < allTime);
    if (improved) allTime = best.lap_time_ms;
    for (const l of valid) {
      const ct = lapCornerTimes(info, l.id); // kept per lap (PL3): a long history is not read again
      if (!ct || ct.n !== refN) continue;
      ct.dts.forEach((dt, k) => { if (dt < cornerBest[k]) cornerBest[k] = dt; });
    }
    const ideal = corners.length && cornerBest.every(Number.isFinite) ? Math.round(cornerBest.reduce((a, b) => a + b, 0)) : null;
    const clean = best ? valid.map((l) => l.lap_time_ms).filter((t) => t <= best.lap_time_ms * CLEAN_WITHIN).sort((a, b) => a - b) : [];
    const mean = clean.length ? clean.reduce((a, b) => a + b, 0) / clean.length : null;
    days.push({
      day, at: laps[0].recorded_at, laps: laps.length, validLaps: valid.length, sessions: new Set(laps.map((l) => l.session_id)).size,
      bestMs: best?.lap_time_ms ?? null, bestLapId: best?.id ?? null, newBest: improved, allTimeBestMs: allTime, idealMs: ideal,
      cleanLaps: clean.length, medianMs: clean.length ? clean[Math.floor((clean.length - 1) / 2)] : null,
      sdMs: clean.length >= 3 ? Math.round(Math.sqrt(clean.reduce((a, b) => a + (b - mean) ** 2, 0) / clean.length)) : null,
    });
  }
  return { combo: { track: combo.track, layout: combo.layout, car: combo.car }, bestMs: info.best?.lap_time_ms ?? null, bestLapId: info.best?.id ?? null,
    idealMs: info.ideal?.timeMs ?? null, laps: all.length, validLaps: all.filter((l) => l.valid).length, cleanWithinPct: Math.round((CLEAN_WITHIN - 1) * 100), days,
    compat: compat.mix(all.filter((l) => l.valid).map((l) => compat.provenance(l))) }; // PL4.2: what varies between the valid laps of the trend
}

// ---------------------------------------------------------------- lap analysis (PL6)
// Corner opportunities, distributions, target lap, trends and the PB explanation of one track + car
// (src/opportunities.js; docs/platform/ANALYSIS.md). On demand only (the Analysis page), worked out in slices
// (runInSlices) and kept until a lap of this track + car changes; the per-lap numbers are kept per lap (lapPoints),
// so a new lap reads only itself.
/** Newest valid laps analysed by default (window 'recent'; docs/DECISIONS.md OD-PL-25). */
export const ANALYSIS_WINDOW = 30;
const PASS_KEYS = ['timeMs', 'entryMs', 'apexMs', 'exitMs', 'brakePoint', 'brakeRelease', 'releaseMs', 'releaseBumps', 'trailM', 'minSpeed', 'exitSpeed',
  'throttlePickup', 'pickupMs', 'holdMs', 'reLifts', 'minGear', 'coastM'];
const PASS_REV = 1; // bump when PASS_KEYS or what they measure change: kept values are then worked out again
/** A lap's numbers for the analysis: {n, has: channels with data, c: [per corner]}; null if the lap does not exist. */
export function lapPasses(info, id) {
  const sig = cornerSig.get(info);
  if (!sig) return null;
  return lapPoints(id, `pl6|${PASS_REV}|${sig}`, (R) => ({ n: R.n, has: channelPresence(R), c: info.corners.map((c) => {
    const m = { ...cornerMetrics(R, c), ...phaseTimes(R, c) };
    return Object.fromEntries(PASS_KEYS.map((k) => [k, m[k] ?? null]));
  }) }));
}
const WINDOWS = new Set(['recent', 'all']), MATCHES = new Set(['any', 'game', 'setup']);
function* analysisSteps(combo, info, { window, match }) {
  const core = channels.evaluate('core', { car: combo.car });
  const base = { combo: { track: combo.track, layout: combo.layout, car: combo.car }, window, match, windowSize: ANALYSIS_WINDOW,
    cornersSource: info.cornersSource, bestMs: info.best?.lap_time_ms ?? null, idealMs: info.ideal?.timeMs ?? null, basis: compat.basis(combo.car) };
  // the pedals, speed and gear are what every number here rests on: never analysed when marked as wrong
  if (core.state === 'unsupported') return { ...base, disabled: `The speed, pedal and gear readings are marked as not matching the game (${core.reason}): no analysis.` };
  const sessionTypes = new Map(db.listSessions().map((s) => [s.id, s.session_type]));
  const prov = (l) => compat.provenance(l, { sessionType: sessionTypes.get(l.session_id) ?? null });
  const valid = db.lapsForCombo(combo.track, combo.layout, combo.car, true).filter((l) => l.valid).sort((a, b) => a.recorded_at - b.recorded_at || a.id - b.id);
  const excluded = [];
  // the newest lap is the anchor: a lap that cannot be compared with it is left out and listed (PL4 classes)
  const anchor = valid.length ? prov(valid[valid.length - 1]) : null;
  const notes0 = [];
  // the automatic gearbox per lap (laps.aids.assists, from the Curb & Apex HUD): 'auto' laps are left out of gear
  // comparisons, 'unknown' ones are labelled; assist readings marked as wrong count as unknown (review fix 2)
  const assistsWrong = channels.status('assists', { car: combo.car }) === 'mismatch';
  const gearboxOf = (l) => gearboxOfLap(l, assistsWrong);
  let set = valid.filter((l) => {
    const k = compat.classify(prov(l), anchor);
    if (k.level !== 'incompatible') return true;
    excluded.push({ id: l.id, reason: k.items.filter((i) => i.level === 'incompatible').map((i) => i.title).join('; ') });
    return false;
  });
  // optional: only laps that match the newest lap's game version or setup (not known on the newest lap: not applied)
  // setups follow compat.classify (review fix 3): pit-box readings marked as wrong = every setup unknown (never a match);
  // not checked yet = the filter is applied and labelled
  const probe = channels.status('setupProbe', { car: combo.car });
  if (match !== 'any') {
    const key = match === 'game' ? (p) => p.game : (p) => (probe === 'mismatch' ? null : p.setup?.id ?? null);
    const want = key(anchor);
    if (want == null) notes0.push(match === 'setup' && probe === 'mismatch' ? 'Setup recognition is marked as not matching the game, so Curb & Apex cannot tell setups apart: the "same setup" filter is not applied and every lap is used.'
      : `Your newest lap has no recorded ${match === 'game' ? 'game version' : 'setup'}: the filter is not applied and every lap is used.`);
    else if (match === 'setup' && probe !== 'verified') notes0.push('"Same setup" rests on setup recognition, which is not checked against the game yet (Setups → Setup recognition): laps on another setup may be among them.');
    if (want != null) set = set.filter((l) => { const ok = key(prov(l)) === want; if (!ok) excluded.push({ id: l.id, reason: match === 'game' ? 'another game version' : 'another setup' }); return ok; });
  }
  const chosen = window === 'all' ? set : set.slice(-ANALYSIS_WINDOW);
  const bestR = getResampled(info.best.id)?.R;
  if (!bestR) return { ...base, disabled: 'The best lap was deleted meanwhile: open the page again.' };
  const refN = bestR.n;
  const sig = `pl6|${PASS_REV}|${cornerSig.get(info)}`;
  const laps = [];
  for (const l of chosen) {
    // a lap's metrics cost ~1-2 ms even when its trace is in memory: a chance to yield before every lap not kept yet
    if (!hasLapPoints(l.id, sig)) yield;
    const p = lapPasses(info, l.id);
    if (!p) continue; // deleted meanwhile (the result is not kept)
    if (p.n !== refN) { excluded.push({ id: l.id, reason: 'recorded on another track length' }); continue; }
    laps.push({ id: l.id, sessionId: l.session_id, recordedAt: l.recorded_at, lapMs: l.lap_time_ms, has: p.has, gearbox: gearboxOf(l), c: p.c });
  }
  // trends: every lap of the set (not only the window), from the corner times kept per lap (PL3)
  const trend = [];
  for (const l of set) {
    if (!hasLapPoints(l.id, cornerSig.get(info)) && !resampleCache.has(l.id)) yield;
    const ct = lapCornerTimes(info, l.id);
    if (ct && ct.n === refN) trend.push({ id: l.id, sessionId: l.session_id, recordedAt: l.recorded_at, lapMs: l.lap_time_ms, dts: ct.dts });
  }
  // the personal best of the set against the best lap before it
  let pb = null;
  if (set.length) {
    const best = set.reduce((a, b) => (b.lap_time_ms < a.lap_time_ms ? b : a));
    const before = set.filter((l) => l.recorded_at < best.recorded_at);
    const prev = before.length ? before.reduce((a, b) => (b.lap_time_ms < a.lap_time_ms ? b : a)) : null;
    const asLap = (l) => {
      const p = lapPasses(info, l.id);
      return p && p.n === refN ? { id: l.id, sessionId: l.session_id, recordedAt: l.recorded_at, lapMs: l.lap_time_ms, has: p.has, gearbox: gearboxOf(l), c: p.c } : null;
    };
    if (!hasLapPoints(best.id, sig)) yield;
    const lapB = asLap(best);
    if (prev && !hasLapPoints(prev.id, sig)) yield;
    const lapP = prev ? asLap(prev) : null;
    if (lapB) pb = { lap: lapB, prev: lapP, compat: lapP ? compat.classify(prov(best), prov(prev)) : null };
  }
  const result = opportunities.analyse({
    corners: info.corners.map((c) => ({ n: c.n, name: c.name, label: c.label, apex: Math.round(bestR.d[c.apexIdx]) })),
    laps, trend, pb, idealMs: info.ideal?.timeMs ?? null, excluded,
  });
  const bookmarks = new Map();
  for (const b of notes.forCombo(combo)) bookmarks.set(b.corner, (bookmarks.get(b.corner) || 0) + 1);
  return { ...base, ...result, note: notes0.length ? notes0.join(' ') : null,
    compat: compat.mix(chosen.map(prov)), // what varies between the analysed laps (PL4.2)
    noGear: laps.filter((l) => !l.has.gear).length,
    gearbox: { auto: laps.filter((l) => l.gearbox === 'auto').length, unknown: laps.filter((l) => l.gearbox === 'unknown').length },
    bookmarks: Object.fromEntries(bookmarks) };
}
/** The lap analysis of a track + car, worked out in slices (and kept until its laps change). */
export function lapAnalysisAsync(combo, opts = {}) {
  const window = WINDOWS.has(opts.window) ? opts.window : 'recent', match = MATCHES.has(opts.match) ? opts.match : 'any';
  // what the channels are worth is part of the key: a changed check (Setups, /api/channels) gives a new result (review fix 7)
  const st = ['core', 'setupProbe', 'assists'].map((g) => channels.status(g, { car: combo.car })).join(',');
  const ck = comboKey(combo), key = `${ck}|${window}|${match}|${st}`;
  const hit = analysisCache.get(key);
  if (hit && hit.version === version && hit.gen === (comboGen.get(ck) || 0)) return Promise.resolve(hit.value);
  if (analysisRuns.has(key)) return analysisRuns.get(key);
  const run = (async () => {
    // laps of this car + track changed while it ran: worked out again, so no caller gets a stale result (review fix 7);
    // after 3 tries (laps changing all the time) the last result is returned, not kept
    for (let attempt = 1; ; attempt++) {
      const v0 = version, g0 = comboGen.get(ck) || 0;
      const info = await comboInfoAsync(combo);
      if (!info.best) throw new Error('No valid laps for this track/car yet');
      const value = await runInSlices(analysisSteps(combo, info, { window, match }));
      if (version === v0 && (comboGen.get(ck) || 0) === g0) { analysisCache.set(key, { version: v0, gen: g0, value }); return value; }
      if (attempt >= 3) return value;
    }
  })().finally(() => { if (analysisRuns.get(key) === run) analysisRuns.delete(key); });
  analysisRuns.set(key, run);
  return run;
}

// ---------------------------------------------------------------- practice drills (PL7)
// The passes of one corner for a practice drill (src/drills.js, src/practice.js): the drill's metric and the corner
// time of each valid own lap, from the same per-lap numbers as the lap analysis (lapPasses, kept per lap), worked out
// in slices. The corner is found again by its apex (the corners come from the best lap, which can change).
const APEX_MATCH_M = 40;
/** Index of the corner whose apex is nearest want.apex (within APEX_MATCH_M; the same name wins a tie), or -1. */
export function matchCorner(corners, want) {
  let best = -1, bestD = Infinity;
  corners.forEach((c, k) => {
    const d = Math.abs(c.apex - want.apex);
    if (d <= APEX_MATCH_M && (d < bestD || (d === bestD && c.name === want.name))) { best = k; bestD = d; }
  });
  return best;
}
const gearboxOfLap = (l, assistsWrong) => {
  if (assistsWrong) return 'unknown';
  let a = null; try { a = typeof l.aids === 'string' ? JSON.parse(l.aids) : l.aids; } catch { /* old row */ }
  const g = a?.assists?.gearbox;
  return g === true ? 'auto' : g === false ? 'manual' : 'unknown';
};
function* drillSteps(combo, info, spec, opts) {
  const none = (reason) => ({ found: false, reason, passes: [], excluded: [] });
  if (channels.evaluate('core', { car: combo.car }).state === 'unsupported') return none('The speed, pedal and gear readings are marked as not matching the game: drills cannot be checked.');
  const bestR = getResampled(info.best.id)?.R;
  if (!bestR) return none('The best lap was deleted meanwhile: try again.');
  const refN = bestR.n;
  const k = matchCorner(info.corners.map((c) => ({ name: c.name, label: c.label, apex: Math.round(bestR.d[c.apexIdx]) })), spec.corner);
  if (k < 0) return none(`${spec.corner.name} is not found on this track's corner list any more (the corners come from your best lap, which changed).`);
  const assistsWrong = channels.status('assists', { car: combo.car }) === 'mismatch';
  let laps = db.lapsForCombo(combo.track, combo.layout, combo.car, true).filter((l) => l.valid);
  if (opts.ids) { const want = new Set(opts.ids); laps = laps.filter((l) => want.has(l.id)); }
  if (opts.since != null) laps = laps.filter((l) => l.recorded_at >= opts.since);
  laps.sort((a, b) => a.recorded_at - b.recorded_at || a.id - b.id);
  if (opts.newest) laps = laps.slice(-opts.newest);
  const excluded = [], passes = [];
  const sig = `pl6|${PASS_REV}|${cornerSig.get(info)}`;
  for (const l of laps) {
    // a game update can change grip and braking: before / after across versions is not a fair check (OD-PL-34);
    // a lap whose version was not recorded never counts as the same version (PL4: unknown never matches; review fix 3)
    let game = null; try { game = JSON.parse(l.cond || 'null')?.game ?? null; } catch { /* old row */ }
    if (!game) { excluded.push({ id: l.id, reason: 'game version not recorded' }); continue; }
    if (game !== opts.game) { excluded.push({ id: l.id, reason: 'another game version' }); continue; }
    if (!hasLapPoints(l.id, sig)) yield;
    const p = lapPasses(info, l.id);
    if (!p) continue; // deleted meanwhile
    if (p.n !== refN) { excluded.push({ id: l.id, reason: 'recorded on another track length' }); continue; }
    const c = p.c[k];
    let v = c?.[spec.key];
    if (spec.channel === 'brake' && p.has.brake === false) v = null;
    if (spec.channel === 'throttle' && p.has.throttle === false) v = null;
    if (spec.channel === 'gear' && (p.has.gear === false || gearboxOfLap(l, assistsWrong) === 'auto' || !(v > 0))) v = null;
    if (v == null || !Number.isFinite(v) || !Number.isFinite(c.timeMs)) { excluded.push({ id: l.id, reason: `no ${spec.channel || 'usable'} reading at this corner` }); continue; }
    passes.push({ lapId: l.id, sessionId: l.session_id ?? null, at: l.recorded_at, v, timeMs: Math.round(c.timeMs) });
  }
  return { found: true, corner: info.corners[k].name, passes, excluded };
}
/**
 * A drill's corner passes: spec {corner: {name, apex}, key, channel}; opts {ids, since, newest, game}.
 * -> {found, reason?, corner, passes: [{lapId, sessionId, at, v, timeMs}], excluded: [{id, reason}]}
 */
export async function drillPassesAsync(combo, spec, opts = {}) {
  const info = await comboInfoAsync(combo);
  if (!info.best) return { found: false, reason: 'No valid laps for this track/car any more.', passes: [], excluded: [] };
  return runInSlices(drillSteps(combo, info, spec, opts));
}
/**
 * The corners of a car + track now ([{name, apex}], apex in metres on the best lap), for finding a drill's corner
 * again by its apex: corner names are positions (T1, T2 …), so a new best lap with one more corner renames the ones
 * after it (PL7 review fix 1). [] without a best lap.
 */
export async function cornerListAsync(combo) {
  const info = await comboInfoAsync(combo);
  const R = info.best ? getResampled(info.best.id)?.R : null;
  return R ? info.corners.map((c) => ({ name: c.name, label: c.label, apex: Math.round(R.d[c.apexIdx]) })) : [];
}
/** The provenance of laps (PL4), for the mix of a drill's before and after laps. */
export function lapProvenance(ids) {
  const types = new Map(db.listSessions().map((s) => [s.id, s.session_type]));
  return ids.map((id) => db.getLapMeta(id)).filter(Boolean).map((l) => compat.provenance(l, { sessionType: types.get(l.session_id) ?? null }));
}

// ---------------------------------------------------------------- home dashboard
// targets of the previous report this one checked: unknown kinds (met null) do not count either way
const lastCheck = (pt) => { const known = (pt?.items || []).filter((t) => t.met === true || t.met === false); return known.length ? { met: known.filter((t) => t.met).length, of: known.length } : null; };
// Everything the home page shows, from the stored laps and session reports only: totals, recent sessions, personal
// records per track + car, the best lap per driving day for the most driven combos, and the open practice targets.
// No number is made up: a value that does not exist (no report, no valid lap) is null and the page says so.
const DAY_MS = 86400e3;
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function dashboard({ now = Date.now(), recent = 5, trends = 3, trendDays = 20 } = {}) {
  const laps = db.listLaps().filter((l) => l.source === 'local');
  const valid = laps.filter((l) => l.valid);
  const bySession = new Map();
  for (const l of laps) if (l.session_id != null) { if (!bySession.has(l.session_id)) bySession.set(l.session_id, []); bySession.get(l.session_id).push(l); }
  const reports = new Map(db.listReports().map((r) => [r.sessionId, r.data]));

  const totals = {
    laps: laps.length, validLaps: valid.length, sessions: bySession.size,
    combos: new Set(laps.map(comboKey)).size, days: new Set(laps.map((l) => dayKey(l.recorded_at))).size,
    drivingMs: laps.reduce((a, l) => a + (l.lap_time_ms || 0), 0),
    last7: laps.filter((l) => now - l.recorded_at < 7 * DAY_MS).length, last30: laps.filter((l) => now - l.recorded_at < 30 * DAY_MS).length,
    lastAt: laps.length ? Math.max(...laps.map((l) => l.recorded_at)) : null,
  };

  // personal records: per track + car, the best valid lap and the ideal lap (best corners stitched together)
  const combos = new Map(), lapsBy = new Map(); // lapsBy: comboKey -> laps, newest first
  for (const l of [...laps].sort((a, b) => b.recorded_at - a.recorded_at)) {
    const k = comboKey(l);
    if (!lapsBy.has(k)) lapsBy.set(k, []);
    lapsBy.get(k).push(l);
    if (!combos.has(k)) combos.set(k, { key: k, track: l.track, layout: l.layout, car: l.car, laps: 0, validLaps: 0, lastAt: 0, best: null });
    const c = combos.get(k);
    c.laps++; c.lastAt = Math.max(c.lastAt, l.recorded_at);
    if (l.valid) {
      c.validLaps++; if (!c.best || l.lap_time_ms < c.best.lap_time_ms) c.best = l;
      // physics eras (src/eras.js): the best on the current physics too
      if (eras.eraOfLap(l) === eras.CURRENT && (!c.eraBest || l.lap_time_ms < c.eraBest.lap_time_ms)) c.eraBest = l;
    }
  }
  const records = [...combos.values()].sort((a, b) => b.lastAt - a.lastAt).map((c) => {
    let idealMs = null, gainBaseMs = null;
    // the ideal lap and the best it is set against come from the same laps (one physics era, src/eras.js)
    try { const info = c.best ? comboInfo(c) : null; idealMs = info?.ideal?.timeMs ?? null; gainBaseMs = info?.best?.lap_time_ms ?? null; } catch { /* lap data unreadable: no ideal */ }
    // the score of the last laps driven here
    const score = scoreOf((lapsBy.get(c.key) || []).slice(0, SCORE_LAPS), idealMs);
    return { key: c.key, track: c.track, layout: c.layout, car: c.car, laps: c.laps, validLaps: c.validLaps, lastAt: c.lastAt,
      bestMs: c.best?.lap_time_ms ?? null, bestLapId: c.best?.id ?? null, bestAt: c.best?.recorded_at ?? null, idealMs, gainBaseMs, score,
      // the all-time best is from older physics: say which, and the best on the current physics (null = none yet)
      bestEra: c.best && eras.eraOfLap(c.best) !== eras.CURRENT ? eras.eraLabel(eras.eraOfLap(c.best)) : null,
      eraBestMs: c.best && eras.eraOfLap(c.best) !== eras.CURRENT ? c.eraBest?.lap_time_ms ?? null : null };
  });

  // recent sessions: the report's summary when there is one, else what the laps say
  const sessions = db.listSessions().filter((s) => bySession.has(s.id)).sort((a, b) => b.started_at - a.started_at).slice(0, recent).map((s) => {
    const ls = bySession.get(s.id), r = reports.get(s.id);
    const v = ls.filter((l) => l.valid);
    return { id: s.id, track: s.track, layout: s.layout, car: s.car, startedAt: s.started_at, laps: ls.length, validLaps: v.length,
      bestMs: v.length ? Math.min(...v.map((l) => l.lap_time_ms)) : null, report: r ? {
        avgCleanMs: r.average?.cleanMs ?? null, consistency: r.consistency?.score ?? null, newPb: !!r.improvement?.newPb,
        bestDeltaMs: r.improvement?.bestDeltaMs ?? null, weakest: (r.corners?.weakest || []).map((w) => w.name).slice(0, 3) } : null };
  });

  // trends: the most driven combos of the last 60 days (else of all time), best lap per driving day
  const since = now - 60 * DAY_MS;
  const recentBy = new Map();
  for (const l of laps) if (l.recorded_at >= since) recentBy.set(comboKey(l), (recentBy.get(comboKey(l)) || 0) + 1);
  const busy = [...combos.values()].map((c) => ({ c, n: recentBy.get(c.key) || 0 }))
    .sort((a, b) => b.n - a.n || b.c.laps - a.c.laps).filter((x) => x.c.validLaps > 0).slice(0, trends);
  const trendList = busy.map(({ c }) => {
    const p = progress(c);
    // the first driving day sets the first best: it is not shown as a new personal best
    const firstDay = p.days.find((d) => d.bestMs != null)?.day;
    const days = p.days.filter((d) => d.bestMs != null).slice(-trendDays).map((d) => ({ day: d.day, bestMs: d.bestMs, newBest: d.newBest && d.day !== firstDay, laps: d.laps }));
    return { key: c.key, track: c.track, layout: c.layout, car: c.car, bestMs: p.bestMs, idealMs: p.idealMs, days };
  });

  // open practice targets: the newest report per combo, for the 3 most recently driven combos; a report has no
  // check of its own targets yet (the next session's report checks them)
  const latestReport = new Map();
  for (const [sid, r] of reports) {
    const k = comboKey(r.combo || {});
    const at = r.startedAt ?? 0;
    if (!latestReport.has(k) || latestReport.get(k).at < at) latestReport.set(k, { sid, at, r });
  }
  const targets = [...latestReport.values()].sort((a, b) => b.at - a.at).slice(0, 3)
    .filter((x) => Array.isArray(x.r.targets) && x.r.targets.length)
    .map((x) => ({ sessionId: x.sid, startedAt: x.at, track: x.r.combo.track, layout: x.r.combo.layout, car: x.r.combo.car,
      targets: x.r.targets.map((t) => ({ kind: t.kind, text: t.text })),
      lastCheck: lastCheck(x.r.prevTargets) }));

  // PL5: recent progress and one next step, worked out from the lists above (no further read)
  const recentProgress = progressSummary(records, lapsBy, now);
  const nextAction = nextStep(sessions[0] ?? null, records);

  // Home hero: the last session's car and track, its record there and the shape of the track (from your best lap)
  const heroCombo = sessions[0] ? records.find((c) => c.key === comboKey(sessions[0])) ?? null : null;
  const hero = heroCombo ? { key: heroCombo.key, bestMs: heroCombo.bestMs, idealMs: heroCombo.idealMs, bestAt: heroCombo.bestAt,
    laps: heroCombo.laps, outline: trackOutline(heroCombo.bestLapId) } : null;

  return { generatedAt: now, scoreFormula: SCORE_FORMULA, scoreLaps: SCORE_LAPS, totals, recentSessions: sessions, records, trends: trendList, targets, recentProgress, nextAction, hero };
}

// The track drawn from one lap's car positions (x/z), about 240 points in a 0..1000 box, north up as in the game's
// map (z down the page). null when the lap has no positions (an imported lap without them) or can't be read.
const outlineCache = new Map();
export function trackOutline(lapId, n = 240) {
  if (lapId == null) return null;
  if (outlineCache.has(lapId)) return outlineCache.get(lapId);
  let out = null;
  try {
    const R = getResampled(lapId)?.R;
    const xs = R?.x, zs = R?.z;
    if (xs?.length > 10 && zs?.length === xs.length) {
      const step = Math.max(1, Math.floor(xs.length / n));
      const pts = [];
      for (let i = 0; i < xs.length; i += step) if (Number.isFinite(xs[i]) && Number.isFinite(zs[i])) pts.push([xs[i], zs[i]]);
      const minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0]));
      const minZ = Math.min(...pts.map((p) => p[1])), maxZ = Math.max(...pts.map((p) => p[1]));
      const span = Math.max(maxX - minX, maxZ - minZ);
      if (pts.length > 10 && span > 50) { // a lap that went nowhere (or a pit-lane stub) is not a track
        const k = 1000 / span, ox = (1000 - (maxX - minX) * k) / 2, oz = (1000 - (maxZ - minZ) * k) / 2;
        out = { w: 1000, h: 1000, points: pts.map(([x, z]) => [Math.round(ox + (x - minX) * k), Math.round(oz + (maxZ - z) * k)]) };
      }
    }
  } catch { out = null; }
  if (outlineCache.size > 50) outlineCache.clear();
  outlineCache.set(lapId, out);
  return out;
}

// Recent progress (PL5): over the last 30 days, the cars and tracks driven and on how many of them a new personal best
// was set: the best lap is in the window and there were valid laps there before the window (so a first visit, or
// a car and track first driven this month, is not counted as progress).
function progressSummary(records, lapsBy, now) {
  const since = now - 30 * DAY_MS;
  const driven = records.filter((c) => c.lastAt >= since);
  const pbs = driven.filter((c) => c.bestAt != null && c.bestAt >= since && (lapsBy.get(c.key) || []).some((l) => l.valid && l.recorded_at < since))
    .map((c) => ({ key: c.key, track: c.track, layout: c.layout, car: c.car, bestMs: c.bestMs, bestAt: c.bestAt }));
  return { days: 30, combos: driven.length, newBests: pbs.length, latest: pbs.sort((a, b) => b.bestAt - a.bestAt).slice(0, 3) };
}

// One next step (PL5), from the last session's car and track only, with the evidence it rests on. Rules in order:
// 1. the last session has no report: too short (fewer than 3 laps or none valid) -> drive a longer session; long
//    enough -> open it (reports of older sessions are made when opened);
// 2. its report names weakest corners and an ideal lap exists: compare best against ideal, at the weakest corner;
// 3. an ideal lap faster than the best: compare best against ideal;
// 4. otherwise: see the trend on the Progress page.
// Every number quoted is one of the stored values; nothing is estimated. null when there is no session.
export function nextStep(last, records) {
  if (!last) return null;
  const rec = records.find((r) => r.key === comboKey(last));
  const where = { track: last.track, layout: last.layout, car: last.car };
  const key = encodeURIComponent(comboKey(last));
  if (!last.report && last.laps >= 3 && last.validLaps >= 1) {
    return { kind: 'report', ...where, text: "Open your last session's report",
      evidence: `Your last session (${last.laps} laps, ${last.validLaps} valid) has no report yet: it is made when you open it, with its weakest corners and practice targets.`,
      href: `#/report?session=${last.id}&tab=report`, label: 'Open the report' };
  }
  if (!last.report) {
    return { kind: 'longer', ...where, text: 'Drive a session of 3 laps or more, with at least one valid lap',
      evidence: `Your last session had ${last.laps} lap${last.laps === 1 ? '' : 's'}${last.validLaps !== last.laps ? `, ${last.validLaps} valid` : ''}: a session report, with its weakest corners and practice targets, needs 3 laps or more, one of them valid.`,
      href: '#/race', label: 'Set up a session' };
  }
  const gap = rec?.bestMs != null && rec?.idealMs != null ? rec.bestMs - rec.idealMs : null;
  const weakest = last.report.weakest || [];
  if (rec?.bestLapId && gap != null && gap > 0 && weakest.length) {
    return { kind: 'corner', ...where, corner: weakest[0], gapMs: gap, text: `Compare your best lap with your ideal lap, starting at ${weakest[0]}`,
      evidence: `Your ideal lap (your best corners put together) is ${(gap / 1000).toFixed(3)} s faster than your best lap. Your last session's weakest corner${weakest.length === 1 ? ' was' : 's were'} ${weakest.join(', ')}.`,
      href: `#/compare?laps=${rec.bestLapId}&ref=ideal&c=${encodeURIComponent(weakest[0])}`, label: 'Open the comparison' };
  }
  if (rec?.bestLapId && gap != null && gap > 0) {
    return { kind: 'ideal', ...where, gapMs: gap, text: 'Compare your best lap with your ideal lap',
      evidence: `Your ideal lap (your best corners put together) is ${(gap / 1000).toFixed(3)} s faster than your best lap here.`,
      href: `#/compare?laps=${rec.bestLapId}&ref=ideal`, label: 'Open the comparison' };
  }
  return { kind: 'progress', ...where, text: 'Look at your trend on this car and track',
    // only what is known is claimed (review): best = ideal needs both values
    evidence: rec?.bestMs == null ? 'No valid lap here yet: the Progress page shows your laps as they come.'
      : rec.idealMs == null ? 'Curb & Apex has no ideal lap for this car and track yet, so there is nothing to compare your best lap with: the Progress page shows your best lap per driving day.'
        : 'Your best lap matches your ideal lap here: the trend shows whether your typical laps are catching up.',
    href: `#/progress?combo=${key}`, label: 'Progress' };
}

export { CHANNELS };
