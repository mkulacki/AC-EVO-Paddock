// Turns a stream of frames into sessions and laps.
import { EventEmitter } from 'node:events';
import * as db from './db.js';
import { STATUS } from './shm.js';
import { perf } from './perf.js';
import { checkLap } from './gcalc.js';
import { lapError } from './errormap.js';
import { stopsShort } from './telcodec.js';

const CH = ['t', 'd', 'spd', 'thr', 'brk', 'str', 'gear', 'rpm', 'x', 'z', 'glat', 'glon',
  // track-limit data from EVO: tyres beyond limits, lap still valid, kerb vibration, tyre contact points (FL, FR, RL, RR)
  'out', 'ok', 'kerb', 'w0x', 'w0z', 'w1x', 'w1z', 'w2x', 'w2z', 'w3x', 'w3z'];

// Car & setup report (src/carreport.js): tyres, brakes, suspension and slip, 10 times a second in data.car.
// k = index of the matching sample in the main channels (distance, speed, pedals). Over each 100 ms: suspension travel
// and its peak, lowest ride height, any lock-up, average slip angle and slip ratio.
const CAR_MS = 100;
const WCH = ['i', 'm', 'o', 'c', 'p', 'b', 'nP', 'nC', 'nB', 's', 'a', 'r', 'l'];
const newCar = () => ({ k: [], rh0: [], rh1: [], w: [0, 1, 2, 3].map(() => Object.fromEntries(WCH.map((c) => [c, []]))) });
const r = (v, p) => (Number.isFinite(v) ? Math.round(v * p) / p : 0);

/** Whether lap data (raw channels) ends before the line with no time left to reach it (telcodec.js stopsShort). */
const neverFinished = (b, L, lapMs) => { const n = b.d.length - 1; return n >= 0 && stopsShort({ d: b.d[n], t: b.t[n], kmh: b.spd[n] }, L, lapMs); };

/** Laps saved by 0.13 or older that were never finished become invalid. The game gave them no time ('estimate'). */
export function dropUnfinished() {
  let n = 0;
  for (const { id } of db.estimatedLaps()) {
    const l = db.getLap(id);
    if (l && neverFinished(l.data, l.track_length, l.lap_time_ms)) { db.setLapValid(id, false); n++; }
  }
  if (n) console.log(`[recorder] ${n} lap(s) that never reached the finish line marked invalid`);
  return n;
}

export class Recorder extends EventEmitter {
  // getSetup(): the setup the car is on right now (src/setupmatch.js), stored with each lap; null = not known
  constructor(getDriverName, getSetup = () => null) {
    super();
    this.getDriverName = getDriverName;
    this.getSetup = getSetup;
    this.session = null;   // {key, id|null, track, layout, car, ...}
    this.lap = null;       // current lap buffer
    this.prev = null;
    this.pending = null;   // finished lap waiting for the official lap time
    this.state = { connected: false, status: 'offline', lastFrameAt: 0, savedLaps: 0, lastLap: null, paused: false };
  }

  /**
   * Sidebar "Pause recording": while paused, finished laps are thrown away (a friend driving, a warm-up). The live HUD
   * and the spotter keep working. Not saved: every start of Curb & Apex records again, so a forgotten pause never lasts.
   */
  setPaused(on) {
    this.state.paused = !!on;
    console.log(`[recorder] recording ${on ? 'PAUSED: laps are not saved' : 'on'}`);
  }

  newLap(f, full) {
    const lap = { full, invalid: !f.valid, pit: f.inPit, startedAt: Date.now(), lapNumber: f.lapCount + 1, buf: {},
      prevP: null, wrap: 0, u0: null, d0: 0 };
    for (const c of CH) lap.buf[c] = [];
    lap.buf.car = newCar();
    lap.acc = null; // car data collected since the last 10 Hz sample
    return lap;
  }

  // Distance from the timing line. AC EVO's npos spline does not start at the timing line
  // (e.g. Red Bull Ring: ~125 m off), so npos is unwrapped and measured relative to the lap's first sample.
  distance(f, lap) {
    const L = f.trackLength || 0;
    const p = f.npos;
    if (lap.prevP != null) {
      if (p - lap.prevP < -0.5) lap.wrap += 1;
      else if (p - lap.prevP > 0.5) lap.wrap -= 1;
    }
    lap.prevP = p;
    const u = p + lap.wrap;
    if (lap.u0 == null) {
      lap.u0 = u;
      // distance already covered since the line when the first sample arrived
      lap.d0 = lap.full ? (Math.max(0, f.speed) / 3.6) * (Math.max(0, f.lapTimeMs) / 1000) : u * L;
    }
    return (u - lap.u0) * L + lap.d0;
  }

  push(f, lap) {
    const b = lap.buf;
    if (!b.t.length) lap.setup = this.getSetup(); // the setup when the lap started (a pit stop can change it later)
    b.t.push(f.lapTimeMs); b.d.push(Math.round(this.distance(f, lap) * 100) / 100);
    b.spd.push(+f.speed.toFixed(2)); b.thr.push(+f.gas.toFixed(3)); b.brk.push(+f.brake.toFixed(3));
    b.str.push(+f.steer.toFixed(4)); b.gear.push(f.gear); b.rpm.push(f.rpm);
    b.x.push(+f.x.toFixed(2)); b.z.push(+f.z.toFixed(2));
    b.glat.push(+f.glat.toFixed(3)); b.glon.push(+f.glon.toFixed(3));
    b.out.push(f.tyresOut ?? 0); b.ok.push(f.valid ? 1 : 0); b.kerb.push(+(f.kerb ?? 0).toFixed(3));
    for (let w = 0; w < 4; w++) {
      const [wx, wz] = f.wheels?.[w] ?? [f.x, f.z];
      b[`w${w}x`].push(+wx.toFixed(2)); b[`w${w}z`].push(+wz.toFixed(2));
    }
    if (f.carData) this.pushCar(f, lap, b.t.length - 1);
    if (!f.valid) lap.invalid = true;
    if (f.inPit) lap.pit = true;
  }

  pushCar(f, lap, k) {
    const c = f.carData, a = lap.acc || (lap.acc = { t0: f.lapTimeMs, n: 0, s: [-1e9, -1e9, -1e9, -1e9], l: [0, 0, 0, 0], a: [0, 0, 0, 0], r: [0, 0, 0, 0], rh: [1e9, 1e9] });
    a.n++;
    for (let w = 0; w < 4; w++) {
      a.s[w] = Math.max(a.s[w], c.susp[w]); if (c.tyres[w].lock) a.l[w] = 1;
      a.a[w] += c.slipAngle[w]; a.r[w] += c.slipRatio[w];
    }
    const rh = f.probe?.rideHeight;
    if (rh) { a.rh[0] = Math.min(a.rh[0], rh[0]); a.rh[1] = Math.min(a.rh[1], rh[1]); }
    if (f.lapTimeMs - a.t0 < CAR_MS && lap.buf.car.k.length) return;
    const out = lap.buf.car;
    out.k.push(k); out.rh0.push(r(a.rh[0], 10)); out.rh1.push(r(a.rh[1], 10));
    for (let w = 0; w < 4; w++) {
      const t = c.tyres[w], o = out.w[w];
      o.i.push(r(t.i, 10)); o.m.push(r(t.m, 10)); o.o.push(r(t.o, 10)); o.c.push(r(t.core, 10)); o.p.push(r(t.p, 100)); o.b.push(r(t.brake, 1));
      o.nP.push(r(t.nP, 1000)); o.nC.push(r(t.nC, 1000)); o.nB.push(r(t.nB, 1000));
      o.s.push(r(a.s[w], 10)); o.a.push(r(a.a[w] / a.n, 10000)); o.r.push(r(a.r[w] / a.n, 1000)); o.l.push(a.l[w]);
    }
    lap.acc = null;
  }

  /**
   * TL1 timing check of a saved lap: src 'game' (the game's official lap time arrived) or 'estimate' (it did not: the
   * game's running timer at the line is used); gapMs = official time minus that running timer (should be within a
   * frame); endMs = lap time minus the last recorded sample (time at the end not covered by the trace); distPct = speed
   * integrated over the trace against the distance it covers, in % (speed and distance channels agree when near 0).
   */
  static timing(b, lapTimeMs, official, candidate) {
    const n = b.t.length;
    let dist = 0;
    for (let i = 1; i < n; i++) dist += ((b.spd[i] + b.spd[i - 1]) / 2 / 3.6) * ((b.t[i] - b.t[i - 1]) / 1000);
    const span = n ? b.d[n - 1] - b.d[0] : 0;
    return { src: official ? 'game' : 'estimate', gapMs: official && Number.isFinite(candidate) ? lapTimeMs - candidate : null,
      endMs: n ? lapTimeMs - b.t[n - 1] : null, distPct: span > 0 ? Math.round(((dist - span) / span) * 10000) / 100 : null };
  }

  finalize(lap, lapTimeMs, f, official = false, candidate = null) {
    const b = lap.buf;
    const L = f.trackLength || Math.max(...b.d);
    const coverage = b.d.length ? (b.d[b.d.length - 1] - b.d[0]) / L : 0;
    // lap.done tells code that holds the lap object (brake mark recording) how it ended: finalizing waits
    // up to a second into the next lap, so the events alone don't say which lap they are about
    if (!lap.full || lap.pit || b.t.length < 50 || coverage < 0.9 || !(lapTimeMs > 0)) {
      lap.done = 'discarded';
      this.emit('discarded', { reason: !lap.full ? 'out lap' : lap.pit ? 'pit' : 'incomplete' });
      return;
    }
    if (db.blocked) { lap.done = 'discarded'; return; } // recording off: a newer Curb & Apex's database (D-PL5-19)
    if (this.state.paused) { lap.done = 'discarded'; this.emit('discarded', { reason: 'paused' }); return; } // sidebar switch
    if (neverFinished(b, L, lapTimeMs)) { // a restart near the end of the lap: the timer reset, but the line was not crossed
      lap.done = 'discarded';
      this.cutShort(lap, f);
      this.emit('discarded', { reason: 'restart' });
      return;
    }
    lap.done = 'saved';
    if (!this.session.id) this.session.id = db.createSession(this.session);
    const meta = {
      sessionId: this.session.id, track: this.session.track, layout: this.session.layout, car: this.session.car,
      lapNumber: lap.lapNumber, lapTimeMs, valid: !lap.invalid, driver: this.session.driver,
      recordedAt: Date.now(), trackLength: L, data: b, setup: lap.setup ?? this.getSetup(),
    };
    let timing = null, gcheck = null;
    try { timing = Recorder.timing(b, lapTimeMs, official, candidate); } catch { /* a check only */ }
    try { gcheck = checkLap(b); } catch { /* a check only */ }
    const id = perf.time('lapSave', () => db.insertLap(meta));
    this.state.savedLaps++;
    this.state.lastLap = { id, lapTimeMs, valid: meta.valid };
    perf.time('lapEvents', () => this.emit('lap', { id, ...meta, data: undefined, timing, gcheck }));
  }

  /**
   * A lap that will not be finished: only the place and speed of its first error is kept, for the error map. When the
   * driver leaves the session, coming to a stop is no error: they may just have parked.
   */
  cutShort(lap, f, leaving = false) {
    if (!lap.full || lap.pit || this.state.paused || db.blocked) return;
    try { const e = lapError(lap.buf); if (e && !(leaving && e.kind === 'stop')) db.addIncident(this.session, e, f.trackLength); } catch (err) { console.log(`[recorder] error of a cut lap not kept: ${err.message}`); }
  }

  onFrame(f) {
    const now = Date.now();
    this.state.lastFrameAt = now;
    this.state.connected = true;
    if (!f || f.status === STATUS.OFF || !f.track) {
      this.state.status = 'menu';
      this.endSession();
      return;
    }
    this.state.status = ['off', 'replay', 'live', 'pause'][f.status] || 'unknown';
    if (f.status !== STATUS.LIVE) return; // ignore replay / pause (lap buffer is kept)

    const key = `${f.track}|${f.layout}|${f.car}|${f.sessionType}`;
    if (!this.session || this.session.key !== key) {
      this.endSession();
      this.session = { key, id: null, track: f.track, layout: f.layout, car: f.car, sessionType: f.sessionType,
        driver: this.getDriverName() || f.driver || 'Me', startedAt: now };
      this.emit('session', this.session);
    }

    // official lap time arrives a few frames after the line crossing
    if (this.pending) {
      const p = this.pending;
      p.frames++;
      if (f.lastLapMs > 0 && f.lastLapMs !== p.prevLast && Math.abs(f.lastLapMs - p.candidate) < 1500) {
        this.finalize(p.lap, f.lastLapMs, f, true, p.candidate); this.pending = null;
      } else if (p.frames > 60) { this.finalize(p.lap, p.candidate, f); this.pending = null; }
    }

    const prev = this.prev;
    this.prev = f;
    // a lap only counts if we saw it start (timer just reset, not in the pits); npos is not used here
    // because its zero point is not at the timing line
    if (!this.lap) { this.lap = this.newLap(f, f.lapTimeMs < 1000 && !f.inPit); }
    else if (prev && f.lapTimeMs < prev.lapTimeMs - 1000) {
      // lap timer reset: line crossed (lap count up / npos wrapped) or session restart
      const crossed = f.lapCount > prev.lapCount || (prev.npos > 0.9 && f.npos < 0.1);
      if (crossed) {
        if (this.pending) this.finalize(this.pending.lap, this.pending.candidate, f);
        this.pending = { lap: this.lap, candidate: prev.lapTimeMs, prevLast: prev.lastLapMs, frames: 0 };
        this.lap = this.newLap(f, true);
      } else {
        this.lap.done = 'discarded';
        this.cutShort(this.lap, prev);
        this.emit('discarded', { reason: 'restart' });
        this.lap = this.newLap(f, f.lapTimeMs < 3000);
      }
    } else if (prev && f.packetId === prev.packetId) {
      return; // no new physics step
    }
    if (f.speed > 1 || this.lap.buf.t.length) this.push(f, this.lap);
  }

  endSession() {
    if (this.pending && this.prev) this.finalize(this.pending.lap, this.pending.candidate, this.prev);
    if (this.lap && this.prev) this.cutShort(this.lap, this.prev, true);
    this.pending = null; this.lap = null; this.prev = null;
    if (this.session) this.emit('sessionEnd', this.session);
    this.session = null;
  }

  // live info for the dashboard
  live() {
    const f = this.prev;
    if (!f || !this.lap) return null;
    const b = this.lap.buf, n = b.d.length;
    return {
      track: f.track, layout: f.layout, car: f.car, lapTimeMs: f.lapTimeMs, lastLapMs: f.lastLapMs, bestLapMs: f.bestLapMs,
      d: n ? b.d[n - 1] : 0, speed: f.speed, gear: f.gear, rpm: f.rpm, gas: f.gas, brake: f.brake, x: f.x, z: f.z,
      valid: !this.lap.invalid, fullLap: this.lap.full, trackLength: f.trackLength,
    };
  }
}
