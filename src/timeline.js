// Session timeline (TL2): one strip over the session's clock time with everything that happened in it, for the
// session page's Timeline tab. Built from what Curb & Apex stored: laps (start = saved time minus lap time), the setup each
// lap was recognised as, the lap's own conditions, where invalid laps went off, the 10 Hz car data per lap (src/
// carreport.js), notes and bookmarks, goals met in the session and setup-experiment stints that overlap it.
//
// Out laps, laps through the pits and pauses are not stored (src/recorder.js discards them), so a gap between two
// saved laps is shown as a gap, labelled with its length; Curb & Apex does not guess what happened in it.
import * as db from './db.js';
import * as svc from './service.js';
import * as carreport from './carreport.js';
import * as notes from './notes.js';
import * as channels from './channels.js';

export const GAP_MS = 3000; // a pause between two laps longer than this is shown as a gap

function cornerAt(info, R, lap) {
  const ok = lap?.data?.ok, d = lap?.data?.d;
  const i = Array.isArray(ok) ? ok.findIndex((v) => v === 0) : -1;
  if (i < 0 || !R || !info.corners.length) return null;
  const dist = d[i] * (R.L / (lap.track_length || R.L));
  const c = info.corners.find((x) => dist >= R.d[x.a] && dist <= R.d[x.b]) || info.corners[info.corners.length - 1];
  return { name: c.name, label: c.label, d: Math.round(dist) };
}

export function build(sessionId) {
  const s = db.getSession(sessionId);
  if (!s) throw Object.assign(new Error('session not found'), { code: 404 });
  const metas = db.lapsOfSession(s.id);
  const combo = { track: s.track, layout: s.layout, car: s.car };
  const out = { sessionId: s.id, combo, startedAt: s.started_at, laps: [], gaps: [], setups: [], events: [], car: null, provenance: {} };
  if (!metas.length) return out;

  // all-time best before each lap (own valid laps of this car and track)
  const own = db.lapsForCombo(s.track, s.layout, s.car, true).filter((l) => l.valid).sort((a, b) => a.recorded_at - b.recorded_at);
  const bestBefore = (at) => { let b = null; for (const l of own) { if (l.recorded_at >= at) break; if (b == null || l.lap_time_ms < b) b = l.lap_time_ms; } return b; };
  const sessionBest = Math.min(...metas.filter((l) => l.valid).map((l) => l.lap_time_ms), Infinity);

  let info = null, R = null;
  try { info = svc.comboInfo({ track: s.track, layout: s.layout, car: s.car }); R = info?.best ? svc.getResampled(info.best.id)?.R : null; } catch { info = null; }

  let prevSetup;
  metas.forEach((l, k) => {
    const end = l.recorded_at, start = end - l.lap_time_ms;
    let cond = null; try { cond = l.cond ? JSON.parse(l.cond) : null; } catch { /* none */ }
    const prev = bestBefore(end);
    const lap = { id: l.id, n: l.lap_number, start, end, ms: l.lap_time_ms, valid: !!l.valid, setup: l.setup_name ?? null,
      sessionBest: !!l.valid && l.lap_time_ms === sessionBest, pb: !!l.valid && (prev == null || l.lap_time_ms < prev) && own.length > 1,
      airC: cond?.airC ?? null, roadC: cond?.roadC ?? null, offAt: null };
    if (!l.valid && info) { try { lap.offAt = cornerAt(info, R, db.getLap(l.id)); } catch { /* not known */ } }
    out.laps.push(lap);
    if (k === 0 || l.setup_name !== prevSetup) out.setups.push({ at: start, lapId: l.id, name: l.setup_name ?? null, first: k === 0 });
    prevSetup = l.setup_name;
    const before = k ? out.laps[k - 1].end : s.started_at;
    if (before != null && start - before > GAP_MS) out.gaps.push({ from: before, to: start, ms: start - before, first: k === 0 });
  });
  out.endedAt = out.laps[out.laps.length - 1].end;

  // tyres and brakes per lap (10 Hz car data); their readings' provenance
  try {
    const cr = carreport.build(s.id);
    if (cr.available) out.car = cr.perLap.map((p) => ({ id: p.id, core: p.core, pressure: p.pressure, brakePeak: p.brakePeak }));
  } catch { /* no car data */ }
  for (const g of ['tyres', 'brakes', 'conditions']) { try { out.provenance[g] = channels.status(g); } catch { /* registry */ } }

  // notes and bookmarks, goals met here, experiment stints overlapping the session
  try {
    const n = notes.forSession(s.id);
    if (n.text) out.events.push({ kind: 'note', at: n.updatedAt ?? out.endedAt, text: n.text.slice(0, 200) });
    for (const b of n.bookmarks) out.events.push({ kind: 'bookmark', at: b.createdAt, corner: b.corner, text: b.note });
  } catch { /* none */ }
  try { for (const g of db.listGoals()) if (g.met?.sessionId === s.id) out.events.push({ kind: 'goal', at: g.met.at, text: g.kind === 'drill' ? 'Practice drill met' : 'Goal met', goalId: g.id }); } catch { /* none */ }
  try {
    for (const e of db.listExperiments(combo)) for (const st of e.stints || []) {
      const a = st.startAt, b = st.endAt ?? out.endedAt;
      if (a <= out.endedAt && b >= out.startedAt) out.events.push({ kind: 'stint', at: Math.max(a, out.startedAt), until: Math.min(b, out.endedAt), text: `${e.title || 'Experiment'}: stint on ${st.variant}`, experimentId: e.id });
    }
  } catch { /* none */ }
  out.events.sort((a, b) => a.at - b.at);
  return out;
}
