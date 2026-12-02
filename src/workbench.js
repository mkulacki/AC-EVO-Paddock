// Analysis workbench (TL3/TL4, #/workbench): the data for a MoTeC-style page where the driver picks the laps, the
// x-axis (distance or time), the channels and the charts. Laps of one track + car on the combo's distance grid
// (src/service.js getResampled), with G worked out from checked readings (src/gcalc.js) and the 10 Hz car data
// (tyres, brakes, suspension, slip: src/recorder.js data.car) placed on the same distance axis. Each channel says
// which reading group it comes from, so the page can show its provenance (src/channels.js).
//
// Worksheets (named chart sets) and math channels are the driver's own, kept in data\workbench.json (decision TD3):
// in backups with the settings, never sent anywhere.
import fs from 'node:fs';
import path from 'node:path';
import * as db from './db.js';
import * as svc from './service.js';
import * as channels from './channels.js';
import { calcG } from './gcalc.js';
import { writeJsonAtomic } from './jsonfile.js';

export const MAX_LAPS = 8;
export const FILE = path.join(db.DATA_DIR, 'workbench.json');
export const LIMITS = { sheets: 40, panels: 16, channels: 8, name: 40, math: 60, expr: 400, unit: 16 };

const W = ['FL', 'FR', 'RL', 'RR'];
// id, label, unit, group (provenance), rate (60 = every grid point, 10 = car data), kind ('line' | 'step')
export const CATALOG = [
  { id: 'spd', label: 'Speed', unit: 'km/h', group: 'core' },
  { id: 'thr', label: 'Throttle', unit: '%', group: 'core', scale: 100 },
  { id: 'brk', label: 'Brake', unit: '%', group: 'core', scale: 100 },
  { id: 'str', label: 'Steering', unit: '−1…1', group: 'core' },
  { id: 'gear', label: 'Gear', unit: '', group: 'core', kind: 'step' },
  { id: 'rpm', label: 'RPM', unit: 'rpm', group: 'core' },
  { id: 'time', label: 'Lap time', unit: 's', group: 'core' },
  { id: 'delta', label: 'Gap to the first lap', unit: 's', group: 'core', derived: true },
  { id: 'glatC', label: 'Lateral G (worked out)', unit: 'g', group: 'calculated' },
  { id: 'glonC', label: 'Longitudinal G (worked out)', unit: 'g', group: 'calculated' },
  { id: 'gsumC', label: 'Combined G (worked out)', unit: 'g', group: 'calculated' },
  { id: 'glat', label: 'Lateral G (game)', unit: 'g', group: 'gforce' },
  { id: 'glon', label: 'Longitudinal G (game)', unit: 'g', group: 'gforce' },
  ...W.map((w, i) => ({ id: `tc${i}`, label: `Tyre core ${w}`, unit: '°C', group: 'tyres', rate: 10 })),
  ...W.map((w, i) => ({ id: `ti${i}`, label: `Tyre inner ${w}`, unit: '°C', group: 'tyres', rate: 10 })),
  ...W.map((w, i) => ({ id: `tm${i}`, label: `Tyre middle ${w}`, unit: '°C', group: 'tyres', rate: 10 })),
  ...W.map((w, i) => ({ id: `to${i}`, label: `Tyre outer ${w}`, unit: '°C', group: 'tyres', rate: 10 })),
  ...W.map((w, i) => ({ id: `tp${i}`, label: `Tyre pressure ${w}`, unit: 'psi', group: 'tyres', rate: 10 })),
  ...W.map((w, i) => ({ id: `bt${i}`, label: `Brake temperature ${w}`, unit: '°C', group: 'brakes', rate: 10 })),
  ...W.map((w, i) => ({ id: `su${i}`, label: `Suspension travel ${w}`, unit: 'mm', group: 'suspension', rate: 10 })),
  { id: 'rh0', label: 'Ride height front', unit: 'mm', group: 'suspension', rate: 10 },
  { id: 'rh1', label: 'Ride height rear', unit: 'mm', group: 'suspension', rate: 10 },
  ...W.map((w, i) => ({ id: `sa${i}`, label: `Slip angle ${w}`, unit: 'rad', group: 'slip', rate: 10 })),
  ...W.map((w, i) => ({ id: `sr${i}`, label: `Slip ratio ${w}`, unit: '', group: 'slip', rate: 10 })),
];
const CAR_KEY = { tc: 'c', ti: 'i', tm: 'm', to: 'o', tp: 'p', bt: 'b', su: 's', sa: 'a', sr: 'r' };

// built-in worksheets: [name, [panels]]; a panel = {type: 'line', title, channels} (TL4 adds scatter, histogram, sectors)
export const BUILT_IN = [
  { name: 'Overview', builtIn: true, panels: [
    { type: 'line', title: 'Gap', channels: ['delta'], height: 120 }, { type: 'line', title: 'Speed', channels: ['spd'], height: 170 },
    { type: 'line', title: 'Pedals', channels: ['thr', 'brk'] }, { type: 'line', title: 'Steering', channels: ['str'], height: 100 },
    { type: 'line', title: 'Gear', channels: ['gear'], height: 80 }] },
  { name: 'Braking', builtIn: true, panels: [
    { type: 'line', title: 'Speed', channels: ['spd'], height: 160 }, { type: 'line', title: 'Brake', channels: ['brk'] },
    { type: 'line', title: 'Deceleration', channels: ['glonC'] }, { type: 'line', title: 'Steering', channels: ['str'], height: 100 },
    { type: 'line', title: 'Brake temperatures', channels: ['bt0', 'bt1'] }] },
  { name: 'Traction', builtIn: true, panels: [
    { type: 'line', title: 'Throttle', channels: ['thr'] }, { type: 'line', title: 'Lateral and longitudinal G', channels: ['glatC', 'glonC'] },
    { type: 'line', title: 'Rear slip ratio', channels: ['sr2', 'sr3'] }, { type: 'line', title: 'Gear', channels: ['gear'], height: 80 }] },
  { name: 'Tyres', builtIn: true, panels: [
    { type: 'line', title: 'Tyre core', channels: ['tc0', 'tc1', 'tc2', 'tc3'], height: 160 }, { type: 'line', title: 'Pressures', channels: ['tp0', 'tp1', 'tp2', 'tp3'] },
    { type: 'line', title: 'Front left across the tread', channels: ['ti0', 'tm0', 'to0'] }, { type: 'line', title: 'Front right across the tread', channels: ['ti1', 'tm1', 'to1'] }] },
];

const r = (v, p) => (Number.isFinite(v) ? Math.round(v * p) / p : null);
const pack = (a, p) => a.map((v) => r(v, p));

/** The 10 Hz car data of a raw lap on the combo's distance axis: {d: [], <channel id>: []} or null. */
function carOnGrid(lap, scale) {
  const car = lap.data?.car;
  if (!car?.k?.length) return null;
  const d = car.k.map((k) => r((lap.data.d[k] ?? 0) * scale, 10));
  const out = { d };
  for (const [pre, key] of Object.entries(CAR_KEY)) for (let w = 0; w < 4; w++) { const a = car.w?.[w]?.[key]; if (a?.length) out[`${pre}${w}`] = pack(a, key === 'a' ? 10000 : key === 'r' ? 1000 : 10); }
  if (car.rh0?.length) out.rh0 = pack(car.rh0, 10);
  if (car.rh1?.length) out.rh1 = pack(car.rh1, 10);
  return out;
}

/**
 * Laps for the workbench: {combo, grid, laps: [{meta, trace, car}], available, corners, sectors, map, catalog}.
 * ids = lap ids (the first one's track + car is the combo; laps of other combos are left out, with a note).
 */
export function lapData(ids) {
  const want = [...new Set(ids.map(Number).filter((x) => x > 0))].slice(0, MAX_LAPS);
  if (!want.length) throw Object.assign(new Error('Pick a lap'), { code: 400 });
  const first = svc.getResampled(want[0]);
  if (!first) throw Object.assign(new Error('Lap not found'), { code: 404 });
  const combo = { track: first.meta.track, layout: first.meta.layout, car: first.meta.car };
  const notes = [];
  const laps = [];
  for (const id of want) {
    const e = id === want[0] ? first : svc.getResampled(id);
    if (!e) { notes.push(`Lap #${id} was not found.`); continue; }
    if (e.meta.track !== combo.track || e.meta.layout !== combo.layout || e.R.n !== first.R.n) { notes.push(`Lap #${id} is from another track or layout: left out.`); continue; }
    const R = e.R, g = calcG(R);
    const raw = db.getLap(id);
    const scale = raw?.track_length > 0 ? R.L / raw.track_length : 1;
    const s = e.meta.session_id != null ? db.getSession(e.meta.session_id) : null;
    laps.push({
      meta: { id, lap: e.meta.lap_number, ms: e.meta.lap_time_ms, valid: !!e.meta.valid, car: e.meta.car, driver: e.meta.driver, source: e.meta.source,
        sessionId: e.meta.session_id, at: e.meta.recorded_at, sessionAt: s?.started_at ?? null, setup: e.meta.setup_name ?? null },
      trace: { t: pack(R.t, 1), spd: pack(R.spd, 10), thr: pack(R.thr, 1000), brk: pack(R.brk, 1000), str: pack(R.str, 1000), gear: R.gear, rpm: pack(R.rpm, 1),
        x: pack(R.x, 100), z: pack(R.z, 100), glat: pack(R.glat, 100), glon: pack(R.glon, 100), glatC: pack(g.glat, 100), glonC: pack(g.glon, 100) },
      car: raw ? carOnGrid(raw, scale) : null,
    });
  }
  const info = svc.comboInfo(combo);
  const model = svc.trackModel(combo.track, combo.layout);
  // other laps of this track (any car), newest first, for the lap picker
  const available = db.listLaps().filter((l) => l.track === combo.track && l.layout === combo.layout).slice(0, 300)
    .map((l) => ({ id: l.id, lap: l.lap_number, ms: l.lap_time_ms, valid: !!l.valid, car: l.car, at: l.recorded_at, sessionId: l.session_id, source: l.source, driver: l.source === 'local' ? null : l.driver }));
  const status = Object.fromEntries([...new Set(CATALOG.map((c) => c.group))].map((gr) => [gr, gr === 'calculated' ? 'calculated' : (() => { try { return channels.status(gr); } catch { return 'unverified'; } })()]));
  return {
    combo, notes, grid: { L: first.R.L, step: first.R.step, n: first.R.n, d: pack(first.R.d, 10) }, laps, available,
    corners: info.corners.map((c) => ({ n: c.n, name: c.name, label: c.label, apex: r(first.R.d[c.apexIdx], 1), start: r(first.R.d[c.a], 1), end: r(first.R.d[c.b], 1) })),
    sectors: model?.sectors?.length ? model.sectors.map((s) => r(s * (first.R.L / model.L), 1)) : [],
    map: model ? { left: model.left, right: model.right } : null,
    bestMs: info.best?.lap_time_ms ?? null, idealMs: info.ideal?.timeMs ?? null,
    catalog: CATALOG.map((c) => ({ ...c, status: status[c.group] })),
  };
}

// ---------------------------------------------------------------- the driver's worksheets and math channels
// eslint-disable-next-line no-control-regex
const txt = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');
export const PANEL_TYPES = ['line', 'scatter', 'histogram', 'sectors', 'gg'];
// review fix: math channel names never shadow a trace channel (t, x, z, d) or an Object.prototype name (constructor, …)
const RESERVED = new Set(['t', 'd', 'x', 'z', ...Object.getOwnPropertyNames(Object.prototype)]);
const idOk = (s) => typeof s === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(s) && !RESERVED.has(s);

function normPanel(p) {
  if (!p || !PANEL_TYPES.includes(p.type)) return null;
  const out = { type: p.type, title: txt(p.title, 60) };
  if (Array.isArray(p.channels)) out.channels = p.channels.filter(idOk).slice(0, LIMITS.channels);
  if (idOk(p.x)) out.x = p.x;
  if (idOk(p.y)) out.y = p.y;
  if (idOk(p.channel)) out.channel = p.channel;
  if (Number.isFinite(+p.height)) out.height = Math.max(60, Math.min(400, Math.round(+p.height)));
  if (Number.isFinite(+p.bins)) out.bins = Math.max(5, Math.min(100, Math.round(+p.bins)));
  if (p.by === 'corners' || p.by === 'sectors') out.by = p.by;
  return out;
}
/** A saved file's content as far as it is valid: {sheets: [{name, panels}], math: [{id, name, expr, unit, car}]}. */
export function normalise(x) {
  const sheets = [], names = new Set(BUILT_IN.map((s) => s.name.toLowerCase()));
  for (const s of Array.isArray(x?.sheets) ? x.sheets : []) {
    const name = txt(s?.name, LIMITS.name);
    if (!name || names.has(name.toLowerCase())) continue;
    const panels = (Array.isArray(s.panels) ? s.panels : []).map(normPanel).filter(Boolean).slice(0, LIMITS.panels);
    if (!panels.length) continue;
    names.add(name.toLowerCase()); sheets.push({ name, panels });
    if (sheets.length >= LIMITS.sheets) break;
  }
  const math = [], ids = new Set(CATALOG.map((c) => c.id));
  for (const m of Array.isArray(x?.math) ? x.math : []) {
    if (!idOk(m?.id) || ids.has(m.id)) continue;
    const expr = txt(m.expr, LIMITS.expr);
    if (!expr) continue;
    ids.add(m.id);
    math.push({ id: m.id, name: txt(m.name, LIMITS.name) || m.id, expr, unit: txt(m.unit, LIMITS.unit), car: txt(m.car, 80) || null });
    if (math.length >= LIMITS.math) break;
  }
  return { sheets, math };
}
export function load() {
  try { return normalise(JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch { return { sheets: [], math: [] }; }
}
export function save(x) {
  const v = normalise(x);
  writeJsonAtomic(FILE, v);
  return v;
}
/** The worksheets the page offers: built-in first, then the driver's, and the math channels. */
export const library = () => { const own = load(); return { sheets: [...BUILT_IN, ...own.sheets], math: own.math, limits: LIMITS }; };
