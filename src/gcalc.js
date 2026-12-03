// Calculated G (TL1): lateral and longitudinal acceleration worked out from readings that are checked against the game
// (speed, lap time and the driven line, group 'core' in src/channels.js), and a check of the game's own G readings
// (group 'gforce', which the game shows nowhere, so it cannot be checked by eye) against them.
//
//   longitudinal G = change of speed over time (±100 ms around each sample) / g
//   lateral G      = speed² × curvature of the driven line (heading change over ±5 m of path) / g, with AC EVO's own
//                    sign (checked on real laps 2026-12-03: the game's lateral G is the x/z curvature mirrored)
//
// Both are smoothed a little (the line is noisy at 1 cm, speed at 0.01 km/h). Kerbs and slow samples are left out of
// the check: on kerbs the car jumps and the recorded G spikes; below 40 km/h curvature from positions is too noisy.
// Later phases (grip envelope, simulated lap) use the calculated G, labelled Calculated, whatever the check says.

export const G = 9.81;
const LON_WIN_MS = 100;
const LAT_WIN_M = 5;
const SMOOTH = 3; // ± samples of the moving average (about ±50 ms at 60 Hz)
const MIN_KMH = 40;

const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
function smooth(a, w = SMOOTH) {
  const n = a.length, out = new Array(n);
  let s = 0, c = 0, lo = 0, hi = -1;
  for (let i = 0; i < n; i++) {
    while (hi < Math.min(n - 1, i + w)) { hi++; if (Number.isFinite(a[hi])) { s += a[hi]; c++; } }
    while (lo < i - w) { if (Number.isFinite(a[lo])) { s -= a[lo]; c--; } lo++; }
    out[i] = c ? s / c : NaN;
  }
  return out;
}

/** Path length along the driven line (m), from x/z. */
export function pathLength(x, z) {
  const n = x.length, s = new Array(n); s[0] = 0;
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
  return s;
}

/**
 * Calculated G of a lap's channels {t (ms), spd (km/h), x, z}: {glat, glon} arrays (in g), NaN where it cannot be worked
 * out (the first and last few samples). Lateral sign: the game's (+ = clockwise in raw x/z).
 */
export function calcG(data) {
  const { t, spd, x, z } = data;
  const n = t?.length || 0;
  const glon = new Array(n).fill(NaN), glat = new Array(n).fill(NaN);
  if (n < 5 || !spd || !x || !z) return { glat, glon };
  const v = spd.map((k) => k / 3.6);
  // longitudinal: dv/dt over ±LON_WIN_MS
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    while (a < i && t[i] - t[a] > LON_WIN_MS) a++;
    if (b < i) b = i;
    while (b < n - 1 && t[b + 1] - t[i] <= LON_WIN_MS) b++;
    const dt = (t[b] - t[a]) / 1000;
    if (b > a && dt > 0.02) glon[i] = (v[b] - v[a]) / dt / G;
  }
  // lateral: heading of the chord over ±LAT_WIN_M of path, then its change over ±LAT_WIN_M
  const s = pathLength(x, z);
  const head = new Array(n).fill(NaN);
  a = 0; b = 0;
  for (let i = 0; i < n; i++) {
    while (a < i && s[i] - s[a] > LAT_WIN_M) a++;
    if (b < i) b = i;
    while (b < n - 1 && s[b + 1] - s[i] <= LAT_WIN_M) b++;
    if (s[b] - s[a] > LAT_WIN_M) head[i] = Math.atan2(z[b] - z[a], x[b] - x[a]);
  }
  a = 0; b = 0;
  for (let i = 0; i < n; i++) {
    while (a < i && s[i] - s[a] > LAT_WIN_M) a++;
    if (b < i) b = i;
    while (b < n - 1 && s[b + 1] - s[i] <= LAT_WIN_M) b++;
    const ds = s[b] - s[a];
    if (ds > LAT_WIN_M && Number.isFinite(head[a]) && Number.isFinite(head[b])) glat[i] = -(v[i] * v[i] * wrap(head[b] - head[a])) / ds / G;
  }
  return { glat: smooth(glat), glon: smooth(glon) };
}

function corr(p, q) {
  const n = p.length;
  if (n < 30) return null;
  let sp = 0, sq = 0; for (let i = 0; i < n; i++) { sp += p[i]; sq += q[i]; }
  const mp = sp / n, mq = sq / n;
  let cov = 0, vp = 0, vq = 0, se = 0;
  for (let i = 0; i < n; i++) { const dp = p[i] - mp, dq = q[i] - mq; cov += dp * dq; vp += dp * dp; vq += dq * dq; se += (p[i] - q[i]) ** 2; }
  if (vp < 1e-9 || vq < 1e-9) return { r: null, rmse: Math.sqrt(se / n), n, flat: vp < 1e-9 };
  return { r: cov / Math.sqrt(vp * vq), rmse: Math.sqrt(se / n), n };
}
const r3 = (v) => (v == null ? null : Math.round(v * 1000) / 1000);

// agreement limits: the recorded G counts as agreeing with the calculated G above this correlation and below this error
export const AGREE = { r: 0.9, rmse: 0.25 };

/**
 * Checks a lap's recorded G (glat, glon) against the calculated G. Returns null when the lap has no recorded G, else
 * {n, lat: {r, rmse, sign}, lon: {r, rmse}, agrees}: sign -1 = the game counts lateral G the other way round (the check
 * then compares the flipped values). agrees = both directions within AGREE.
 */
export function checkLap(data) {
  if (!data?.glat || !data?.glon || !data.t?.length) return null;
  const c = calcG(data);
  const keep = [];
  for (let i = 0; i < data.t.length; i++) {
    if (!(data.spd[i] >= MIN_KMH) || (data.kerb?.[i] ?? 0) > 0.05) continue;
    if (!Number.isFinite(c.glat[i]) || !Number.isFinite(c.glon[i]) || !Number.isFinite(data.glat[i]) || !Number.isFinite(data.glon[i])) continue;
    keep.push(i);
  }
  if (keep.length < 60) return null;
  const pick = (a) => keep.map((i) => a[i]);
  const cl = pick(c.glat), rl = pick(data.glat);
  let lat = corr(rl, cl), sign = 1;
  if (lat?.r != null && lat.r < 0) { sign = -1; lat = corr(rl.map((v) => -v), cl); }
  const lon = corr(pick(data.glon), pick(c.glon));
  const ok = (k) => k && k.r != null && k.r >= AGREE.r && k.rmse <= AGREE.rmse;
  return { n: keep.length, lat: { r: r3(lat?.r), rmse: r3(lat?.rmse), sign }, lon: { r: r3(lon?.r), rmse: r3(lon?.rmse) }, agrees: !!(ok(lat) && ok(lon)) };
}

export const AUTO_MIN_LAPS = 10;
/**
 * The G group checked by calculation: {ok, reason} when the game's G agreed with the worked-out G on at least
 * AUTO_MIN_LAPS laps of this game version (80 % of them), else null. conds = laps.cond of own laps, newest first.
 */
export function autoCheck(conds, game) {
  if (!game) return null;
  const s = summarise(conds.filter((c) => c?.game === game).map((c) => c.gcheck));
  if (s.laps < AUTO_MIN_LAPS || s.verdict !== 'agrees') return null;
  return { ok: true, reason: `Checked by calculation on AC EVO ${game}: agrees with G worked out from speed and the driven line on ${s.agree} of ${s.laps} laps.` };
}

/** Summary of the checks of many laps (laps.cond.gcheck): {laps, agree, latSign, verdict: 'agrees' | 'differs' | 'mixed' | 'none'}. */
export function summarise(checks) {
  const c = checks.filter(Boolean);
  if (!c.length) return { laps: 0, agree: 0, latSign: null, verdict: 'none' };
  const agree = c.filter((k) => k.agrees).length;
  const neg = c.filter((k) => k.lat?.sign === -1).length;
  const share = agree / c.length;
  return { laps: c.length, agree, latSign: neg > c.length / 2 ? -1 : 1, verdict: share >= 0.8 ? 'agrees' : share <= 0.2 ? 'differs' : 'mixed' };
}
