// Live HUD data: delta to the all-time best (or ideal / session best), predicted lap, trend,
// corner-by-corner gain/loss and the next corner's reference numbers. Fed from the 60 Hz telemetry loop.
import * as db from './db.js';
import * as svc from './service.js';
import * as cornernames from './cornernames.js';
import { cornersOnGrid } from './track.js';
import { cornerMetrics } from './analysis.js';
import { STATUS } from './shm.js';
import * as cars from './cars.js';
import * as settings from './settings.js';
import * as marks from './brakemarks.js';
import * as guide from './guide.js';
import * as errormap from './errormap.js';
import { perf } from './perf.js';
import { summary as statSummary } from './stats.js';
import { RULES as ANALYSIS_RULES } from './opportunities.js';
import { ERAS, CURRENT } from './eras.js';

const MODES = ['best', 'ideal', 'session', 'board']; // board (TL7): a leaderboard lap, when Settings asks for one
const LABELS = { best: 'All-time best', ideal: 'Ideal lap', session: 'Session best', board: 'Leaderboard lap' };
// the best lap's label when physics eras matter (src/eras.js): "Best on 0.10" once older laps are left out, "Best
// (before 0.10)" while every lap is older than the current physics; null = the usual label
function eraRefLabel(era) {
  if (!era || era.index == null) return null;
  if (era.current) return era.older ? `Best on ${ERAS[CURRENT - 1].id}` : null;
  return `Best (before ${ERAS[era.index]?.id ?? ERAS[CURRENT - 1].id})`;
}
const TREND_WINDOW_MS = 1000;
const CORNER_SHOW_MS = 8000;
const SAVED_SHOW_MS = 8000;
// PL9: how long a brake / throttle result shows is a setting (hud.cueHoldMs, default 6 s as before)
const LIFT_SAMPLES = 5;   // ~80 ms at 60 Hz
const PICKUP_SAMPLES = 4;
const AHEAD_STEP_M = 5;   // the reference lap's pedals ahead of the car, for the HUD's input markers:
const AHEAD_N = 40;       // 40 points 5 m apart = 200 m, enough for the 0.2 s between the game's reads
const SHIFT_AT = 0.96;    // share of the redline where the shift lights flash (outside the game)
const FUEL_LAPS = 5;      // laps averaged for fuel use
const SUMMARY_SHOW_MS = 8000; // the post-lap summary (part 'summary', off by default), as long as "saved"
export const TEL_STALE_MS = 500; // live, but the game's telemetry has not changed for this long: labelled stale (PL9)
const DELTA_MAX_MS = 120000;  // a delta beyond 2 minutes is not a delta (a reset, a teleport): labelled invalid

/**
 * PL9 telemetry freshness for the HUD. status: the recorder's ('live', 'pause', 'replay', 'menu', ...); packetAt: when
 * the game's packet id last changed (src/server.js). -> {state: 'ok' | 'stale' | 'paused' | 'none', ageMs}
 * (server.js already treats 3 s without a change as "game not running"; between TEL_STALE_MS and that it is stale).
 */
export function freshness({ status, packetAt, now }) {
  if (status === 'pause') return { state: 'paused', ageMs: null };
  if (status !== 'live') return { state: 'none', ageMs: null };
  const ageMs = packetAt > 0 ? Math.max(0, now - packetAt) : null;
  return { state: ageMs != null && ageMs > TEL_STALE_MS ? 'stale' : 'ok', ageMs };
}

/**
 * PL9 live consistency (part 'consistency', off by default): the spread of this session's valid lap times. Nothing is
 * shown from fewer than the PL6 minimum (5 valid laps); the spread is the middle half (IQR, robust to one bad lap)
 * and the confidence word follows PL6 (docs/platform/ANALYSIS.md). Lap times only: no corner thresholds.
 */
export function lapConsistency(times) {
  const n = times.length, R = ANALYSIS_RULES;
  if (n < R.minPasses) return { n, need: R.minPasses, spreadMs: null, medianMs: null, confidence: 'insufficient' };
  const s = statSummary(times);
  return { n, need: R.minPasses, spreadMs: Math.round(s.iqr), medianMs: Math.round(s.median),
    confidence: n < R.confidence.medium ? 'low' : n < R.confidence.high ? 'medium' : 'high' };
}

export class LiveHud {
  constructor(recorder) {
    this.rec = recorder;
    this.mode = 'best';
    this.refs = null;        // loaded references for the current combo
    this.targetSource = null; // (session) -> the leaderboard driver to beat {rank, of, name, lapMs, sectors} (src/leaderboard.js)
    this.boardRefSource = null; // TL7: async (session) -> {lapId, label} of a leaderboard lap to use as a reference, or null
    this.boardSource = null;  // (session) -> the board window {of, rows: [{rank, name, lapMs, me, local, gapMs}]} (src/leaderboard.js)
    this.refsKey = null;
    this.cur = null;         // per-lap tracking (corner crossings)
    this.ring = [];          // [{at, delta}] for the trend
    this.delta = null;
    this.lastCorner = null;  // {name, deltaMs, at}
    this.cueRes = { brake: null, throttle: null }; // this lap's brake / throttle points vs the reference
    this.saved = null;       // {id, lapTimeMs, valid, pb, at}
    this.frame = null;
    this.lastSectors = null; // the previous lap's sector times, shown until this lap overwrites them
    this.fuel = { lap: null, start: null, pit: false, used: [] }; // litres used per lap
    this.redline = { key: null, rpm: null, seen: 0 }; // from the car catalogue, else the highest rpm seen
    this.prevCorners = [];   // the corner gains / losses of the lap that just ended (post-lap summary)
    this.summary = null;     // {lapMs, valid, pb, vsRefMs, refMode, gain, loss, at}
    this.sessLaps = [];      // this session's valid lap times (live consistency)
    recorder.on('lap', (l) => this.onLap(l));
    recorder.on('session', () => { this.refsKey = null; this.loading = null; this.fuel.used = []; this.redline.key = null; this.sessLaps = []; this.summary = null; });
  }

  setMode(mode) {
    if (mode === 'cycle') {
      const avail = MODES.filter((m) => this.refFor(m));
      const i = avail.indexOf(this.mode);
      mode = avail.length ? avail[(i + 1) % avail.length] : 'best';
    }
    if (!MODES.includes(mode)) throw new Error('unknown reference');
    this.mode = mode;
    this.ring = [];
  }

  onLap(l) {
    const prevBest = this.refs?.best?.timeMs ?? null;
    this.saved = { id: l.id, lapTimeMs: l.lapTimeMs, valid: l.valid, pb: l.valid && (prevBest == null || l.lapTimeMs < prevBest), at: Date.now() };
    if (l.valid && l.lapTimeMs > 0) { this.sessLaps.push(l.lapTimeMs); if (this.sessLaps.length > 200) this.sessLaps.shift(); }
    // post-lap summary: the time against the reference the HUD was using, the corner that gained most and lost most
    const ref = this.refs?.[this.mode] ?? null, cs = this.prevCorners || [];
    let gain = null, loss = null;
    for (const c of cs) {
      if (c.deltaMs < 0 && (!gain || c.deltaMs < gain.deltaMs)) gain = c;
      if (c.deltaMs > 0 && (!loss || c.deltaMs > loss.deltaMs)) loss = c;
    }
    this.summary = { lapMs: l.lapTimeMs, valid: !!l.valid, pb: this.saved.pb, vsRefMs: ref?.timeMs ? l.lapTimeMs - ref.timeMs : null, refMode: this.mode,
      gain: gain && { name: gain.name, deltaMs: gain.deltaMs }, loss: loss && { name: loss.name, deltaMs: loss.deltaMs }, at: this.saved.at };
    this.prevCorners = [];
    this.refsKey = null; this.loading = null; // best / ideal / session best may have changed: loaded again
  }

  // ------------------------------------------------------------ references
  // The reference laps for this session's car and track. Worked out in the background (PL3): with a long history
  // this reads hundreds of laps, which used to hold the 60 Hz telemetry loop for seconds at the start of a session
  // and, past 300 laps, after every lap. Meanwhile the HUD keeps the references it had for the same car and track
  // (a lap was just saved), or shows none (a new car or track), as it does when there are no laps yet.
  loadRefs() {
    const s = this.rec.session;
    const key = s ? `${s.key}|${s.id}` : null;
    if (key === this.refsKey) return this.refs;
    if (!s) { this.refsKey = null; this.refs = null; this.loading = null; return null; }
    if (this.loading?.key === key) return this.loading.keep;
    // same car and track: keep the all-time references; this session's (session best, sector bests) only if it is
    // the same session, as before PL3 (a new session starts without them)
    const keep = this.refs && this.refsCombo === s.key ? (this.refsSession === s.id ? this.refs : withoutSession(this.refs)) : null;
    const job = { key, keep };
    this.loading = job;
    const t0 = performance.now();
    this.prepareRefs(s).then((refs) => {
      if (this.loading !== job) return; // the session or the laps changed meanwhile: a newer load runs
      this.loading = null; this.refs = refs; this.refsKey = key; this.refsCombo = s.key; this.refsSession = s.id;
      perf.record('hudRefs', performance.now() - t0);
    }, (e) => {
      if (this.loading !== job) return;
      // shown as no reference (as with no laps), in the log and in Diagnostics; tried again after the next lap
      console.error('[hud] reference load failed:', e.message);
      perf.error('hudRefs');
      this.loading = null; this.refs = null; this.refsKey = key; this.refsCombo = s.key; this.refsSession = s.id;
    });
    return keep;
  }

  /** The references, read in slices (src/service.js comboInfoAsync): the same result as reading them at once. */
  async prepareRefs(s) {
    const info = await svc.comboInfoAsync(s);
    const sb = s.id ? db.bestLapOfSession(s.id) : null;
    await svc.warmLaps([info.best?.id, sb?.id]);
    const refs = { corners: info.corners, best: null, ideal: null, session: null, board: null };
    if (info.best) {
      const e = svc.getResampled(info.best.id);
      if (e) refs.best = { id: info.best.id, timeMs: info.best.lap_time_ms, at: info.best.recorded_at, R: e.R, label: eraRefLabel(info.era) };
    }
    if (info.ideal) refs.ideal = { id: 'ideal', timeMs: info.ideal.timeMs, R: info.ideal.R };
    if (sb) {
      const e = svc.getResampled(sb.id);
      if (e && (!refs.best || e.R.n === refs.best.R.n)) refs.session = { id: sb.id, timeMs: sb.lap_time_ms, R: e.R };
    }
    // TL7: a leaderboard lap (downloaded once); on a track with no lap of your own its corners come from the track model
    try {
      const b = this.boardRefSource ? await this.boardRefSource(s) : null;
      const e = b ? svc.getResampled(b.lapId) : null;
      const same = e && e.meta.track === s.track && e.meta.layout === s.layout && e.meta.car === s.car; // never a lap of another combo
      if (same && (!refs.best || e.R.n === refs.best.R.n)) {
        refs.board = { id: b.lapId, timeMs: e.meta.lap_time_ms, R: e.R, label: b.label };
        if (!refs.corners.length) { const model = svc.trackModel(s.track, s.layout); if (model?.corners?.length) refs.corners = cornernames.label(cornersOnGrid(model, e.R), cornernames.labelsFor(model)); }
      }
    } catch (err) { console.log(`[hud] leaderboard reference not loaded: ${err.message}`); }
    for (const m of MODES) if (refs[m]) refs[m].metrics = refs.corners.map((c) => cornerMetrics(refs[m].R, c));
    refs.sectors = refs.best ? await svc.runInSlices(sectorSteps(s, refs.best.R)) : null;
    return refs;
  }

  refFor(mode) { return this.loadRefs()?.[mode] ?? null; }

  /** Live, but the game's telemetry stopped changing (PL9): no cue is worked out from it. */
  telemetryStale(now = Date.now()) { return freshness({ status: this.rec.state.status, packetAt: this.rec.state.packetAt, now }).state === 'stale'; }

  // ------------------------------------------------------------ per frame
  onFrame(f) {
    this.frame = f;
    if (!f || f.status !== STATUS.LIVE) return;
    const lap = this.rec.lap;
    if (lap && f.fuel > 0) this.trackFuel(f, lap);
    if (f.rpm > this.redline.seen) this.redline.seen = f.rpm;
    const ref = this.refFor(this.mode);
    if (!lap || !lap.full || f.inPit) { this.delta = null; this.cur = null; return; }
    const b = lap.buf, n = b.d.length;
    if (!n) return;
    const d = b.d[n - 1], t = f.lapTimeMs;

    // new lap: close the corner that ended at the line, and the last sector
    if (!this.cur || this.cur.lap !== lap) {
      if (this.rec.session) svc.learnStart(this.rec.session, { x: b.x[0], z: b.z[0], d: b.d[0] });
      if (this.cur && ref) this.closeCorner(this.cur, ref, this.cur.lastD, this.cur.lastT, true);
      if (this.cur) { this.closeSectors(this.cur, f); this.prevCorners = this.cur.corners; }
      this.cur = { lap, cross: new Map([[0, 0]]), lastD: null, lastT: null, k: 0, sk: 0, secs: [], secStart: 0, corners: [] };
      this.ring = [];
    }
    if (!ref) { this.delta = null; return; }
    const R = ref.R;
    const scale = f.trackLength > 0 ? R.L / f.trackLength : 1;
    const dr = Math.max(0, Math.min(R.L, d * scale));
    const delta = t - interp(R.t, dr / R.step);
    const cur = this.cur;

    // corner boundaries crossed since the last frame (corners are contiguous segments a..b)
    if (cur.lastD != null && dr > cur.lastD) {
      const corners = this.refs.corners;
      while (cur.k < corners.length) {
        const c = corners[cur.k], bd = R.d[c.b];
        if (bd > dr) break;
        const tb = cur.lastT + ((bd - cur.lastD) / (dr - cur.lastD)) * (t - cur.lastT);
        cur.cross.set(c.b, tb);
        this.closeCorner(cur, ref, bd, tb, false);
        cur.k++;
      }
      // sector boundaries crossed (bounds: 0, the gates inside the lap, the line)
      const S = this.refs.sectors;
      while (S && cur.sk < S.n - 1) {
        const bd = S.bounds[cur.sk + 1];
        if (bd > dr) break;
        const tb = cur.lastT + ((bd - cur.lastD) / (dr - cur.lastD)) * (t - cur.lastT);
        cur.secs[cur.sk] = Math.round(tb - cur.secStart);
        cur.secStart = tb;
        cur.sk++;
      }
    }
    cur.lastD = dr; cur.lastT = t;
    this.trackCue(cur, ref, dr, b.thr[n - 1], b.brk[n - 1]);

    // trend over the last second (ms of delta per second)
    const now = Date.now();
    this.ring.push({ at: now, delta });
    while (this.ring.length > 2 && now - this.ring[1].at > TREND_WINDOW_MS) this.ring.shift();
    const first = this.ring[0];
    if (Math.abs(delta - first.delta) > 1500) this.ring = [{ at: now, delta }];
    const span = (now - this.ring[0].at) / 1000;
    const rate = span > 0.2 ? (delta - this.ring[0].delta) / span : 0;
    this.delta = { ms: Math.round(delta), rate: Math.round(rate), d: dr };
  }

  // Where this lap brakes (or lifts) and gets back on the throttle in the current corner, against the
  // reference lap's points. Same definitions as analysis.cornerMetrics, found live:
  //   brake    = first sample with brake > 10 % before the apex zone ends
  //   lift     = throttle < 30 % (only compared when the reference lap lifts there without braking)
  //   throttle = first throttle > 20 % once the brakes are released, from 100 m before the reference apex
  // A few consecutive samples are required, so a gear-change blip is not taken for a lift or a pick-up.
  trackCue(cur, ref, dr, thr, brk) {
    const corners = this.refs?.corners;
    if (!corners?.length || cur.k >= corners.length) return;
    const m = ref.metrics?.[cur.k];
    if (!m) return;
    let c = cur.cue;
    if (!c || c.k !== cur.k) c = cur.cue = { k: cur.k, onset: null, pickup: null, lastBrakeD: null, liftRun: 0, liftD: null, thrRun: 0, thrD: null };
    const name = corners[cur.k].hud || corners[cur.k].name, now = Date.now(); // TL2: the corner's name when it fits the HUD
    const refOnset = m.brakePoint ?? m.liftPoint;
    if (refOnset == null) return; // flat-out corner on the reference lap: nothing to compare
    if (brk > 0.1) c.lastBrakeD = dr;
    if (c.onset == null && dr <= m.apexAt + 100) {
      if (brk > 0.1) {
        c.onset = dr;
        this.cueRes.brake = { corner: name, kind: 'brake', refKind: m.brakePoint != null ? 'brake' : 'lift', deltaM: Math.round(dr - refOnset), at: now };
      } else if (m.brakePoint == null && dr >= refOnset - 150) {
        if (thr < 0.3) { if (!c.liftRun) c.liftD = dr; c.liftRun++; } else c.liftRun = 0;
        if (c.liftRun >= LIFT_SAMPLES) {
          c.onset = c.liftD;
          this.cueRes.brake = { corner: name, kind: 'lift', refKind: 'lift', deltaM: Math.round(c.liftD - refOnset), at: now };
        }
      }
    }
    if (c.onset != null && c.pickup == null && m.throttlePickup != null && dr >= m.apexAt - 100) {
      if (thr > 0.2 && brk <= 0.1) { if (!c.thrRun) c.thrD = dr; c.thrRun++; } else c.thrRun = 0;
      if (c.thrRun >= PICKUP_SAMPLES) {
        c.pickup = c.thrD;
        this.cueRes.throttle = { corner: name, deltaM: Math.round(c.thrD - m.throttlePickup), at: now };
      }
    }
  }

  // the lap ended: its last sector runs to the line (the game's lap time, unless that is stale)
  closeSectors(cur, f) {
    const S = this.refs?.sectors;
    if (!S) return;
    if (cur.sk === S.n - 1 && cur.lastT != null) {
      const gap = f.lastLapMs - cur.lastT;
      const end = gap > -50 && gap < 1000 ? f.lastLapMs : cur.lastT;
      cur.secs[S.n - 1] = Math.round(end - cur.secStart);
    }
    if (cur.secs.length) this.lastSectors = cur.secs.slice();
  }

  // litres used per lap: from the start of a lap to the start of the next; laps with a pit stop
  // (or a refuel) are left out of the average
  trackFuel(f, lap) {
    const F = this.fuel;
    if (F.lap !== lap) {
      if (F.lap && F.full && F.start != null && !F.pit) { // whole laps only (not the one Curb & Apex joined mid-way)
        const used = F.start - f.fuel;
        if (used > 0.05 && used < 30) { F.used.push(used); if (F.used.length > FUEL_LAPS) F.used.shift(); }
      }
      F.lap = lap; F.full = !!lap.full; F.start = f.fuel; F.pit = !!f.inPit;
      return;
    }
    if (f.inPit) F.pit = true;
    if (f.fuel > F.start + 0.5) { F.start = f.fuel; F.pit = true; } // refuelled
  }

  // the car's redline from Curb & Apex's car catalogue, else the highest rpm seen this session
  redlineFor(car) {
    const r = this.redline;
    if (r.key !== car) {
      r.key = car; r.rpm = null; r.seen = 0;
      try { r.rpm = cars.match(car)?.variants?.[0]?.stats?.redlineRpm || null; } catch { /* no catalogue */ }
    }
    return r.rpm || (r.seen > 3000 ? r.seen : null);
  }

  // time gained/lost in corner k (segment a..b) vs the reference
  closeCorner(cur, ref, dEnd, tEnd, atLine) {
    const corners = this.refs?.corners;
    if (!corners?.length || cur.k >= corners.length) return; // already closed before the line
    const k = atLine ? corners.length - 1 : cur.k;
    const c = corners[k];
    const ta = cur.cross.get(c.a);
    if (ta == null || tEnd == null) return;
    const R = ref.R;
    const refDt = interp(R.t, dEnd / R.step) - R.t[c.a];
    this.lastCorner = { name: c.hud || c.name, deltaMs: Math.round((tEnd - ta) - refDt), at: Date.now() };
    if (cur.corners && cur.corners.length < 100) cur.corners.push({ name: c.name, deltaMs: this.lastCorner.deltaMs });
  }

  // the next brake (or lift) point ahead of the car on the reference lap, for the audio spotter.
  // Same rules as the HUD cues: live, on a timed lap, out of the pits.
  nextBrake() {
    const f = this.frame, lap = this.rec.lap;
    if (this.rec.state.status !== 'live' || !f || !lap?.full || f.inPit || !this.rec.session) return null;
    const list = this.markList();
    if (list) return this.nextMark(list);
    if (!this.delta) return null;
    const refs = this.loadRefs(), ref = refs?.[this.mode];
    if (!ref || !refs.corners?.length) return null;
    const d = this.delta.d;
    const k = ref.metrics.findIndex((m) => m.apexAt > d);
    if (k < 0) return null;
    const m = ref.metrics[k], bp = m.brakePoint ?? m.liftPoint;
    if (bp == null || bp <= d) return null;
    return { k, lap: lap.lapNumber, corner: refs.corners[k].name, kind: m.brakePoint != null ? 'brake' : 'lift',
      inM: bp - d, speedMs: (f.speed || 0) / 3.6, dropKmh: (m.entrySpeed ?? 0) - (m.minSpeed ?? 0) };
  }

  // The marks to count down to instead of the reference lap's points: the driver's own (setting), or the track guide's
  // while there is no best lap here yet (src/guide.js). null = the reference lap.
  markList() {
    const s = this.rec.session, mine = settings.spotterConfig().points === 'mine';
    if (!s) return null;
    const own = mine ? marks.marksFor(marks.comboOf(s)) : [];
    if (own.length) return own;
    const refs = this.loadRefs();
    if (refs && !refs.best && (mine || !refs[this.mode])) { const g = guide.marksOf(s); if (g.length) return g; }
    return mine ? own : null;
  }

  // error map: the next corner the driver asked to be warned about, once the corner before it is behind the car
  nextWarn() {
    const f = this.frame, s = this.rec.session, lap = this.rec.lap, n = lap?.buf.d.length;
    if (this.rec.state.status !== 'live' || !n || !lap.full || f?.inPit || !s || !(f?.trackLength > 0)) return null;
    const pos = (((lap.buf.d[n - 1] / f.trackLength) % 1) + 1) % 1, dist = (a, b) => (((b - a) % 1) + 1) % 1;
    for (const w of errormap.warnings(s)) {
      const ahead = dist(pos, w.pos);
      if (ahead < dist(w.from, w.pos)) return { corner: w.name, lap: lap.lapNumber + (w.pos < pos ? 1 : 0), inM: ahead * f.trackLength, speedMs: (f.speed || 0) / 3.6 };
    }
    return null;
  }

  // the next of a list of brake marks ahead of the car (no reference lap needed)
  nextMark(list) {
    const f = this.frame, s = this.rec.session, b = this.rec.lap?.buf, n = b?.d?.length;
    if (!n || !(f?.trackLength > 0)) return null;
    const pos = (((b.d[n - 1] / f.trackLength) % 1) + 1) % 1;
    const nm = marks.nextMark(list, pos);
    if (!nm) return null;
    // corner name: the first corner of the track model whose apex comes after the mark
    let corner = '';
    const model = svc.trackModel(s.track, s.layout);
    if (model?.corners?.length) {
      const c = model.corners.find((x) => x.apexD / model.L >= nm.mark.pos) || model.corners[0];
      corner = c.name;
    }
    return { k: `m${nm.mark.id}`, lap: this.rec.lap.lapNumber + (nm.wrapped ? 1 : 0), corner, kind: nm.mark.kind,
      inM: nm.ahead * f.trackLength, speedMs: (f.speed || 0) / 3.6, dropKmh: Infinity };
  }

  // ------------------------------------------------------------ payload for the HUD
  snapshot() {
    const f = this.frame, st = this.rec.state, s = this.rec.session, lap = this.rec.lap;
    const now = Date.now();
    const refs = (s && this.loadRefs()) || null;
    const ref = refs?.[this.mode] ?? null;
    const live = st.status === 'live' && f;
    const hc = settings.hudConfig();
    // PL9: is the data the HUD gets fresh? Stale telemetry is labelled and gets no countdowns (cue, ahead); a delta
    // that cannot be right is not sent, and says so
    const fr = freshness({ status: st.status, packetAt: st.packetAt, now });
    const stale = fr.state === 'stale';
    const okDelta = !this.delta || (Number.isFinite(this.delta.ms) && Math.abs(this.delta.ms) < DELTA_MAX_MS);
    const delta = okDelta ? this.delta : null;
    const out = {
      v: 1, now,
      q: { tel: fr.state, telAgeMs: fr.ageMs, delta: okDelta ? 'ok' : 'invalid' },
      game: st.status, connected: st.connected,
      combo: s ? { track: s.track, layout: s.layout, car: s.car } : null,
      lap: live && lap ? {
        timeMs: f.lapTimeMs, timed: !!lap.full && !f.inPit, valid: !lap.invalid, inPit: f.inPit, tyresOut: f.tyresOut ?? 0,
        lapNumber: lap.lapNumber, d: delta?.d ?? null, speed: Math.round(f.speed || 0), gear: f.gear ?? null, length: ref?.R.L ?? f.trackLength,
      } : null,
      ref: {
        mode: this.mode, label: ((this.mode === 'board' || this.mode === 'best') && ref?.label) || LABELS[this.mode], timeMs: ref?.timeMs ?? null,
        available: Object.fromEntries(MODES.map((m) => [m, !!refs?.[m]])),
      },
      delta: delta && ref ? { ms: delta.ms, rate: delta.rate, predictedMs: ref.timeMs + delta.ms } : null,
      times: {
        bestMs: refs?.best?.timeMs ?? null, bestAt: refs?.best?.at ?? null,
        idealMs: refs?.ideal?.timeMs ?? null, sessionBestMs: refs?.session?.timeMs ?? null,
        lastMs: f && f.lastLapMs > 0 ? f.lastLapMs : null,
      },
      corner: { last: null, next: null },
      saved: this.saved && now - this.saved.at < SAVED_SHOW_MS ? { ...this.saved, ageMs: now - this.saved.at } : null,
      trackData: s ? !!svc.trackModel(s.track, s.layout) : null,
    };
    if (this.lastCorner && now - this.lastCorner.at < CORNER_SHOW_MS) out.corner.last = { name: this.lastCorner.name, deltaMs: this.lastCorner.deltaMs };
    // next corner: first apex ahead of the car on the reference lap
    if (ref && delta && refs.corners.length) {
      const d = delta.d;
      const k = ref.metrics.findIndex((m) => m.apexAt > d);
      if (k >= 0) {
        const m = ref.metrics[k];
        const bp = m.brakePoint ?? m.liftPoint;
        out.corner.next = { name: refs.corners[k].hud || refs.corners[k].name, toApexM: Math.round(m.apexAt - d),
          brakeInM: bp != null && bp > d ? Math.round(bp - d) : null, brakeKind: m.brakePoint != null ? 'brake' : 'lift',
          minSpeed: m.minSpeed, minGear: m.minGear };
      }
    }
    // brake / throttle cues: the countdown is extrapolated in the HUD from `now`, the distance and the speed
    if (ref && delta && live && !stale && lap?.full && !f.inPit) {
      const n = out.corner.next;
      const fresh = (r) => (r && now - r.at < hc.cueHoldMs ? { corner: r.corner, kind: r.kind, refKind: r.refKind, deltaM: r.deltaM, ageMs: now - r.at } : null);
      out.cue = {
        next: n && n.brakeInM != null ? { corner: n.name, kind: n.brakeKind, inM: n.brakeInM } : null,
        speedMs: Math.round((f.speed / 3.6) * 10) / 10,
        brake: fresh(this.cueRes.brake), throttle: fresh(this.cueRes.throttle),
      };
      // the reference lap's pedals over the next 200 m: the HUD moves along it with the car's speed
      const R = ref.R, ahead = { step: AHEAD_STEP_M, speedMs: out.cue.speedMs, thr: [], brk: [] };
      for (let i = 0; i < AHEAD_N; i++) {
        const x = delta.d + i * AHEAD_STEP_M;
        if (x > R.L) break;
        ahead.thr.push(Math.round(interp(R.thr, x / R.step) * 100) / 100);
        ahead.brk.push(Math.round(interp(R.brk, x / R.step) * 100) / 100);
      }
      out.ahead = ahead;
    }
    // own or guide marks: the HUD's "brake in N m" counts to the same points as the spotter
    const list = live && !stale && lap?.full && !f.inPit ? this.markList() : null;
    if (list) {
      const nb = this.nextMark(list);
      const inM = nb ? Math.round(nb.inM) : null;
      if (out.corner.next) Object.assign(out.corner.next, { brakeInM: nb && inM < out.corner.next.toApexM ? inM : null, brakeKind: nb?.kind ?? 'brake' });
      const next = nb ? { corner: nb.corner, kind: nb.kind, inM } : null;
      if (out.cue) out.cue.next = next;
      else out.cue = { next, speedMs: Math.round((f.speed / 3.6) * 10) / 10, brake: null, throttle: null };
    }
    // pedals, driver aids and revs (in game the HUD reads these from the game itself, every frame)
    if (live) {
      const red = this.redlineFor(s?.car);
      out.car = { gas: Math.round(f.gas * 100) / 100, brake: Math.round(f.brake * 100) / 100, tc: !!f.tc, abs: !!f.abs,
        rpm: f.rpm, rpmPct: red ? Math.round((f.rpm / red) * 1000) / 1000 : null, shift: !!red && f.rpm >= red * SHIFT_AT };
    }
    // fuel: litres left, average use per lap, laps that is good for
    if (live && f.fuel > 0) {
      const u = this.fuel.used, avg = u.length ? u.reduce((a, b) => a + b, 0) / u.length : null;
      out.fuel = { l: Math.round(f.fuel * 10) / 10, perLap: avg ? Math.round(avg * 100) / 100 : null, lapsLeft: avg ? Math.round((f.fuel / avg) * 10) / 10 : null };
    }
    // sectors: this lap's so far, the previous lap's, and the best of each (all-time / this session)
    const S = refs?.sectors;
    if (S) {
      const cur = this.cur;
      out.sectors = { n: S.n, k: cur && live ? cur.sk : null, cur: cur ? cur.secs.slice() : [], prev: this.lastSectors || [],
        best: S.best, sess: S.sess };
    }
    // leaderboard target: the driver to beat, the predicted gap to their time, and the split after each sector
    const tg = s && this.targetSource ? this.targetSource(s) : null;
    if (tg) {
      const t = { rank: tg.rank, of: tg.of, name: tg.name, lapMs: tg.lapMs, gapMs: null, splitMs: null, splitK: null };
      if (out.delta && live && lap?.full) t.gapMs = Math.round(out.delta.predictedMs - tg.lapMs);
      const cur = this.cur, k = cur && live ? cur.secs.length : 0;
      if (k > 0 && Array.isArray(tg.sectors) && S && tg.sectors.length === S.n && k <= S.n) {
        const sum = (a) => a.slice(0, k).reduce((x, y) => x + y, 0);
        t.splitMs = Math.round(sum(cur.secs) - sum(tg.sectors));
        t.splitK = k;
      }
      out.target = t;
    }
    // the board window: only on track (s), from the board the target uses
    const bw = s && this.boardSource ? this.boardSource(s) : null;
    if (bw) out.board = bw;
    // PL9 parts that are off by default: sent only when switched on
    if (hc.parts.summary && this.summary && now - this.summary.at < SUMMARY_SHOW_MS) out.summary = { ...this.summary, ageMs: now - this.summary.at };
    if (hc.parts.consistency && s) out.consistency = lapConsistency(this.sessLaps);
    return out;
  }
}

/** References without the parts that belong to one session (the session best lap, this session's sector bests). */
function withoutSession(refs) {
  return { ...refs, session: null, sectors: refs.sectors ? { ...refs.sectors, sess: refs.sectors.sess.map(() => null) } : null };
}

// Sector boundaries on the reference grid, from AC EVO's track data (timing gates), else thirds of the
// lap; and the fastest time through each, over all valid laps (all-time) and this session's. A generator: it yields
// before each lap it has to read (svc.runInSlices); each lap's times at the boundaries are kept (svc.lapPoints).
function* sectorSteps(s, R) {
  let starts = null;
  try {
    const model = svc.trackModel(s.track, s.layout);
    if (model?.sectors?.length && model.L > 0) starts = model.sectors.map((x) => (x * R.L) / model.L).filter((x) => x > 1 && x < R.L - 1);
  } catch { /* no track data */ }
  if (!starts?.length) starts = [R.L / 3, (2 * R.L) / 3];
  const bounds = [0, ...starts, R.L];
  const n = bounds.length - 1;
  const best = new Array(n).fill(null), sess = new Array(n).fill(null);
  const sig = `sectors|${bounds.join(',')}`;
  for (const l of db.lapsForCombo(s.track, s.layout, s.car, true)) {
    if (!l.valid) continue;
    if (!svc.hasLapPoints(l.id, sig)) yield;
    const p = svc.lapPoints(l.id, sig, (LR) => ({ n: LR.n, t: bounds.map((b) => interp(LR.t, b / LR.step)) }));
    if (!p || p.n !== R.n) continue;
    const t = bounds.map((b, i) => (i === n ? l.lap_time_ms : p.t[i]));
    for (let k = 0; k < n; k++) {
      const v = Math.round(t[k + 1] - t[k]);
      if (!(v > 0)) continue;
      if (best[k] == null || v < best[k]) best[k] = v;
      if (s.id && l.session_id === s.id && (sess[k] == null || v < sess[k])) sess[k] = v;
    }
  }
  return { n, bounds, best, sess };
}

function interp(arr, x) {
  const i = Math.max(0, Math.min(arr.length - 1, x));
  const a = Math.floor(i), b = Math.min(arr.length - 1, a + 1);
  return arr[a] + (arr[b] - arr[a]) * (i - a);
}
