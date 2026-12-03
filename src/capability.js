// What the car can do (TL5): its grip envelope, how much of it each corner uses, the best upshift points, and how much
// of the track's width is left. All from the driver's own valid laps, with G worked out from checked readings (speed
// and the driven line, src/gcalc.js), so every figure here is Calculated, never Measured.
//
// Envelope: for each 20 km/h speed band and each 30° direction of the g-g diagram (braking … cornering … accelerating,
// left and right folded together), the 98th percentile of the combined G: kerb strikes and spikes don't set it.
// A cell needs MIN_CELL samples; with fewer, the band borrows the nearest band within 40 km/h, else it is unknown.
// Aero cars grip more at speed: that is why the envelope is per speed band. Tyre temperature, fuel load and track
// surface are not modelled: the envelope is per car and game version, across tracks, and says so.
import * as db from './db.js';
import * as svc from './service.js';
import { calcG } from './gcalc.js';
import { carLimit, understeerModel } from './lapsim.js';

export const BAND_KMH = 20;
export const DIRS = [-90, -60, -30, 0, 30, 60, 90]; // centre of each 30° direction: -90 braking, 0 cornering, +90 accelerating
export const MIN_CELL = 25;
export const MIN_KMH = 40;
export const PCT = 0.98;
export const MAX_LAPS = 80;
export const PHASE_M = { entry: [-60, -15], mid: [-15, 15], exit: [15, 60] }; // metres around the apex (lowest speed)

const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
const quant = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))]; };
const median = (a) => quant(a, 0.5);
const dirOf = (glat, glon) => (Math.atan2(glon, Math.abs(glat)) * 180) / Math.PI; // -90 … 90
const dirIdx = (deg) => Math.max(0, Math.min(DIRS.length - 1, Math.round((deg + 90) / 30)));
const band = (kmh) => Math.floor(kmh / BAND_KMH);

/** A lap's resampled trace with calculated G (glatC, glonC): R from the service cache. */
function traceOf(id) {
  const e = svc.getResampled(id);
  if (!e) return null;
  const g = calcG(e.R);
  return { R: e.R, meta: e.meta, glat: g.glat, glon: g.glon };
}

/** Builds an envelope from traces [{R, glat, glon}] (pure; tests feed synthetic traces). */
export function buildEnvelope(traces) {
  const cells = new Map(); // band -> [dir][] magnitudes
  let samples = 0;
  for (const tr of traces) {
    const { R } = tr;
    for (let i = 0; i < R.n; i++) {
      const v = R.spd[i], a = tr.glat[i], b = tr.glon[i];
      if (!(v >= MIN_KMH) || !Number.isFinite(a) || !Number.isFinite(b)) continue;
      const m = Math.hypot(a, b);
      if (m < 0.2) continue; // cruising: says nothing about the limit
      const k = band(v);
      if (!cells.has(k)) cells.set(k, DIRS.map(() => []));
      cells.get(k)[dirIdx(dirOf(a, b))].push(m);
      samples++;
    }
  }
  const bands = [...cells.keys()].sort((x, y) => x - y).map((k) => ({
    kmh: k * BAND_KMH + BAND_KMH / 2,
    dirs: cells.get(k).map((list, j) => ({ deg: DIRS[j], g: list.length >= MIN_CELL ? r2(quant(list, PCT)) : null, n: list.length })),
  }));
  return { bands, samples, laps: traces.length };
}

/** The envelope's G at a speed and direction (nearest band with data within 40 km/h, interpolated between two). */
export function envAt(env, kmh, deg) {
  const j = dirIdx(deg);
  const have = env.bands.filter((b) => b.dirs[j].g != null);
  if (!have.length) return null;
  let lo = null, hi = null;
  for (const b of have) { if (b.kmh <= kmh) lo = b; if (b.kmh >= kmh && !hi) hi = b; }
  if (lo && hi && lo !== hi) { const f = (kmh - lo.kmh) / (hi.kmh - lo.kmh); return lo.dirs[j].g + (hi.dirs[j].g - lo.dirs[j].g) * f; }
  const near = lo || hi;
  return Math.abs(near.kmh - kmh) <= 40 ? near.dirs[j].g : null;
}

/** Grip use of one pass of a corner: {entry, mid, exit} as shares of the envelope (median of the phase's samples). */
export function passGrip(tr, c, env) {
  const { R } = tr, step = R.step;
  const win = Math.round(100 / step);
  let apex = Math.max(c.a, c.apexIdx - win);
  for (let i = apex; i <= Math.min(c.b, c.apexIdx + win); i++) if (R.spd[i] < R.spd[apex]) apex = i;
  const out = {};
  for (const [ph, [m0, m1]] of Object.entries(PHASE_M)) {
    const vals = [];
    for (let i = Math.max(c.a, apex + Math.round(m0 / step)); i <= Math.min(c.b, apex + Math.round(m1 / step)); i++) {
      const a = tr.glat[i], b = tr.glon[i];
      if (!Number.isFinite(a) || !Number.isFinite(b) || R.spd[i] < MIN_KMH) continue;
      const e = envAt(env, R.spd[i], dirOf(a, b));
      if (e > 0) vals.push(Math.hypot(a, b) / e);
    }
    out[ph] = vals.length >= 3 ? r3(median(vals)) : null;
  }
  out.timeMs = Math.round(R.t[c.b] - R.t[c.a]);
  return out;
}

// ---------------------------------------------------------------- shift points
const SPD_BIN = 5; // km/h
/** Full-throttle acceleration against speed per gear, from traces: Map(gear -> Map(speed bin -> p90 accel in g)). */
export function gearCurves(traces) {
  const raw = new Map();
  for (const tr of traces) {
    const { R } = tr;
    for (let i = 0; i < R.n; i++) {
      const g = R.gear[i], v = R.spd[i], a = tr.glon[i];
      if (!(g >= 1) || R.thr[i] < 0.98 || R.brk[i] > 0.02 || !(v >= 30) || !Number.isFinite(a) || Math.abs(tr.glat[i]) > 0.3) continue;
      // the samples right after a shift (gear differs a moment ago) are left out: the shift itself costs drive
      const back = Math.max(0, i - Math.round(8 / R.step));
      if (R.gear[back] !== g) continue;
      if (!raw.has(g)) raw.set(g, new Map());
      const k = Math.floor(v / SPD_BIN);
      if (!raw.get(g).has(k)) raw.get(g).set(k, []);
      raw.get(g).get(k).push(a);
    }
  }
  const out = new Map();
  for (const [g, m] of raw) {
    const c = new Map();
    for (const [k, list] of m) if (list.length >= 4) c.set(k, median(list)); // full throttle only, so the median is the car's pull there
    if (c.size >= 2) out.set(g, c);
  }
  return out;
}
/** Where the driver changed up at full throttle: [{from, to, kmh, rpm}] (rpm and speed just before the change). */
export function upshifts(traces) {
  const out = [];
  for (const tr of traces) {
    const { R } = tr;
    // AC EVO reports neutral (0) for a moment during every shift (3 → 0 → 4 on real laps): a short neutral between
    // two gears is one shift; the speed and revs are the last sample in the old gear
    let lastG = 0, lastI = -1;
    for (let i = 1; i < R.n; i++) {
      const g = R.gear[i];
      if (g >= 1 && R.gear[i - 1] !== g && lastG >= 1 && g === lastG + 1 && (i - lastI) * R.step <= 20) {
        // the game cuts the throttle for the shift itself: full throttle somewhere in the 15 m before it counts
        const back = Math.max(0, lastI - Math.round(15 / R.step));
        let j = -1; for (let q = lastI; q >= back; q--) if (R.thr[q] > 0.9) { j = q; break; }
        if (j < 0) { lastG = g; lastI = i; continue; }
        j = lastI;
        out.push({ from: lastG, to: g, kmh: R.spd[j], rpm: R.rpm[j], lap: tr.meta?.id ?? null });
      }
      if (g >= 1) { lastG = g; lastI = i; }
    }
  }
  return out;
}
/**
 * Best upshift for each gear pair from the curves: the lowest speed from which the next gear pulls at least as hard.
 * When the curves never cross where both have data, the gear pulls harder right up to where you shift: shift late.
 * lossMs: time a lap the driver's typical shift costs against the best one (∫ (1/a_next - 1/a_this) dv between them,
 * times the shifts a lap): a rough estimate, labelled so.
 */
export function shiftPoints(traces) {
  const curves = gearCurves(traces), shifts = upshifts(traces);
  const laps = Math.max(1, traces.length);
  const pairs = [];
  for (const [g, cur] of curves) {
    const nx = curves.get(g + 1);
    const mine = shifts.filter((s) => s.from === g);
    const yourKmh = mine.length ? median(mine.map((s) => s.kmh)) : null, yourRpm = mine.length ? median(mine.map((s) => s.rpm)) : null;
    if (!nx) { if (mine.length) pairs.push({ from: g, to: g + 1, bestKmh: null, bestRpm: null, yourKmh: r2(yourKmh), yourRpm: Math.round(yourRpm), shifts: mine.length, verdict: 'not enough data in the next gear' }); continue; }
    const both = [...cur.keys()].filter((k) => nx.has(k)).sort((a, b) => a - b);
    let bestKmh = null, verdict;
    // the first speed bin where the next gear pulls at least as hard, interpolated with the bin before it
    const ctr = (k) => k * SPD_BIN + SPD_BIN / 2;
    for (let q = 0; q < both.length; q++) {
      const k = both[q], diff = nx.get(k) - cur.get(k);
      if (diff < 0) continue;
      const pk = both[q - 1];
      if (pk === k - 1) { const pd = nx.get(pk) - cur.get(pk); bestKmh = Math.round((ctr(pk) + (-pd / (diff - pd)) * SPD_BIN) * 10) / 10; }
      else bestKmh = ctr(k);
      break;
    }
    if (bestKmh != null) verdict = 'curves cross';
    else verdict = both.length ? 'this gear pulls harder wherever both were driven: shift late' : 'the two gears were not driven at the same speeds';
    // rpm at the best speed in this gear (from the driver's own samples around that speed)
    let bestRpm = null;
    if (bestKmh != null) {
      const near = [];
      for (const tr of traces) for (let i = 0; i < tr.R.n; i++) if (tr.R.gear[i] === g && Math.abs(tr.R.spd[i] - bestKmh) < SPD_BIN) near.push(tr.R.rpm[i]);
      bestRpm = near.length ? Math.round(median(near)) : null;
    }
    let lossMs = null;
    if (bestKmh != null && yourKmh != null && yourKmh > bestKmh + SPD_BIN) {
      let s = 0; // seconds per shift: dt = dv / a
      for (let k = Math.floor(bestKmh / SPD_BIN); k < Math.floor(yourKmh / SPD_BIN); k++) {
        const a1 = cur.get(k), a2 = nx.get(k);
        if (a1 > 0 && a2 > 0) s += (SPD_BIN / 3.6) * (1 / (a1 * 9.81) - 1 / (a2 * 9.81));
      }
      lossMs = Math.max(0, Math.round((s * 1000 * mine.length) / laps));
    }
    pairs.push({ from: g, to: g + 1, bestKmh, bestRpm, yourKmh: r2(yourKmh), yourRpm: yourRpm != null ? Math.round(yourRpm) : null, shifts: mine.length, lossMs, verdict });
  }
  return { pairs: pairs.sort((a, b) => a.from - b.from), curves: [...curves].map(([g, m]) => ({ gear: g, points: [...m].sort((a, b) => a[0] - b[0]).map(([k, a]) => [k * SPD_BIN + SPD_BIN / 2, r3(a)]) })) };
}

// ---------------------------------------------------------------- track width used
function distToPolyline(px, pz, xs, zs) {
  let best = Infinity, at = -1;
  for (let i = 0; i < xs.length; i++) { const d = (xs[i] - px) ** 2 + (zs[i] - pz) ** 2; if (d < best) { best = d; at = i; } }
  let m = Math.sqrt(best);
  for (const j of [at - 1, at]) {
    if (j < 0 || j + 1 >= xs.length) continue;
    const ax = xs[j], az = zs[j], bx = xs[j + 1], bz = zs[j + 1];
    const L2 = (bx - ax) ** 2 + (bz - az) ** 2; if (!L2) continue;
    const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (pz - az) * (bz - az)) / L2));
    m = Math.min(m, Math.hypot(px - (ax + t * (bx - ax)), pz - (az + t * (bz - az))));
  }
  return m;
}
/**
 * Space left to the track edge per corner, for one pass: at turn-in and exit to the outside edge, at the apex to the
 * inside edge (inside = the edge nearer at the apex). halfWidth = half the car's width (m).
 */
export const WIDTH_SPAN_M = 150, WIDTH_APEX_M = 30;
export function passWidth(R, c, model, halfWidth = 1.0) {
  const step = R.step, win = Math.round(100 / step);
  let apex = Math.max(c.a, c.apexIdx - win);
  for (let i = apex; i <= Math.min(c.b, c.apexIdx + win); i++) if (R.spd[i] < R.spd[apex]) apex = i;
  const edge = (i) => ({ l: distToPolyline(R.x[i], R.z[i], model.left.x, model.left.z), r: distToPolyline(R.x[i], R.z[i], model.right.x, model.right.z) });
  const ea = edge(apex), inside = ea.l < ea.r ? 'l' : 'r', outside = inside === 'l' ? 'r' : 'l';
  const span = Math.round(WIDTH_SPAN_M / step), near = Math.round(WIDTH_APEX_M / step);
  // the point of a window closest to one edge (sampled every ~2 m: the polyline search is the costly part)
  const closest = (from, to, side) => { let best = null; const st = Math.max(1, Math.round(2 / step)); for (let i = from; i <= to; i += st) { const e = edge(i)[side]; if (!best || e < best.e) best = { i, e }; } return best; };
  const tin = closest(Math.max(c.a, apex - span), apex, outside), ap = closest(Math.max(c.a, apex - near), Math.min(c.b, apex + near), inside), tout = closest(apex, Math.min(c.b, apex + span), outside);
  const m = (p) => (p ? r2(p.e - halfWidth) : null);
  return { turnIn: m(tin), apex: m(ap), exit: m(tout), turnInAt: tin ? Math.round(R.d[tin.i]) : null, exitAt: tout ? Math.round(R.d[tout.i]) : null };
}

// ---------------------------------------------------------------- the page's view
const envCache = new Map(); // car|game|lap ids -> envelope (laps change: new key)
const yieldNow = () => new Promise((r) => setImmediate(r));

/** Own valid laps of a car (newest first), of the newest lap's game version when it is known. */
function carLaps(car) {
  const all = db.listLaps().filter((l) => l.source === 'local' && l.valid && l.car === car);
  const gameOf = (l) => { try { return l.cond ? JSON.parse(l.cond).game ?? null : null; } catch { return null; } };
  const g = all.length ? gameOf(all[0]) : null;
  const same = g ? all.filter((l) => gameOf(l) === g) : all;
  return { laps: same.slice(0, MAX_LAPS), game: g, otherVersions: all.length - same.length };
}

/** {envelope, grip, shift, width, notes} for a track + car; read in slices so the telemetry loop keeps running. */
const viewCache = new Map(); // car|game|laps|track|layout -> the page's view (laps change: new key)
export async function view({ track, layout, car }) {
  const { laps, game, otherVersions } = carLaps(car);
  const key = `${car}|${game}|${laps.map((l) => l.id).join(',')}`;
  const vkey = `${key}|${track}|${layout}|${svc.dataVersion()}`;
  if (viewCache.has(vkey)) return viewCache.get(vkey);
  const traces = [];
  for (const l of laps) { traces.push(traceOf(l.id)); await yieldNow(); }
  const trs = traces.filter(Boolean);
  let env = envCache.get(key);
  if (!env) { env = buildEnvelope(trs); envCache.clear(); envCache.set(key, env); }
  await yieldNow();
  const notes = [`From ${trs.length} valid lap${trs.length === 1 ? '' : 's'} of this car${game ? ` on game ${game}` : ''}, on every track you drove it${otherVersions ? ` (${otherVersions} lap${otherVersions === 1 ? '' : 's'} of other game versions left out)` : ''}.`];
  // grip and width: laps of this track only
  const here = trs.filter((t) => t.meta.track === track && t.meta.layout === layout);
  const info = svc.comboInfo({ track, layout, car });
  const model = svc.trackModel(track, layout);
  const grip = [], width = [];
  let halfWidth = 1.0;
  if (here.length) {
    try { // the car's width from its tyre contact points (FL to FR), when recorded
      const raw = db.getLap(here[0].meta.id)?.data;
      if (raw?.w0x?.length) { const k = raw.w0x.length >> 1; const w = Math.hypot(raw.w0x[k] - raw.w1x[k], raw.w0z[k] - raw.w1z[k]); if (w > 1.2 && w < 2.4) halfWidth = r2(w / 2 + 0.15); }
    } catch { /* default */ }
    for (const c of info.corners) {
      const passes = here.filter((t) => t.R.n === here[0].R.n).map((t) => passGrip(t, c, env));
      if (passes.length) {
        const fastest = passes.reduce((a, b) => (b.timeMs < a.timeMs ? b : a));
        const ph = (k) => ({ typical: r3(median(passes.map((p) => p[k]).filter(Number.isFinite))), best: fastest[k] });
        grip.push({ name: c.name, label: c.label, passes: passes.length, entry: ph('entry'), mid: ph('mid'), exit: ph('exit') });
      }
      if (model?.left?.x?.length) {
        const ws = here.filter((t) => t.R.n === here[0].R.n).map((t) => passWidth(t.R, c, model, halfWidth));
        const md = (k) => r2(median(ws.map((w) => w[k]).filter(Number.isFinite)));
        width.push({ name: c.name, label: c.label, passes: ws.length, turnIn: md('turnIn'), apex: md('apex'), exit: md('exit') });
      }
    }
  }
  // TL6: the simulated car limit on the game's racing line, and understeer per corner phase
  let limit = { state: 'none', text: 'Needs valid laps of this car here.' };
  const understeer = [];
  const bestR = info.best ? svc.getResampled(info.best.id)?.R : null;
  if (bestR && here.length) {
    const vMaxKmh = Math.max(...trs.map((t) => Math.max(...t.R.spd)));
    await yieldNow();
    try { limit = carLimit({ model, env, grid: bestR, corners: info.corners, bestMs: info.best.lap_time_ms, vMaxKmh }); } catch (e) { limit = { state: 'none', text: `The simulation failed: ${e.message}` }; }
    const same = here.filter((t) => t.R.n === bestR.n);
    if (limit.state === 'ok') {
      for (const c of limit.corners) {
        const k = info.corners.find((x) => x.name === c.name);
        const ts = same.map((t) => t.R.t[k.b] - t.R.t[k.a]);
        c.typicalMs = ts.length ? Math.round(median(ts)) : null;
        c.bestMs = ts.length ? Math.round(Math.min(...ts)) : null;
        c.gapMs = c.typicalMs != null ? c.typicalMs - c.limitMs : null;
      }
    }
    await yieldNow();
    const um = understeerModel(trs);
    if (um) for (const c of info.corners) {
      const out = { name: c.name, label: c.label };
      for (const [ph, [m0, m1]] of Object.entries(PHASE_M)) {
        const vals = [];
        for (const t of same) {
          const win = Math.round(100 / t.R.step);
          let apex = Math.max(c.a, c.apexIdx - win);
          for (let i = apex; i <= Math.min(c.b, c.apexIdx + win); i++) if (t.R.spd[i] < t.R.spd[apex]) apex = i;
          for (let i = Math.max(c.a, apex + Math.round(m0 / t.R.step)); i <= Math.min(c.b, apex + Math.round(m1 / t.R.step)); i++) { const r = um.at(t.R, t.glat, i); if (r != null && r < 5) vals.push(r); }
        }
        out[ph] = vals.length >= 10 ? r2(median(vals)) : null;
      }
      if (out.entry != null || out.mid != null || out.exit != null) understeer.push(out);
    }
  }
  await yieldNow();
  const shift = shiftPoints(trs);
  const out = {
    combo: { track, layout, car }, game, laps: trs.length, lapsHere: here.length, notes,
    envelope: { ...env, minCell: MIN_CELL, pct: PCT, bandKmh: BAND_KMH },
    grip, shift, width: model ? { halfWidth, corners: width } : null, limit, understeer,
  };
  viewCache.clear(); viewCache.set(vkey, out);
  return out;
}

/** The envelope of a car for the workbench's g-g overlay (cached the same way). */
export async function envelopeOf(car) {
  const { laps, game } = carLaps(car);
  const key = `${car}|${game}|${laps.map((l) => l.id).join(',')}`;
  if (envCache.has(key)) return envCache.get(key);
  const trs = [];
  for (const l of laps) { const t = traceOf(l.id); if (t) trs.push(t); await yieldNow(); }
  const env = buildEnvelope(trs);
  envCache.clear(); envCache.set(key, env);
  return env;
}
