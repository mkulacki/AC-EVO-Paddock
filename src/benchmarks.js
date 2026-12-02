// Learning from other drivers (TL7): how the field drives each corner, and a driver rating, from the leaderboard.
//
// Corner benchmarks: the top board laps of a track + car with light telemetry (time, speed, pedals, steering, gear and
// line every 2 m) are downloaded once as laps of source 'online' (src/leaderboard.js fetchOnline), only when the
// driver asks. Each corner of each lap gets the same metrics as your own passes (src/analysis.js cornerMetrics), and
// your typical pass is placed in the field's spread (percentiles, decision TD4: no names on these pages). What the
// drivers who are faster through a corner do differently is said as an association, not a cause. Laps of another game
// version are left out (the newest own lap's version), and nothing is said from fewer than MIN_DRIVERS laps.
//
// Driver rating: from the driver's own board places (the profile the Leaderboards tab reads): per car class, the
// average place as a percentile (100 = P1) over boards with at least 3 drivers, and the median gap to the leader.
// Worked out here, shown to the driver only (TD5), with its history kept in data\rating-history.json.
import fs from 'node:fs';
import path from 'node:path';
import * as db from './db.js';
import * as svc from './service.js';
import { cornerMetrics } from './analysis.js';
import { writeJsonAtomic } from './jsonfile.js';

export const FIELD_MAX = 20;
export const MIN_DRIVERS = 5;
export const MIN_OWN = 3;
const METRICS = [
  { key: 'brakePoint', label: 'brake point', unit: 'm', later: 'brake {n} m later', earlier: 'brake {n} m earlier' },
  { key: 'minSpeed', label: 'apex speed', unit: 'km/h', later: 'carry {n} km/h more to the apex', earlier: 'carry {n} km/h less to the apex' },
  { key: 'throttlePickup', label: 'throttle pick-up', unit: 'm', later: 'pick up the throttle {n} m later', earlier: 'pick up the throttle {n} m earlier' },
  { key: 'exitSpeed', label: 'exit speed', unit: 'km/h', later: 'exit {n} km/h faster', earlier: 'exit {n} km/h slower' },
  { key: 'minGear', label: 'gear', unit: '', later: 'use a gear higher', earlier: 'use a gear lower' },
];
const THRESH = { brakePoint: 5, minSpeed: 2, throttlePickup: 8, exitSpeed: 2, minGear: 0.5 };
const quant = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const p = q * (s.length - 1), i = Math.floor(p); return i + 1 < s.length ? s[i] + (s[i + 1] - s[i]) * (p - i) : s[i]; };
const r1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const gameOf = (l) => { try { return l.cond ? JSON.parse(l.cond).game ?? null : null; } catch { return null; } };

/** Online laps of a combo stored here, one per driver (their fastest), each with its board info. */
function fieldLaps(combo) {
  const laps = db.lapsForCombo(combo.track, combo.layout, combo.car, false).filter((l) => l.source === 'online' && l.valid);
  const byDriver = new Map();
  for (const l of laps) {
    let b = null; try { b = l.board ? JSON.parse(l.board) : null; } catch { /* none */ }
    const who = b?.driver || l.driver || `#${l.id}`;
    if (!byDriver.has(who) || l.lap_time_ms < byDriver.get(who).lap_time_ms) byDriver.set(who, { ...l, boardInfo: b });
  }
  return [...byDriver.values()].sort((a, b) => a.lap_time_ms - b.lap_time_ms);
}

/**
 * The field view of a combo: {state, drivers, own, corners: [{name, label, you: {...}, field: {key: {p10, p50, p90}},
 * percentile, faster: {n, says: [text]}}], text}. state 'none' (no field laps here yet) | 'few' | 'ok'.
 */
export function fieldView(combo, { game = undefined } = {}) {
  const info = svc.comboInfo(combo);
  const own = db.lapsForCombo(combo.track, combo.layout, combo.car, true).filter((l) => l.valid).sort((a, b) => b.recorded_at - a.recorded_at).slice(0, 30);
  const g = game !== undefined ? game : own.length ? gameOf(own[0]) : null;
  let field = fieldLaps(combo);
  const otherVersion = g ? field.filter((l) => l.boardInfo?.game && l.boardInfo.game !== g).length : 0;
  if (g) field = field.filter((l) => !l.boardInfo?.game || l.boardInfo.game === g);
  const out = { combo, game: g, drivers: field.length, own: own.length, otherVersion, corners: [] };
  if (!field.length) return { ...out, state: 'none', text: 'No board laps of this car and track here yet: download the field first.' };
  if (own.length < MIN_OWN) return { ...out, state: 'few', text: `Needs ${MIN_OWN} valid laps of your own here (${own.length} so far).` };
  if (field.length < MIN_DRIVERS) return { ...out, state: 'few', text: `Only ${field.length} driver${field.length === 1 ? '' : 's'} with telemetry on this board${otherVersion ? ` (${otherVersion} more on another game version)` : ''}: at least ${MIN_DRIVERS} are needed to say how the field drives a corner.` };
  const grid = (id) => svc.getResampled(id)?.R;
  const n = info.best ? grid(info.best.id)?.n : null;
  const metricsOf = (laps) => laps.map((l) => { const R = grid(l.id); return R && R.n === n ? info.corners.map((c) => cornerMetrics(R, c)) : null; }).filter(Boolean);
  const mine = metricsOf(own), theirs = metricsOf(field);
  if (theirs.length < MIN_DRIVERS) return { ...out, state: 'few', text: 'The board laps here could not be put on the same distance grid as yours (another track length).' };
  out.corners = info.corners.map((c, k) => {
    const you = {}, fieldQ = {};
    const myTime = quant(mine.map((m) => m[k].timeMs), 0.5);
    const times = theirs.map((m) => m[k].timeMs);
    for (const m of METRICS) {
      const val = (x) => (m.key === 'brakePoint' ? x.brakePoint ?? x.liftPoint : x[m.key]);
      const a = mine.map((x) => val(x[k])).filter(Number.isFinite), b = theirs.map((x) => val(x[k])).filter(Number.isFinite);
      you[m.key] = r1(quant(a, 0.5));
      fieldQ[m.key] = b.length >= MIN_DRIVERS ? { p10: r1(quant(b, 0.1)), p50: r1(quant(b, 0.5)), p90: r1(quant(b, 0.9)) } : null;
    }
    // the drivers faster than your typical pass here: what their median does differently from yours
    const fasterIdx = times.map((t, i) => [t, i]).filter(([t]) => t < myTime - 30).map(([, i]) => i);
    const says = [];
    if (fasterIdx.length >= 3) {
      for (const m of METRICS) {
        const val = (x) => (m.key === 'brakePoint' ? x.brakePoint ?? x.liftPoint : x[m.key]);
        const f = quant(fasterIdx.map((i) => val(theirs[i][k])).filter(Number.isFinite), 0.5), y = you[m.key];
        if (f == null || y == null) continue;
        const diff = f - y;
        if (Math.abs(diff) < THRESH[m.key]) continue;
        const amount = m.key === 'minGear' ? '' : String(Math.round(Math.abs(diff)));
        says.push((diff > 0 ? m.later : m.earlier).replace('{n}', amount));
      }
    }
    const pct = times.length ? Math.round((times.filter((t) => t > myTime).length / times.length) * 100) : null; // share of the field slower than your typical pass
    return { name: c.name, label: c.label, you: { ...you, timeMs: r1(myTime) }, field: { ...fieldQ, timeMs: { p10: r1(quant(times, 0.1)), p50: r1(quant(times, 0.5)), p90: r1(quant(times, 0.9)) } },
      percentile: pct, faster: { n: fasterIdx.length, says } };
  });
  return { ...out, state: 'ok', text: `${theirs.length} board laps${g ? ` on game ${g}` : ''} against your ${mine.length} newest valid laps. These are differences that go with being faster, not proof of what makes the time.` };
}

/** Downloads the field: up to FIELD_MAX board laps with telemetry, fastest first, one per driver (skips ones stored). */
export async function fetchField(combo, board) {
  const r = await board.table({ track: combo.track, layout: combo.layout ?? '', car: combo.car });
  if (!r?.body?.ok) throw Object.assign(new Error(r?.body?.error || 'The leaderboard could not be read'), { code: 502 });
  const rows = r.body.rows.filter((x) => x.tel && !x.me).slice(0, FIELD_MAX);
  let got = 0, failed = 0;
  for (const row of rows) { try { await board.fetchOnline(row.lapId); got++; } catch { failed++; } }
  return { asked: rows.length, got, failed };
}

// ---------------------------------------------------------------- rating
export const RATING_FILE = () => path.join(db.DATA_DIR, 'rating-history.json');
/** Rating per car class from the driver's board places: [{cls, boards, percentile, gapPct}] (boards with 3+ drivers). */
export function rating(profile, classOf = (car) => car) {
  const by = new Map();
  for (const b of profile?.boards || []) {
    if (!(b.of >= 3)) continue;
    const cls = b.carClass || classOf(b.car) || 'Other';
    if (!by.has(cls)) by.set(cls, []);
    const lead = b.leader?.lapMs ?? b.lapMs;
    by.get(cls).push({ pct: ((b.of - b.rank) / (b.of - 1)) * 100, gap: ((b.lapMs - lead) / lead) * 100, w: Math.sqrt(b.of) });
  }
  return [...by].map(([cls, list]) => {
    const w = list.reduce((a, x) => a + x.w, 0);
    return { cls, boards: list.length, percentile: Math.round(list.reduce((a, x) => a + x.pct * x.w, 0) / w), gapPct: r1(quant(list.map((x) => x.gap), 0.5)) };
  }).sort((a, b) => b.boards - a.boards);
}
/** Keeps one rating per class per day; returns the history {cls: [{day, percentile, gapPct}]} (last 365 days). */
export function recordRating(list, now = Date.now()) {
  let h = {}; try { h = JSON.parse(fs.readFileSync(RATING_FILE(), 'utf8')) || {}; } catch { /* first time */ }
  const day = new Date(now).toISOString().slice(0, 10);
  for (const r of list) {
    const arr = (h[r.cls] ||= []).filter((x) => x.day !== day);
    arr.push({ day, percentile: r.percentile, gapPct: r.gapPct, boards: r.boards });
    h[r.cls] = arr.slice(-365);
  }
  try { writeJsonAtomic(RATING_FILE(), h); } catch { /* read-only data dir */ }
  return h;
}
export function ratingHistory() { try { return JSON.parse(fs.readFileSync(RATING_FILE(), 'utf8')) || {}; } catch { return {}; } }
