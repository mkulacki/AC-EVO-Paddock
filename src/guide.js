// Track guide: braking points, gears and corner speeds for a track + car the driver has no laps on yet. The car's grip
// comes from its laps on other tracks (src/capability.js), the line from the game's track data, and a simulated lap
// (src/lapsim.js) gives the speeds. That lap is faster than anyone drives, so its time and braking distances are scaled
// by how the driver's best laps on the other tracks compare with the simulation there.
// Checked by leaving one track out: corner speeds are close, a single braking point can be tens of metres off. So the
// first marks are EARLY_M earlier, and the page says it is an estimate.
import * as db from './db.js';
import * as svc from './service.js';
import { buildEnvelope } from './capability.js';
import { calcG } from './gcalc.js';
import { limitsOf, pathOf, simulate } from './lapsim.js';
import { comboOf } from './brakemarks.js';

export const EARLY_M = 50;
const MAX_LAPS = 40;     // newest valid laps the car's grip is worked out from
const JOIN_M = 160;      // corners with apexes within this distance are one braking zone
const BRAKE_KMH = 15, LIFT_KMH = 5; // slowing by this much needs the brake / a lift
const DIP_KMH = 15;      // a smaller dip on the way into a corner does not end the braking zone
const LOOK_M = 450;      // braking starts at most this far before the corner
const median = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const round = (v, to) => Math.round(v / to) * to;
const yieldNow = () => new Promise((r) => setImmediate(r));

/**
 * Braking zones of a speed trace: spd (km/h) on n even points over L metres, corners [{name, label, dir, apexD}].
 * -> [{names, dir, at (index of the slowest point), minKmh, fromKmh, brakeM (distance from there back to the peak)}]
 */
export function zones(spd, L, corners) {
  const n = spd.length, step = L / n, wrap = (i) => ((i % n) + n) % n;
  const groups = [];
  for (const c of corners) {
    const g = groups.at(-1);
    if (g && c.apexD - g.firstD < JOIN_M) { g.names.push(c.label || c.name); g.lastD = c.apexD; } else groups.push({ names: [c.label || c.name], dir: c.dir, firstD: c.apexD, lastD: c.apexD });
  }
  return groups.map((g) => {
    let at = wrap(Math.round(g.firstD / step));
    for (let k = Math.round((g.firstD - 60) / step); k <= (g.lastD + 60) / step; k++) if (spd[wrap(k)] < spd[at]) at = wrap(k);
    let top = at, k = 1;
    for (; k * step < LOOK_M; k++) { const i = wrap(at - k); if (spd[i] > spd[top]) top = i; else if (spd[i] < spd[top] - DIP_KMH) break; }
    return { names: g.names, dir: g.dir, at, minKmh: spd[at], fromKmh: spd[top], brakeM: wrap(at - top) * step };
  });
}

/** How a corner was driven on a lap (R): {minKmh, brakeM (slowest point back to the first braking for it, or null)}; x, z: where. */
export function driven(R, x, z) {
  const n = R.n, wrap = (i) => ((i % n) + n) % n;
  let c = 0, near = Infinity;
  for (let i = 0; i < n; i++) { const d = (R.x[i] - x) ** 2 + (R.z[i] - z) ** 2; if (d < near) { near = d; c = i; } }
  let at = c;
  for (let k = -Math.round(60 / R.step); k <= 60 / R.step; k++) if (R.spd[wrap(c + k)] < R.spd[at]) at = wrap(c + k);
  let first = null, top = at;
  for (let k = 0; k * R.step < LOOK_M; k++) {
    const i = wrap(at - k);
    if (R.spd[i] > R.spd[top]) top = i; else if (R.spd[i] < R.spd[top] - DIP_KMH) break; // the corner before it
    if (R.brk[i] > 0.1) first = k; else if (first != null && R.thr[i] > 0.5) break;
  }
  return { minKmh: R.spd[at], brakeM: first == null ? null : first * R.step };
}

const traceOf = (id) => { const e = svc.getResampled(id); if (!e) return null; const g = calcG(e.R); return { R: e.R, meta: e.meta, glat: g.glat, glon: g.glon }; };
const lap = (model, limits, vMax) => { const path = pathOf(model.ideal), s = simulate(path, limits, vMax); return { path, lapS: s.lapS, spd: s.v.map((v) => v * 3.6) }; };

const cache = new Map(); // combo + the laps it is made from -> the guide
/** The guide for a track + car: {state: 'ok', ...} or {state: 'none', text}. combo: the game's or the catalogue's names. */
export async function build(combo) {
  const none = (text) => ({ state: 'none', text });
  const model = svc.trackModel(combo.track, combo.layout), here = comboOf(combo);
  if (!model?.ideal?.x?.length || !model.corners?.length) return none("This track has no racing line in the game's data, so there is nothing to calculate a guide from.");
  const isHere = (l) => { const k = comboOf(l); return k.track === here.track && k.layout === here.layout; };
  const valid = db.listLaps().filter((l) => l.source === 'local' && l.valid && l.car === combo.car);
  const hereLaps = valid.filter(isHere).length, own = valid.filter((l) => !isHere(l)).slice(0, MAX_LAPS);
  if (!own.length) return { ...none('The guide is calculated from this car on other tracks. Drive a few valid laps with it on any other track first.'), driven: hereLaps };
  const key = `${model.startKnown}|${here.track}|${here.layout}|${combo.car}|${hereLaps}|${own.map((l) => l.id)}`;
  if (cache.has(key)) return cache.get(key);
  const traces = [];
  for (const l of own) { const t = traceOf(l.id); if (t) traces.push(t); await yieldNow(); }
  const limits = limitsOf(buildEnvelope(traces));
  if (!limits) return { ...none('Not enough hard cornering, braking and full throttle in your laps with this car yet. Drive a few more laps with it on any track.'), driven: hereLaps };
  const vMax = traces.reduce((m, t) => Math.max(m, ...t.R.spd), 0);

  // how the driver compares with the simulation on the tracks they know
  const time = [], brake = [];
  for (const k of new Set(own.map((l) => `${l.track}|${l.layout}`))) {
    const ls = own.filter((l) => `${l.track}|${l.layout}` === k), m = svc.trackModel(ls[0].track, ls[0].layout);
    if (!m?.ideal?.x?.length) continue;
    await yieldNow();
    const best = ls.reduce((a, b) => (b.lap_time_ms < a.lap_time_ms ? b : a)), s = lap(m, limits, vMax), R = traces.find((t) => t.meta.id === best.id)?.R;
    time.push(best.lap_time_ms / 1000 / s.lapS);
    if (R) for (const z of zones(s.spd, s.path.L, m.corners)) {
      const real = z.fromKmh - z.minKmh >= BRAKE_KMH ? driven(R, s.path.x[z.at], s.path.z[z.at]).brakeM : null;
      if (real > 20 && z.brakeM > 20) brake.push(real / z.brakeM);
    }
  }
  if (!time.length) return { ...none("The tracks you drove this car on are not in the game's track data, so the guide cannot be checked against your driving."), driven: hereLaps };
  await yieldNow();
  const fit = median(brake) ?? 1.2, s = lap(model, limits, vMax), n = s.spd.length, step = s.path.L / n;
  const gearAt = (kmh) => median(traces.flatMap(({ R }) => { const g = []; for (let i = 0; i < R.n; i++) if (R.gear[i] > 0 && R.thr[i] < 0.5 && Math.abs(R.spd[i] - kmh) < 4) g.push(Math.round(R.gear[i])); return g; }));
  const zs = zones(s.spd, s.path.L, model.corners);
  const out = zs.map((z, i) => {
    const drop = z.fromKmh - z.minKmh; let kind = drop >= BRAKE_KMH ? 'brake' : drop >= LIFT_KMH ? 'lift' : 'flat';
    const prev = zs[(i - 1 + zs.length) % zs.length], room = zs.length > 1 ? (((z.at - prev.at + n) % n) || n) * step - 10 : s.path.L;
    const brakeM = kind === 'flat' ? null : round(Math.min(room, z.brakeM * fit), 10);
    // no room to brake after the corner before: that corner's braking covers it
    if (kind !== 'flat' && brakeM < 20) kind = 'flat';
    return { names: z.names, dir: z.dir, kind, at: z.at, minD: z.at * step, brakeM, earlyM: brakeM == null ? null : Math.round(Math.min(room, brakeM + EARLY_M)),
      minKmh: [Math.max(0, round(z.minKmh - 10, 5)), round(z.minKmh, 5)], gear: gearAt(z.minKmh) };
  });
  out.forEach((z, i) => { // flat out from here to where the next corner needs the brake
    let j = i, m = 0;
    do { j = (j + 1) % out.length; m = (((out[j].minD - z.minD) % s.path.L) + s.path.L) % s.path.L || s.path.L; } while (out[j].kind === 'flat' && j !== i);
    z.runM = round(Math.max(0, m - (out[j].brakeM ?? 0)), 10);
  });
  const key3 = new Set(out.filter((z) => z.kind !== 'flat').sort((a, b) => b.runM - a.runM).slice(0, 3));
  for (const z of out) z.exit = key3.has(z);
  const res = { state: 'ok', combo, L: s.path.L, driven: hereLaps, laps: traces.length, tracks: time.length, placed: model.startKnown, lapMs: Math.round(s.lapS * median(time) * 1000), corners: out,
    map: { left: model.left, right: model.right, line: s.path } };
  cache.clear(); cache.set(key, res);
  return res;
}

// ---- driving with the guide: its early marks stand in while there is no best lap here (src/live.js guideMarks)
const metaKey = (c) => { const k = comboOf(c); return `guide|${k.track}|${k.layout}|${k.car}`; };
const active = new Map();
const kept = (combo) => {
  const k = metaKey(combo);
  if (!active.has(k)) { let v = null; try { v = JSON.parse(db.getMeta(k)); } catch { /* off */ } active.set(k, v); }
  return active.get(k);
};
export const isActive = (combo) => !!kept(combo);
/** The guide's marks switched on for a combo ([] = off), as brake marks: [{id, pos, kind}]. */
export function marksOf(combo) {
  const v = kept(combo);
  if (!v) return [];
  // where the lap starts was not known when it was switched on, and is now: place the marks
  if (!v.placed && !v.busy && svc.trackModel(combo.track, combo.layout)?.startKnown) {
    v.busy = true;
    setActive(combo, true).catch((e) => console.log(`[guide] marks not placed: ${e.message}`));
  }
  return v.placed ? v.marks : [];
}
export async function setActive(combo, on) {
  let v = null;
  if (on) {
    const g = await build(combo);
    if (g.state !== 'ok') throw Object.assign(new Error(g.text), { code: 400 });
    const marks = g.corners.filter((z) => z.kind !== 'flat').map((z) => ({ pos: ((((z.minD - z.earlyM) / g.L) % 1) + 1) % 1, kind: z.kind }))
      .sort((a, b) => a.pos - b.pos).map((m, i) => ({ id: `g${i}`, ...m }));
    v = { placed: g.placed, marks };
  }
  db.setMeta(metaKey(combo), JSON.stringify(v));
  active.set(metaKey(combo), v);
}
