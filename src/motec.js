// The game's own telemetry logs (MoTeC i2 .ld files) as a second opinion on the shared-memory readings Paddock
// cannot check against the game's screens (src/channels.js: tyres, brakes, suspension, slip, G).
//
// AC EVO writes <Saved Games>\ACE\MoTec\<car>\<track><layout>\<car>_<preset>_<track><layout>_<date>.ld (+ .ldx with
// lap beacons). It records only as many laps as the car setup's "Telemetry Laps" says (Electronics; 0 by default),
// so a log with no laps holds the channel list and no samples. Seen 2026-12-14: 63 float channels at 20–200 Hz:
// SPEED m/s, G_LAT / G_LON m/s², SUS_TRAVEL_xx mm, BRAKE_TEMP_xx C, TYRE_PRESS_xx psi, TYRE_TAIR_xx C,
// {L,C,R}_SURF_TEMP_xx C, WHEEL_SR_xx, ... (xx = LF RF LR RR).
//
// .ld layout (MoTeC i2, as read by the open ldparser): header at 0 {u32 marker, 4x, u32 channel meta ptr, u32 data
// ptr, 20x, u32 event ptr, ... date 16s @94, time 16s @126, driver 64s @158, vehicle 64s @222, venue 64s @350};
// channel meta, a linked list from the meta ptr: {u32 prev, u32 next, u32 data ptr, u32 count, u16 counter,
// u16 type class (7 = float; 0/3/5 = integer), u16 size, u16 Hz, i16 shift, i16 mul, i16 scale, i16 dec,
// 32s name, 8s short name, 12s unit, 40x}; value = (raw / scale * 10^-dec + shift) * mul.
//
// A comparison lines a Paddock lap up with the log (clock first, then the speed traces, which must agree), then
// compares each wheel's readings at the same moments. It only reports; src/autoverify.js decides from these reports
// whether a group counts as checked (it approves, it never rejects: a difference goes to the driver on the Tests page).
import fs from 'node:fs';
import path from 'node:path';

const WHEELS = ['LF', 'RF', 'LR', 'RR']; // Paddock's wheel order (src/shm.js: FL, FR, RL, RR)
const MAX_CHANNELS = 512;

const cstr = (b, o, n) => (o + n <= b.length ? b.toString('latin1', o, o + n).replace(/\0[\s\S]*$/, '').trim() : '');

/** Reads an .ld file. -> { date, time, startMs (local clock, null if unreadable), driver, vehicle, venue, channels: Map name -> {name, unit, hz, n, v: Float64Array} } */
export function parseLd(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 1762) throw new Error('not a MoTeC log (too short)');
  const metaPtr = buf.readUInt32LE(8);
  const head = { date: cstr(buf, 94, 16), time: cstr(buf, 126, 16), driver: cstr(buf, 158, 64), vehicle: cstr(buf, 222, 64), venue: cstr(buf, 350, 64) };
  const channels = new Map();
  const seen = new Set();
  let p = metaPtr;
  while (p && channels.size < MAX_CHANNELS && !seen.has(p) && p + 124 <= buf.length) {
    seen.add(p);
    const c = { next: buf.readUInt32LE(p + 4), data: buf.readUInt32LE(p + 8), n: buf.readUInt32LE(p + 12), cls: buf.readUInt16LE(p + 18), size: buf.readUInt16LE(p + 20),
      hz: buf.readUInt16LE(p + 22), shift: buf.readInt16LE(p + 24), mul: buf.readInt16LE(p + 26), scale: buf.readInt16LE(p + 28), dec: buf.readInt16LE(p + 30),
      name: cstr(buf, p + 32, 32), unit: cstr(buf, p + 72, 12) };
    const read = c.cls === 7 ? (c.size === 4 ? (o) => buf.readFloatLE(o) : c.size === 8 ? (o) => buf.readDoubleLE(o) : null)
      : c.size === 2 ? (o) => buf.readInt16LE(o) : c.size === 4 ? (o) => buf.readInt32LE(o) : null;
    const n = read && c.data + c.n * c.size <= buf.length ? c.n : 0;
    const v = new Float64Array(n);
    const k = (c.scale || 1), f = 10 ** -c.dec, mul = c.mul || 1;
    for (let i = 0; i < n; i++) v[i] = ((read(c.data + i * c.size) / k) * f + c.shift) * mul;
    if (c.name) channels.set(c.name, { name: c.name, unit: c.unit, hz: c.hz, n, v });
    p = c.next;
  }
  return { ...head, startMs: localTime(head.date, head.time), channels };
}

// "27/10/2026" + "22:10:14" (the PC's local time) -> ms
function localTime(date, time) {
  const d = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date), t = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const ms = new Date(Number(d[3]), Number(d[2]) - 1, Number(d[1]), Number(t[1]), Number(t[2]), Number(t[3])).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** The logs under <ACE>\MoTec, newest first: [{file, car, track, mtime, size}] (nothing read yet). */
export function findLogs(aceDir, { max = 200 } = {}) {
  const root = path.join(aceDir, 'MoTec');
  const out = [];
  const walk = (dir, depth) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < 3) walk(p, depth + 1);
      else if (e.isFile() && /\.ld$/i.test(e.name)) {
        try { const st = fs.statSync(p); out.push({ file: p, car: path.basename(path.dirname(path.dirname(p))), track: path.basename(path.dirname(p)), mtime: st.mtimeMs, size: st.size }); } catch { /* gone */ }
      }
    }
  };
  walk(root, 0);
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, max);
}

/** A log's summary: how long it runs and whether it holds samples. */
export function summary(log) {
  const spd = log.channels.get('SPEED');
  const seconds = spd?.n && spd.hz ? spd.n / spd.hz : 0;
  return { startMs: log.startMs, seconds: Math.round(seconds), samples: spd?.n || 0, channels: log.channels.size, vehicle: log.vehicle || null, venue: log.venue || null };
}

// value of a channel at time s (seconds from the log start), linear between samples; null outside
function at(ch, s) {
  if (!ch?.n || !ch.hz) return null;
  const x = s * ch.hz;
  if (x < 0 || x > ch.n - 1) return null;
  const i = Math.floor(x), f = x - i;
  return i + 1 < ch.n ? ch.v[i] * (1 - f) + ch.v[i + 1] * f : ch.v[i];
}
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Where a Paddock lap starts in the log (seconds from its start), from the clocks and then the speed traces.
 * lap: { startMs (wall clock), t: [ms into the lap], spd: [km/h] } -> { offset, speedErrKmh } or null when the
 * traces do not line up (another session, or the clocks too far apart).
 */
export function align(log, lap, { searchS = 30, stepS = 1 / 60 } = {}) {
  const spd = log.channels.get('SPEED');
  if (!spd?.n || !lap.t?.length || log.startMs == null) return null;
  const guess = (lap.startMs - log.startMs) / 1000;
  const idx = []; for (let k = 0; k < lap.t.length; k += 6) idx.push(k); // 10 Hz of the lap is plenty to line up
  const err = (o) => {
    let sum = 0, n = 0;
    for (const k of idx) { const v = at(spd, o + lap.t[k] / 1000); if (v == null) continue; sum += Math.abs(v * 3.6 - lap.spd[k]); n++; }
    return n >= idx.length * 0.9 ? sum / n : Infinity;
  };
  let best = { offset: null, e: Infinity };
  for (let o = guess - searchS; o <= guess + searchS; o += stepS) { const e = err(o); if (e < best.e) best = { offset: o, e }; }
  return best.offset != null && best.e < 1.5 ? { offset: best.offset, speedErrKmh: Math.round(best.e * 100) / 100 } : null;
}

// the reading groups compared; per wheel: Paddock's key in lap.data.car.w[w] and the log channel(s)
const GROUPS = [
  { group: 'tyres', what: 'tyre surface temperatures', unit: '°C', tol: 2.5, side: true, pairs: [['i', 'inner'], ['m', 'C'], ['o', 'outer']] },
  { group: 'tyres', what: 'tyre pressures', unit: 'psi', tol: 0.3, pairs: [['p', 'TYRE_PRESS']] },
  // Paddock's "core" against the game's tyre air temperature: the closest the log has; if they measure different
  // things this reads "differs", and the tyres then wait for the driver's own look (never approved by themselves)
  { group: 'tyres', what: 'tyre core temperatures (game: tyre air)', unit: '°C', tol: 3, pairs: [['c', 'TYRE_TAIR']] },
  { group: 'brakes', what: 'brake temperatures', unit: '°C', tol: 15, pairs: [['b', 'BRAKE_TEMP']] },
  { group: 'suspension', what: 'suspension travel', unit: 'mm', tol: 3, peak: true, pairs: [['s', 'SUS_TRAVEL']] },
  { group: 'slip', what: 'slip ratios', unit: '', tol: 0.03, pairs: [['r', 'WHEEL_SR']] },
];
// a surface-temperature channel for one of Paddock's sides: L is the outer side of a left wheel and the inner side of
// a right one (seen from behind); 'swapped' tries the other way round
function surfChannel(side, w, swapped) {
  if (side === 'C') return `C_SURF_TEMP_${WHEELS[w]}`;
  const left = w % 2 === 0;
  const outerIsL = swapped ? !left : left;
  const L = side === 'outer' ? outerIsL : !outerIsL;
  return `${L ? 'L' : 'R'}_SURF_TEMP_${WHEELS[w]}`;
}

/**
 * Compares one lap with the log. lap: a db lap with data (data.t, data.spd, data.car {k, w[4] {i,m,o,p,b,s,r}}),
 * recorded_at and lap_time_ms. -> { aligned, offset, speedErrKmh, groups: [{group, what, unit, n, diff, verdict, note}] }
 */
export function compareLap(log, lap) {
  const data = lap?.data;
  if (!data?.t?.length || !data?.car?.k?.length) return { aligned: false, reason: 'This lap has no tyre, brake or suspension data.' };
  const a = align(log, { startMs: lap.recorded_at - lap.lap_time_ms, t: data.t, spd: data.spd });
  if (!a) return { aligned: false, reason: "The log's speed trace does not line up with this lap." };
  const ks = data.car.k;
  const tAt = (j) => a.offset + data.t[ks[j]] / 1000;
  const groups = [];
  for (const G of GROUPS) {
    // per mapping (straight, or the sides swapped for surface temperatures): the median gap over all wheels
    const tryMap = (swapped) => {
      const diffs = [];
      for (let w = 0; w < 4; w++) {
        const W = data.car.w?.[w];
        if (!W) continue;
        for (const [key, name] of G.pairs) {
          const ch = log.channels.get(G.side ? surfChannel(name, w, swapped) : `${name}_${WHEELS[w]}`);
          const vals = W[key];
          if (!ch?.n || !Array.isArray(vals)) continue;
          for (let j = 0; j < Math.min(vals.length, ks.length); j++) {
            const s = tAt(j);
            let g;
            if (G.peak) { g = null; for (let q = 0; q <= 6; q++) { const v = at(ch, s - q / 60); if (v != null) g = g == null ? v : Math.max(g, v); } } // Paddock keeps the 100 ms peak
            else g = at(ch, s);
            if (g != null && Number.isFinite(vals[j])) diffs.push(Math.abs(vals[j] - g));
          }
        }
      }
      return { n: diffs.length, diff: median(diffs) };
    };
    const straight = tryMap(false);
    if (!straight.n) continue;
    const swapped = G.side ? tryMap(true) : null;
    const ok = (r) => r && r.diff != null && r.diff <= G.tol;
    let verdict = ok(straight) ? 'match' : 'differs', note = null, r = straight;
    if (!ok(straight) && ok(swapped)) { verdict = 'swapped'; r = swapped; note = 'Inner and outer are the other way round: they match once swapped.'; }
    groups.push({ group: G.group, what: G.what, unit: G.unit, n: r.n, diff: r.diff == null ? null : Math.round(r.diff * 1000) / 1000, tol: G.tol, verdict, note });
  }
  // G: Paddock's 60 Hz channels (in g) against the log's m/s²; the sign may differ
  for (const [key, name, what] of [['glat', 'G_LAT', 'lateral G'], ['glon', 'G_LON', 'longitudinal G']]) {
    const ch = log.channels.get(name), vals = data[key];
    if (!ch?.n || !Array.isArray(vals)) continue;
    const same = [], flip = [];
    for (let k = 0; k < vals.length; k += 6) { const g = at(ch, a.offset + data.t[k] / 1000); if (g == null) continue; same.push(Math.abs(vals[k] - g / 9.81)); flip.push(Math.abs(vals[k] + g / 9.81)); }
    if (!same.length) continue;
    const s = median(same), f = median(flip), tol = 0.08;
    const verdict = s <= tol ? 'match' : f <= tol ? 'swapped' : 'differs';
    groups.push({ group: 'gforce', what, unit: 'g', n: same.length, diff: Math.round(Math.min(s, f) * 1000) / 1000, tol, verdict, note: verdict === 'swapped' ? 'The sign is the other way round.' : null });
  }
  const lock = compareLocks(log, data, tAt);
  if (lock) groups.push(lock);
  // air and track temperature: the lap's average (laps.cond) against the log's over the same lap
  let cond = null; try { cond = typeof lap.cond === 'string' ? JSON.parse(lap.cond) : lap.cond; } catch { /* old row */ }
  for (const [key, name, what] of [['airC', 'AIR_TEMP', 'air temperature'], ['roadC', 'ROAD_TEMP', 'track temperature']]) {
    const ch = log.channels.get(name), mine = cond?.[key];
    if (!ch?.n || !Number.isFinite(mine)) continue;
    const vals = []; for (let k = 0; k < data.t.length; k += 30) { const v = at(ch, a.offset + data.t[k] / 1000); if (v != null) vals.push(v); }
    if (!vals.length) continue;
    const diff = Math.abs(vals.reduce((x, y) => x + y, 0) / vals.length - mine), tol = 1;
    groups.push({ group: 'conditions', what, unit: '°C', n: vals.length, diff: Math.round(diff * 100) / 100, tol, verdict: diff <= tol ? 'match' : 'differs', note: null });
  }
  // TC and ABS levels (from the game's car display through the HUD, laps.aids) against the log's TC / ABS channels.
  // What the log's channels hold is not known for sure: only a level that stays the same all lap on both sides is
  // compared; a channel that moves during the lap (it may be "acting", not the level) gives no verdict
  let aids = null; try { aids = typeof lap.aids === 'string' ? JSON.parse(lap.aids) : lap.aids; } catch { /* old row */ }
  for (const [key, name] of [['tc', 'TC'], ['abs', 'ABS']]) {
    const ch = log.channels.get(name), lv = aids?.lv?.[key];
    if (!ch?.n || !Number.isFinite(lv) || aids.partial || aids.min?.[key] !== lv) continue;
    const vals = []; for (let k = 0; k < data.t.length; k += 6) { const v = at(ch, a.offset + data.t[k] / 1000); if (v != null) vals.push(Math.round(v)); }
    if (vals.length < 10 || Math.min(...vals) !== Math.max(...vals)) continue;
    groups.push({ group: 'aids', what: `${name} level`, unit: '', n: vals.length, diff: Math.abs(vals[0] - lv), tol: 0, verdict: vals[0] === lv ? 'match' : 'differs',
      note: vals[0] === lv ? null : `The HUD says ${name} ${lv}, the log ${vals[0]}.` });
  }
  return { aligned: true, offset: Math.round(a.offset * 100) / 100, speedErrKmh: a.speedErrKmh, groups };
}

// Lock-ups: Paddock's flag (any lock in each 100 ms, lap.data.car.w[w].l) against the log's wheel slip ratio (a wheel
// counts as locked below LOCK_SR). Compared only where either side saw a lock: no lock-ups in the lap gives no verdict.
const LOCK_SR = -0.3;
function compareLocks(log, data, tAt) {
  const ks = data.car.k;
  let either = 0, both = 0;
  for (let w = 0; w < 4; w++) {
    const flags = data.car.w?.[w]?.l, ch = log.channels.get(`WHEEL_SR_${WHEELS[w]}`);
    if (!Array.isArray(flags) || !ch?.n) continue;
    for (let j = 0; j < Math.min(flags.length, ks.length); j++) {
      const s = tAt(j);
      let game = false, seen = false;
      for (let q = 0; q <= 6; q++) { const v = at(ch, s - q / 60); if (v == null) continue; seen = true; if (v <= LOCK_SR) game = true; }
      if (!seen) continue;
      const mine = flags[j] === 1;
      if (mine || game) { either++; if (mine && game) both++; }
    }
  }
  if (either < 3) return null;
  const share = both / either;
  return { group: 'brakes', what: 'lock-ups', unit: '', n: either, diff: Math.round((1 - share) * 100) / 100, tol: 0.4, verdict: share >= 0.6 ? 'match' : 'differs',
    note: `Both saw ${both} of ${either} moments with a locked wheel.` };
}

const cache = new Map(); // file|mtime|laps -> result
/**
 * Every log with samples (newest first, up to maxLogs), each with the Paddock laps driven while it ran, compared.
 * lapsBetween(fromMs, toMs) -> lap rows with data (src/db.js). -> { logs: [{file, car, track, mtime, ...summary,
 * laps: [{id, lapTimeMs, recordedAt, ...compareLap}]}], empty (logs without samples) }
 */
export function checkAll({ aceDir, lapsBetween, maxLogs = 8, maxLaps = 6 }) {
  const all = findLogs(aceDir);
  const logs = [];
  let empty = 0;
  for (const f of all) {
    if (logs.length >= maxLogs) break;
    let log;
    try { log = parseLd(fs.readFileSync(f.file)); } catch { continue; }
    const s = summary(log);
    if (!s.samples) { empty++; continue; }
    const from = (s.startMs ?? f.mtime - s.seconds * 1000) - 60e3, to = (s.startMs ?? f.mtime) + s.seconds * 1000 + 120e3;
    const laps = (lapsBetween(from, to) || []).slice(0, maxLaps);
    const key = `${f.file}|${f.mtime}|${laps.map((l) => l.id).join(',')}`;
    if (!cache.has(key)) {
      const compared = laps.map((l) => {
        let r; try { r = compareLap(log, l); } catch (e) { r = { aligned: false, reason: e.message }; }
        let game = null; try { game = JSON.parse(l.cond || 'null')?.game ?? null; } catch { /* old row */ }
        return { id: l.id, car: l.car, track: l.track, layout: l.layout, game, lapTimeMs: l.lap_time_ms, recordedAt: l.recorded_at, ...r };
      });
      cache.set(key, { file: path.basename(f.file), car: f.car, track: f.track, mtime: f.mtime, ...s, laps: compared });
      if (cache.size > 50) cache.delete(cache.keys().next().value);
    }
    logs.push(cache.get(key));
  }
  return { logs, empty, found: all.length };
}
