// Test & approve (Tests page, 2026-12-14): the guided test drive and what Paddock checks by itself.
//
// The test drive: Paddock writes a "Paddock test" setup for one car and track (the game default, with the game's own
// telemetry log switched on: Electronics → Telemetry laps). The driver loads it in the pit box and drives a few laps;
// then
//   - the pit-box readings are approved when they read exactly that file (src/autoverify.js setupEvidence),
//   - once the session ends, the game's MoTeC log of those laps approves what it backs up (tyres, brakes,
//     suspension, slip, temperatures, TC / ABS levels),
//   - the timing and G checks run on every lap as before (src/dataquality.js, src/gcalc.js),
// and a few feature tests answer themselves (autoTests). What is left needs the driver's eyes, on the page or on the
// tablet dash (dashTests / dashAnswer).
import * as channels from './channels.js';
import * as autoverify from './autoverify.js';
import * as ingameTests from './ingametests.js';
import * as testlist from './testlist.js';
import * as setups from './setups.js';
import * as carsDb from './cars.js';
import * as trackdata from './trackdata.js';
import * as db from './db.js';

export const SETUP_NAME = 'Paddock test';
export const TELEMETRY_LAPS = 5;
// the logs are read again at most this often: when asked (Read the game's log now, a session ending) and otherwise
// (the page looking every few seconds)
const MOTEC_FORCED_MS = 3e3, MOTEC_PASSIVE_MS = 60e3;

/**
 * deps: aceDir; ctx() -> {game, paddock, hud, running}; setupLive() (setupTracker.live); session() -> recorder.session;
 * liveCar(); hudStatus() (hudInstall.status quick); frame() -> the latest telemetry frame; aids() (aidsTracker.live);
 * driving() -> true while a session runs (the logs are then read only when asked); log(text).
 */
export function createTestDrive({ aceDir, ctx, setupLive, session, liveCar, hudStatus, frame = () => null, aids = () => null, driving = () => false, log = console.log }) {
  let motec = null, motecAt = 0, setupSeen = 0, testsAt = 0;
  const skippedNow = new Set(); // telemetry checks skipped on the tablet: hidden there until Paddock restarts
  const lapsBetween = (from, to) => db.listLaps().filter((l) => l.source === 'local' && l.recorded_at >= from && l.recorded_at <= to)
    .sort((a, b) => a.recorded_at - b.recorded_at).map((l) => db.getLap(l.id)).filter(Boolean);

  /** Reads the game's MoTeC logs and approves what they back up (force: even if read moments ago). */
  function runMotec(force = false) {
    if (motec && Date.now() - motecAt < (force ? MOTEC_FORCED_MS : MOTEC_PASSIVE_MS)) return motec;
    if (!force && driving()) return motec; // never in the middle of a drive unless asked (reading logs takes a moment)
    motecAt = Date.now();
    try {
      motec = autoverify.runMotec({ aceDir, lapsBetween, game: channels.currentGame() });
      if (motec.approved.length) log(`[tests] approved from the game's MoTeC log: ${motec.approved.join(', ')}`);
    } catch (e) { motec = { checked: Date.now(), error: e.message, verdicts: {}, approved: [] }; }
    return motec;
  }

  /** The pit-box readings: looked at whenever the setup tracker took a new fingerprint. */
  function onSetupLive() {
    const l = setupLive();
    if (!l || l.at === setupSeen) return;
    setupSeen = l.at;
    if (autoverify.approveFromSetup(l)) log('[tests] pit-box readings approved: they read the loaded setup file exactly');
  }

  /** The feature tests Paddock can answer by itself (src/testlist.js `auto`). */
  function autoTests({ force = false } = {}) {
    if (!force && Date.now() - testsAt < 30e3) return;
    testsAt = Date.now();
    const c = ctx();
    if (!c.game) return;
    const say = (id, note) => { try { if (ingameTests.autoSet(id, note, c)) log(`[tests] "${id}" checked by Paddock`); } catch { /* next time */ } };
    try { const h = hudStatus(); if (h?.state === 'current' && h.loader) say('hud-install', `Paddock HUD ${h.installed} and the App Loader are in the game's folder.`); } catch { /* not known */ }
    try {
      // the saved lap time is the game's official one (timing.src 'game'), so the test holds when the last laps of
      // this game version all got it. The running timer's gap at the line (timingSummary's 'warn' above 20 ms; a
      // steady ~35 ms on 0.9.1 and 0.10.1 alike) is not the saved time, so it does not decide this test.
      const t = db.recentConds(200).filter((x) => x.game === c.game && x.timing).slice(0, 10);
      if (t.length >= 3 && t.every((x) => x.timing.src === 'game')) say('rec-laps', `The last ${t.length} laps on AC EVO ${c.game} were saved with the game's official lap time.`);
    } catch { /* not known */ }
    try {
      const gameOf = (sid) => { const l = db.lapsOfSession(sid).find((x) => x.cond); try { return l ? JSON.parse(l.cond).game : null; } catch { return null; } };
      const r = db.listReports().slice(0, 20).find((x) => gameOf(x.sessionId) === c.game);
      if (r) say('after-report', `Session ${r.sessionId} got its report.`);
    } catch { /* not known */ }
  }

  /** The car and track combinations driven lately (newest first), for the test drive's pick. */
  function recentCombos(max = 8) {
    const out = [], seen = new Set();
    for (const s of db.listSessions()) {
      const k = `${s.car}|${s.track}|${s.layout}`;
      if (seen.has(k) || !s.car || !s.track) continue;
      seen.add(k);
      const carId = carsDb.match(s.car)?.id ?? null, trackId = trackdata.find(s.track, s.layout)?.track.id ?? null;
      out.push({ car: s.car, track: s.track, layout: s.layout || '', ready: !!(carId && trackId) });
      if (out.length >= max) break;
    }
    return out;
  }

  /** Writes (or updates) the "Paddock test" setup for a car and track: the game default with telemetry laps on. */
  function prepare({ car, track, layout = '' } = {}) {
    const carId = carsDb.match(String(car || ''))?.id, trackId = trackdata.find(String(track || ''), String(layout || ''))?.track.id;
    if (!carId || !trackId) throw Object.assign(new Error('Paddock does not know this car or track in the game files.'), { code: 400 });
    const mine = setups.list(carId, { id: trackId }).find((f) => f.track.id === trackId && f.name === SETUP_NAME);
    let d;
    if (mine) d = setups.saveValues(mine.id, { telemetry_laps_to_record: TELEMETRY_LAPS });
    else {
      const g = setups.gameSetups(carId)[0];
      if (!g) throw Object.assign(new Error("This car's default setup was not found in the game files."), { code: 400 });
      d = setups.saveValues(g.id, { telemetry_laps_to_record: TELEMETRY_LAPS }, { asName: SETUP_NAME, trackId, from: 'paddock',
        notes: "Made by Paddock for the test drive (Tests page): the game default, with the game's own telemetry log on." });
    }
    const laps = d.values?.find((v) => v.name === 'telemetry_laps_to_record')?.value ?? null;
    const drive = { car: String(car), track: String(track), layout: String(layout || ''), setup: d.name, setupId: d.id, telemetryLaps: laps, at: Date.now() };
    ingameTests.setDrive(drive);
    log(`[tests] test drive prepared: "${d.name}" for ${car} at ${track} ${layout} (telemetry laps ${laps})`);
    return drive;
  }

  /** Everything the Tests page's test drive card needs. */
  function view({ refresh = false } = {}) {
    const s = session(), live = setupLive();
    const sessionLaps = s?.id ? db.lapsOfSession(s.id).length : 0;
    return {
      ...ctx(),
      drive: ingameTests.getDrive(),
      combos: recentCombos(),
      session: s ? { car: s.car, track: s.track, layout: s.layout || '', laps: sessionLaps } : null,
      setup: live ? { name: live.result?.name ?? null, match: live.result?.match ?? null, at: live.at, evidence: autoverify.setupEvidence(live) } : null,
      motec: runMotec(refresh),
      channels: channels.list({ car: liveCar() }),
      minLaps: autoverify.MIN_LAPS,
      setupName: SETUP_NAME,
    };
  }

  // ---------------------------------------------------------------- the tablet dash's Tests screen
  const W = ['FL', 'FR', 'RL', 'RR'];
  const n0 = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '–');
  /** What Paddock reads now for a telemetry group, in one or two short lines for the tablet. */
  function liveLines(id) {
    const f = frame(), p = f?.probe, cd = f?.carData;
    if (id === 'setupProbe' && p) return [`Pressures ${W.map((w, i) => `${w} ${n0(p.pressures?.[i], 1)}`).join(' · ')}`, `Camber ${W.map((w, i) => `${w} ${n0(p.camber?.[i], 2)}`).join(' · ')} · bias ${n0((p.brakeBias <= 1 ? p.brakeBias * 100 : p.brakeBias), 1)} %`];
    if (id === 'conditions' && p) return [`Air ${n0(p.airTemp, 1)} °C · Track ${n0(p.roadTemp, 1)} °C`];
    if (id === 'tyres' && cd?.tyres) return [W.map((w, i) => `${w} ${n0(cd.tyres[i].i)}/${n0(cd.tyres[i].m)}/${n0(cd.tyres[i].o)} °C`).join(' · '), `Pressures ${W.map((w, i) => `${w} ${n0(cd.tyres[i].p, 1)}`).join(' · ')}`];
    if (id === 'brakes' && cd?.tyres) return [`Brakes ${W.map((w, i) => `${w} ${n0(cd.tyres[i].brake)}`).join(' · ')} °C`];
    if (id === 'suspension' && cd?.susp) return [`Travel ${W.map((w, i) => `${w} ${n0(cd.susp[i], 1)}`).join(' · ')} mm`];
    if (id === 'aids') { const a = aids(); const lv = a?.levels?.lv || a?.lv; return lv ? [`TC ${lv.tc ?? '–'} · TC cut ${lv.tcc ?? '–'} · ABS ${lv.abs ?? '–'} · ESC ${lv.esc ?? '–'}`] : []; }
    if (id === 'assists') { const s = aids()?.assists; return s ? [`Auto gearbox ${s.gearbox ? 'on' : 'off'} · auto clutch ${s.clutch ? 'on' : 'off'} · stability ${s.stability ?? '–'} · ideal line ${s.idealLine ? 'on' : 'off'}`] : []; }
    return [];
  }
  /**
   * Whether a telemetry group waits for the driver: groups Paddock cannot approve (assists), and groups whose automatic
   * check found a difference (the game's log differs, or the pit-box readings are close to the loaded setup but not
   * exact). The others approve themselves during the test drive.
   */
  function needsDriver(id) {
    if (!autoverify.AUTO_GROUPS_ALL.includes(id)) return true;
    if (id === 'setupProbe') { const l = setupLive(); return l?.result?.match === 'matched' && !autoverify.setupEvidence(l).ok; }
    return (motec?.verdicts?.[id]?.fail || 0) > 0;
  }
  /**
   * The checks still waiting for the driver, in drive order: telemetry groups that wait for the driver (needsDriver),
   * then feature tests Paddock does not check itself, not answered (or to check again).
   * [{id, kind: 'telemetry' | 'test', title, do: [..], see, live: [..]}]
   */
  function dashTests() {
    const c = ctx(), res = ingameTests.view().results, out = [];
    for (const g of channels.list({ car: liveCar() })) {
      if (!g.confirmable || g.status === 'verified' || (g.status === 'mismatch' && !g.needsRecheck) || skippedNow.has(g.id) || !needsDriver(g.id)) continue;
      const why = g.id === 'setupProbe' ? autoverify.setupEvidence(setupLive()).why : (motec?.verdicts?.[g.id]?.issues || []).join('; ');
      out.push({ id: `telemetry:${g.id}`, kind: 'telemetry', title: g.label, do: [g.check || 'Compare with the game.'], see: 'The values below are the same as the game shows.', live: liveLines(g.id), why: why || null });
    }
    for (const t of testlist.ALL) {
      const r = res[t.id];
      const stale = r && r.state !== 'skipped' && ((c.game && r.game && r.game !== c.game) || (t.hud && c.hud && r.hud && r.hud !== c.hud));
      if ((r && !stale) || (t.auto && (!r || r.by === 'paddock'))) continue; // Paddock answers its own ones
      out.push({ id: t.id, kind: 'test', title: t.title, needs: t.needs || null, do: t.do, see: t.see, auto: t.auto || null, again: !!stale });
    }
    return out;
  }
  /** An answer from the tablet: state 'works' | 'broken' | 'skipped'. */
  function dashAnswer(id, state) {
    if (!['works', 'broken', 'skipped'].includes(state)) throw Object.assign(new Error('Unknown answer'), { code: 400 });
    if (typeof id === 'string' && id.startsWith('telemetry:')) {
      const g = id.slice('telemetry:'.length);
      if (!channels.CONFIRMABLE.includes(g)) throw Object.assign(new Error('Unknown check'), { code: 400 });
      if (state === 'skipped') skippedNow.add(g); else channels.confirm(g, state === 'works', { car: liveCar() });
      return { ok: true };
    }
    if (!testlist.ALL.some((t) => t.id === id)) throw Object.assign(new Error('Unknown test'), { code: 400 });
    ingameTests.set(id, state, '', ctx());
    return { ok: true };
  }

  return { runMotec, onSetupLive, autoTests, prepare, view, dashTests, dashAnswer, recentCombos, needsDriver };
}
