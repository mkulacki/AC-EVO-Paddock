// Simulated target lap (TL6): the fastest speed the car can hold round the lap, worked out from what it has shown
// (its grip envelope, src/capability.js) on the game's own racing line (the AI ideal line in the track data,
// src/trackdata.js). A quasi-steady-state lap simulation:
//   1. each point's cornering limit: the speed where v²·curvature equals the lateral grip at that speed (aero: the
//      envelope is per speed band, so this is solved by iteration);
//   2. a forward pass accelerating as hard as the envelope allows with what grip the corner leaves (friction ellipse);
//   3. a backward pass braking as late as the envelope allows, the same way;
//   the slower of the three at every point is the limit. Run twice round so the lap closes on itself.
// Not modelled: kerbs, weight transfer, tyre temperature, fuel, track evolution, and the line itself (the AI line is a
// good line, not the fastest one). Height changes are not in the model's line. So it is an estimate, labelled so.
import { envAt } from './capability.js';

const G = 9.81;
export const STEP = 2;          // m between path points
export const MIN_KMH = 40;

/** Curvature (1/m, signed) of a closed line given as x/z on an even step, over ±w metres, lightly smoothed. */
export function curvature(x, z, step, w = 6) {
  const n = x.length, k = Math.max(1, Math.round(w / step));
  const head = new Array(n);
  for (let i = 0; i < n; i++) { const a = (i - k + n) % n, b = (i + k) % n; head[i] = Math.atan2(z[b] - z[a], x[b] - x[a]); }
  const out = new Array(n);
  for (let i = 0; i < n; i++) { let d = head[(i + k) % n] - head[(i - k + n) % n]; d = Math.atan2(Math.sin(d), Math.cos(d)); out[i] = d / (2 * k * step); }
  const sm = new Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = -2; j <= 2; j++) s += out[(i + j + n) % n]; sm[i] = s / 5; }
  return sm;
}

/** The line resampled to STEP metres (closed): {x, z, s, L}. */
export function pathOf(line) {
  const xs = line.x, zs = line.z, n = xs.length;
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
  const L = cum[n - 1] + Math.hypot(xs[0] - xs[n - 1], zs[0] - zs[n - 1]);
  const m = Math.floor(L / STEP);
  const out = { x: [], z: [], s: [], L };
  let j = 0;
  for (let q = 0; q < m; q++) {
    const s = q * STEP;
    while (j < n - 2 && cum[j + 1] < s) j++;
    const f = cum[j + 1] > cum[j] ? Math.min(1, (s - cum[j]) / (cum[j + 1] - cum[j])) : 0;
    out.x.push(xs[j] + (xs[j + 1] - xs[j]) * f); out.z.push(zs[j] + (zs[j + 1] - zs[j]) * f); out.s.push(s);
  }
  return out;
}

/** The envelope as three functions of speed (km/h -> g), extended flat beyond the speeds driven; null if unusable. */
export function limitsOf(env) {
  const f = (deg) => {
    const pts = env.bands.map((b) => [b.kmh, envAt(env, b.kmh, deg)]).filter(([, g]) => g > 0);
    if (!pts.length) return null;
    return (kmh) => { const g = envAt(env, kmh, deg); if (g > 0) return g; return kmh < pts[0][0] ? pts[0][1] : pts[pts.length - 1][1]; };
  };
  const lat = f(0), acc = f(90), brk = f(-90);
  return lat && acc && brk ? { lat, acc, brk } : null;
}

/**
 * Simulates a lap: path {x, z, s, L}, limits {lat, acc, brk} (g at km/h), vMaxKmh (the car's top speed seen).
 * -> {v (m/s per point), t (s per point), lapS, minAt}
 */
export function simulate(path, limits, vMaxKmh) {
  const n = path.x.length, k = curvature(path.x, path.z, STEP);
  const vmax = vMaxKmh / 3.6;
  // 1. cornering limit (fixed point: grip depends on speed)
  const vc = k.map((c) => {
    const a = Math.abs(c);
    if (a < 1e-5) return vmax;
    let v = vmax;
    for (let it = 0; it < 12; it++) { const nv = Math.sqrt((limits.lat(v * 3.6) * G) / a); if (Math.abs(nv - v) < 0.01) { v = nv; break; } v = Math.min(vmax, nv); }
    return Math.min(vmax, v);
  });
  // grip left for the pedals after cornering at speed v on curvature c (friction ellipse)
  const left = (v, c) => { const ay = v * v * Math.abs(c) / G, lim = limits.lat(v * 3.6); return Math.sqrt(Math.max(0, 1 - (ay / lim) ** 2)); };
  let start = 0; for (let i = 1; i < n; i++) if (vc[i] < vc[start]) start = i;
  const v = vc.slice();
  for (let round = 0; round < 2; round++) {
    for (let q = 1; q <= n; q++) { // forward from the slowest point
      const i = (start + q) % n, p = (i - 1 + n) % n;
      const a = limits.acc(v[p] * 3.6) * G * left(v[p], k[p]);
      v[i] = Math.min(v[i], Math.sqrt(v[p] * v[p] + 2 * a * STEP));
    }
    for (let q = 1; q <= n; q++) { // backward from the slowest point
      const i = (start - q + n * 2) % n, nx = (i + 1) % n;
      const b = limits.brk(v[nx] * 3.6) * G * left(v[nx], k[nx]);
      v[i] = Math.min(v[i], Math.sqrt(v[nx] * v[nx] + 2 * b * STEP));
    }
  }
  const t = new Array(n); t[0] = 0;
  for (let i = 1; i < n; i++) t[i] = t[i - 1] + (2 * STEP) / (v[i] + v[i - 1]);
  const lapS = t[n - 1] + (2 * STEP) / (v[n - 1] + v[0]);
  return { v, t, lapS, minAt: start };
}

/** The simulated lap on a lap grid of n points over L metres (by share of the lap): {spd (km/h), t (ms)}. */
export function onGrid(sim, path, n, step, L) {
  const m = sim.v.length, tt = [...sim.t, sim.lapS], vv = [...sim.v, sim.v[0]];
  const spd = new Array(n), t = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = Math.min(1, (i * step) / L) * m, j = Math.min(m - 1, Math.floor(f)), w = f - j;
    spd[i] = (vv[j] + (vv[j + 1] - vv[j]) * w) * 3.6;
    t[i] = (tt[j] + (tt[j + 1] - tt[j]) * w) * 1000;
  }
  return { spd, t };
}

/**
 * The car limit for a track + car: {state: 'ok' | 'conservative' | 'none', lapMs, grid: {spd, t}, corners, text}.
 * state 'conservative': the simulation is slower than your best lap, so the envelope is too small (not enough data):
 * no target is shown then.
 */
export function carLimit({ model, env, grid, corners, bestMs, vMaxKmh }) {
  if (!model?.ideal?.x?.length) return { state: 'none', text: 'This track has no racing line in the game data.' };
  const limits = limitsOf(env);
  if (!limits) return { state: 'none', text: 'Not enough cornering, braking and full-throttle data for this car yet.' };
  const path = pathOf(model.ideal);
  const sim = simulate(path, limits, vMaxKmh);
  const lapMs = Math.round(sim.lapS * 1000);
  const g = onGrid(sim, path, grid.n, grid.step, grid.L);
  if (bestMs && lapMs > bestMs) return { state: 'conservative', lapMs, text: `The simulated lap (${(lapMs / 1000).toFixed(2)} s) is slower than your best: the car's envelope from your laps is still too small to set a target. Drive more laps at the limit.` };
  const cs = (corners || []).map((c) => ({ name: c.name, label: c.label, limitMs: Math.round(g.t[c.b] - g.t[c.a]) }));
  return { state: 'ok', lapMs, grid: { spd: g.spd.map((x) => Math.round(x * 10) / 10), t: g.t.map((x) => Math.round(x)) }, corners: cs,
    text: `Calculated estimate on the game's AI line, from this car's grip envelope: ${(lapMs / 1000).toFixed(2)} s. It leaves out kerbs, weight transfer, tyre temperature and fuel, and the AI line is not the fastest line: use it to see where the most time is left, not as an exact lap time.` };
}

/**
 * Understeer (relative): steering per curvature, str·v²/(lateral G·g), against the car's own value when cornering
 * gently (< 0.6 g). Above 1 = more steering than the car needs at low grip for the same curve: understeer grows.
 * traces: [{R, glat}] of the car; returns {baseline, at(R, glat, i) -> ratio or null}.
 */
export function understeerModel(traces) {
  // Steering needed for a curve: steer = a·curvature + k·lateralG (the geometric part, plus the car's own understeer
  // gradient), fitted by least squares on gentle cornering (0.15 … 0.6 g), where tyres behave linearly. A ratio of steer
  // per curvature alone rises with speed even on a neutral car (the k·v² part), which made fast corners look like
  // understeer and hairpins like oversteer on real laps: the fit takes speed out. (Real-data fix, 2026-12-03.)
  let sxx = 0, sxy = 0, syy = 0, sxs = 0, sys = 0, n = 0;
  for (const tr of traces) for (let i = 0; i < tr.R.n; i++) {
    const v = tr.R.spd[i] / 3.6, ay = Math.abs(tr.glat[i]), s = Math.abs(tr.R.str[i]);
    if (tr.R.spd[i] < MIN_KMH || !(ay > 0.15 && ay < 0.6) || s < 0.01) continue;
    const kappa = (ay * G) / (v * v);
    sxx += kappa * kappa; sxy += kappa * ay; syy += ay * ay; sxs += kappa * s; sys += ay * s; n++;
  }
  if (n < 50) return null;
  const det = sxx * syy - sxy * sxy;
  let a, k;
  if (Math.abs(det) > 1e-6 * sxx * syy) { a = (sxs * syy - sys * sxy) / det; k = (sys * sxx - sxs * sxy) / det; }
  if (!(a > 0)) { a = sxs / sxx; k = 0; } // curvature and G moved together (one speed): geometry only
  return { a, k, samples: n, at: (R, glat, i) => {
    const v = R.spd[i] / 3.6, ay = Math.abs(glat[i]), s = Math.abs(R.str[i]);
    if (R.spd[i] < MIN_KMH || ay < 0.8 || s < 0.01) return null;
    const need = a * ((ay * G) / (v * v)) + k * ay;
    return need > 0 ? s / need : null;
  } };
}
