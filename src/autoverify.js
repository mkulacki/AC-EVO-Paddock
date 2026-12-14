// Test & approve (2026-12-14): Paddock approves the telemetry readings by itself wherever it has the game's own word
// to compare them with, so the driver only looks at what cannot be checked that way (Tests page, tablet dash).
//
//   setupProbe   the pit-box readings (pressures, camber, brake bias) equal the values of the setup file that was
//                recognised as loaded (src/setupmatch.js), to within what the file can hold
//   tyres, brakes, suspension, slip, conditions, aids
//                match the game's own MoTeC log (src/motec.js) on MIN_LAPS laps of this game version, with no lap
//                that differs
//
// It approves and never rejects: a difference is shown to the driver, who decides (a log channel may simply measure
// something else). An approval is an ordinary check record (src/channels.js confirmAuto, method "automatic: ..."), so
// it counts only on the game version and reader it was made with, like the driver's own, and never replaces the
// driver's own answer.
import * as channels from './channels.js';
import * as motec from './motec.js';

export const MIN_LAPS = 2;
// what a MoTeC comparison must hold for a group to count (each lap); 'any' = at least one of them
const NEEDS = {
  tyres: { all: ['tyre surface temperatures', 'tyre pressures'] },
  brakes: { all: ['brake temperatures'] },
  suspension: { all: ['suspension travel'] },
  slip: { all: ['slip ratios'] },
  conditions: { all: ['air temperature', 'track temperature'] },
  aids: { any: ['TC level', 'ABS level'] },
};
export const MOTEC_GROUPS = Object.keys(NEEDS);
/** Every group Paddock can approve by itself: the log's ones and the pit-box readings. */
export const AUTO_GROUPS_ALL = ['setupProbe', ...MOTEC_GROUPS];

// the setup file's values against the pit-box readings: closer than this on every value (the file's own steps are
// 0.1 psi, 0.1° and 0.5 % or finer; the readings of a setup really loaded land on them)
const EXACT = { pressure: 0.15, camber: 0.06, brake_bias: 0.3, fuel: 0.6 };

/**
 * Per group, from motec.checkAll's result: {pass, fail, car (of the newest passing lap), issues: [text]}. Only laps
 * driven on `game` count (laps from before Paddock recorded the game version do not).
 */
export function motecVerdicts(result, game) {
  const by = Object.fromEntries(MOTEC_GROUPS.map((g) => [g, { pass: 0, fail: 0, car: null, carAt: 0, issues: [] }]));
  for (const log of result?.logs || []) for (const l of log.laps || []) {
    if (!l.aligned || !game || l.game !== game) continue;
    for (const g of MOTEC_GROUPS) {
      const parts = (l.groups || []).filter((x) => x.group === g);
      const have = new Set(parts.map((x) => x.what));
      const need = NEEDS[g];
      if (need.all ? !need.all.every((w) => have.has(w)) : !need.any.some((w) => have.has(w))) continue;
      const v = by[g];
      const bad = parts.filter((x) => x.verdict !== 'match');
      if (!bad.length) { v.pass++; if ((l.recordedAt || 0) >= v.carAt) { v.car = l.car; v.carAt = l.recordedAt || 0; } continue; }
      v.fail++;
      for (const x of bad) {
        const t = `${x.what}: ${x.note || (x.verdict === 'swapped' ? 'the other way round' : `typical gap ${x.diff}${x.unit ? ` ${x.unit}` : ''}, allowed ${x.tol}`)}`;
        if (!v.issues.includes(t) && v.issues.length < 6) v.issues.push(t);
      }
    }
  }
  for (const v of Object.values(by)) delete v.carAt;
  return by;
}

/** Approves every group the log backs up. -> [group ids approved now] */
export function approveFromMotec(verdicts) {
  const done = [];
  for (const [g, v] of Object.entries(verdicts)) {
    if (v.pass < MIN_LAPS || v.fail) continue;
    try { if (channels.confirmAuto(g, { method: `the game's MoTeC log, ${v.pass} laps`, car: v.car })) done.push(g); } catch { /* not approvable */ }
  }
  return done;
}

/**
 * The pit-box readings against the recognised setup file (setupTracker.live()). -> {ok, why} ; ok: every pressure
 * and camber and the brake bias read the file's value.
 */
export function setupEvidence(live) {
  const m = live?.result;
  if (!m || m.match !== 'matched') return { ok: false, why: 'No saved setup recognised in the pit box yet.' };
  const score = (m.scores || []).find((s) => s.name === m.name);
  const parts = score?.parts || [];
  const kind = (k) => k.replace(/_(FL|FR|RL|RR)$/, '');
  const n = (k) => parts.filter((p) => kind(p.k) === k).length;
  if (n('pressure') < 4 || n('camber') < 4) return { ok: false, why: 'Not every tyre pressure and camber was read.' };
  if (!n('brake_bias')) {
    return { ok: false, why: score?.bias === false
      ? `"${m.name}" has no brake bias (this car's bias is not adjustable), so the bias reading cannot be checked: do the test drive with a car that has adjustable brake bias, such as a GT3 car.`
      : 'The brake bias was not read, or it reads far from the setup.' };
  }
  const off = parts.filter((p) => Math.abs(p.you - p.file) > (EXACT[kind(p.k)] ?? 0));
  if (off.length) return { ok: false, why: `Close to "${m.name}", but not exact: ${off.map((p) => `${p.k} ${p.you} against ${p.file}`).join(', ')}.` };
  return { ok: true, why: `Every pressure, camber and the brake bias read exactly what "${m.name}" says.`, setup: m.name };
}

/** Approves the pit-box readings when they read exactly the loaded setup file. -> true when approved now */
export function approveFromSetup(live) {
  const e = setupEvidence(live);
  if (!e.ok) return false;
  try { return channels.confirmAuto('setupProbe', { method: `the loaded setup file "${String(e.setup).slice(0, 24)}"` }); } catch { return false; }
}

/**
 * One run over the game's MoTeC logs (src/motec.js checkAll), approving what they back up.
 * -> {checked: Date.now(), verdicts, approved, logs: number of logs with laps, found}
 */
export function runMotec({ aceDir, lapsBetween, game }) {
  const r = motec.checkAll({ aceDir, lapsBetween });
  const verdicts = motecVerdicts(r, game);
  const approved = approveFromMotec(verdicts);
  return { checked: Date.now(), verdicts, approved, logs: r.logs.length, found: r.found, empty: r.empty };
}
