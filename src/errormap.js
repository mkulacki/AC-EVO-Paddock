// Error map: where laps of one track + car go wrong (the lap became invalid, or the car nearly stopped after a spin or
// crash), per corner, and how those laps differ from the clean ones there. Also laps cut short by a restart or by
// leaving the track session: the recorder keeps only the place and speed of their first error (lap_incidents).
// Track limits come from the game's own "lap valid" flag: the moment it goes off is where the lap was lost.
import * as db from './db.js';
import * as svc from './service.js';
import { comboOf } from './brakemarks.js';

const STOP_KMH = 12, MOVING_KMH = 60; // nearly stopped, after having been moving (a standing start is no error)

/** The first error of a lap's samples: {kind: 'limits' | 'stop', d, x, z, kmh}, or null. */
export function lapError(b) {
  const n = b?.d?.length ?? 0;
  let last = -1; // last sample at speed: where a spin or crash began
  for (let i = 0; i < n; i++) {
    const at = (kind, j) => ({ kind, d: b.d[j], x: b.x[j], z: b.z[j], kmh: Math.round(b.spd[j]) });
    if (i && b.ok && !b.ok[i] && b.ok[i - 1]) return at('limits', i);
    if (b.spd[i] >= MOVING_KMH) last = i;
    else if (last >= 0 && b.spd[i] < STOP_KMH) return at('stop', last);
  }
  return null;
}

/** Index of the corner a distance belongs to; corners: [{aD, bD, apexD}] over a lap of L metres. */
export function cornerOf(corners, d, L) {
  const inside = corners.findIndex((c) => d >= c.aD && d < c.bD);
  if (inside >= 0 || !corners.length) return inside;
  const gap = (c) => { const x = Math.abs(d - c.apexD); return Math.min(x, L - x); };
  return corners.reduce((best, c, i) => (gap(c) < gap(corners[best]) ? i : best), 0);
}

const known = new Map(); // lap id -> lapError (a saved lap never changes)
db.onLapDeleted((id) => known.delete(id));
const median = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const yieldNow = () => new Promise((r) => setImmediate(r));

const warnKey = (c) => { const k = comboOf(c); return `errorwarn|${k.track}|${k.layout}|${k.car}`; };
const warnCache = new Map();
/** The corners the driver asked to be warned about: [{name, pos, from}] (pos: where braking starts, from: the corner before). */
export function warnings(combo) {
  const k = warnKey(combo);
  if (!warnCache.has(k)) { let v = []; try { v = JSON.parse(db.getMeta(k)) || []; } catch { /* none */ } warnCache.set(k, v); }
  return warnCache.get(k);
}
export async function setWarning(combo, name, on) {
  const v = await view(combo), i = v.corners.findIndex((c) => c.name === name), c = v.corners[i];
  if (!c) throw Object.assign(new Error('No such corner on this track'), { code: 400 });
  const list = warnings(combo).filter((w) => w.name !== name);
  if (on) {
    const prev = v.corners[(i - 1 + v.corners.length) % v.corners.length];
    const at = c.apexD - (c.clean?.brakeM ?? c.bad?.brakeM ?? 0);
    list.push({ name, pos: (((at / v.L) % 1) + 1) % 1, from: prev.apexD / v.L });
  }
  db.setMeta(warnKey(combo), JSON.stringify(list));
  warnCache.delete(warnKey(combo));
  return warnings(combo);
}

export async function view(combo) {
  const laps = db.lapsForCombo(combo.track, combo.layout, combo.car, true);
  const info = await svc.comboInfoAsync(combo), model = svc.trackModel(combo.track, combo.layout);
  const best = info.best && svc.getResampled(info.best.id)?.R;
  const L = best?.L ?? model?.L ?? laps[0]?.track_length ?? 0;
  const corners = info.corners.length ? info.corners.map((c) => ({ name: c.name, label: c.label, aD: c.a * best.step, bD: c.b * best.step, apexD: c.apexIdx * best.step }))
    : (model?.corners || []).map(({ name, aD, bD, apexD }) => ({ name, aD, bD, apexD }));
  const errors = [];
  const add = (e, len, more) => { const d = len > 0 ? (e.d * L) / len : e.d; errors.push({ ...e, d: Math.round(d), corner: corners[cornerOf(corners, d, L)]?.name ?? null, ...more }); };
  let unplaced = 0; // invalid, but not known where
  for (const l of laps) {
    if (!known.has(l.id)) { await yieldNow(); known.set(l.id, lapError(db.getLap(l.id)?.data)); }
    const e = known.get(l.id);
    if (e) add(e, l.track_length, { lapId: l.id, at: l.recorded_at });
    else if (!l.valid) unplaced++;
  }
  const cut = db.incidentsFor(combo.track, combo.layout, combo.car);
  for (const e of cut) add({ kind: e.kind, d: e.d, x: e.x, z: e.z, kmh: e.kmh }, e.track_length, { lapId: null, at: e.at });
  // the laps with an error in a corner against the clean passes of it
  const passes = info.best ? svc.consistency(combo, 'all', true).laps : [];
  const where = new Map(errors.filter((e) => e.lapId).map((e) => [e.lapId, e.corner]));
  const sum = (ls, i, c) => { const m = ls.map((l) => l.corners[i]); return ls.length ? { n: ls.length,
    brakeM: median(m.map((x) => (x.brakePoint == null ? NaN : Math.round(c.apexD - x.brakePoint)))),
    minKmh: median(m.map((x) => x.minSpeed)), fullM: median(m.map((x) => (x.fullThrottle == null ? NaN : Math.round(x.fullThrottle - c.apexD)))) } : null; };
  const warned = new Set(warnings(combo).map((w) => w.name));
  corners.forEach((c, i) => {
    c.errors = errors.filter((e) => e.corner === c.name).length;
    c.warn = warned.has(c.name);
    const has = info.corners.length > 0;
    c.bad = has ? sum(passes.filter((l) => where.get(l.id) === c.name), i, c) : null;
    c.clean = has ? sum(passes.filter((l) => l.valid && where.get(l.id) !== c.name), i, c) : null;
  });
  const thin = (line) => (line ? { x: line.x, z: line.z } : null);
  return { combo, L, laps: laps.length, invalid: laps.filter((l) => !l.valid).length, cut: cut.length, unplaced, errors, corners,
    bestId: info.best?.id ?? null, map: { left: thin(model?.left), right: thin(model?.right), line: thin(model?.ideal ?? best) } };
}
