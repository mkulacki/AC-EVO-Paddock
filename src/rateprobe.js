// Update-rate probe (TL1): how often AC EVO updates its shared memory while driving, worked out from its packet
// counters. Curb & Apex reads 60 times a second, but the physics block's packetId counts the game's own physics steps, so the
// rate is the counter's climb per second, whatever Curb & Apex's read rate. It also says what share of the game's steps
// Curb & Apex saw (a new packetId at a read): below 1 means the game updates faster than Curb & Apex reads (decision TD1).
// Bounded: 1-second windows, the last 60 kept. Nothing is logged per sample.
import { STATUS } from './shm.js';

const WINDOW_MS = 1000;
const KEEP = 60;
export const ENOUGH_S = 30; // seconds of driving before a measurement counts (and is remembered in settings)

const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

export function createRateProbe({ now = () => Date.now() } = {}) {
  let w = null, lastP = null;
  const ring = [];
  return {
    onFrame(f) {
      const t = now();
      if (!f || f.status !== STATUS.LIVE) { w = null; lastP = null; return; }
      const p = f.packetId, g = Number.isFinite(f.gPacketId) ? f.gPacketId : null;
      if (!w) { w = { t0: t, p0: p, g0: g, reads: 0, changes: 0 }; lastP = p; return; }
      w.reads++;
      if (p !== lastP) { w.changes++; lastP = p; }
      if (p < w.p0 || (g != null && w.g0 != null && g < w.g0)) { w = null; return; } // counter restarted: a new session
      const dt = t - w.t0;
      if (dt < WINDOW_MS) return;
      const steps = p - w.p0;
      if (steps > 0) {
        ring.push({ physicsHz: (steps * 1000) / dt, graphicsHz: g != null && w.g0 != null ? ((g - w.g0) * 1000) / dt : null,
          readHz: (w.reads * 1000) / dt, seen: Math.min(1, w.changes / steps) });
        if (ring.length > KEEP) ring.shift();
      }
      w = { t0: t, p0: p, g0: g, reads: 0, changes: 0 };
    },
    /** {physicsHz, graphicsHz, readHz, seenShare, seconds} as medians of the kept windows; nulls before the first window. */
    summary() {
      const pick = (k) => median(ring.map((x) => x[k]).filter((v) => v != null));
      const s = pick('seen');
      return { physicsHz: r1(pick('physicsHz')), graphicsHz: r1(pick('graphicsHz')), readHz: r1(pick('readHz')),
        seenShare: s == null ? null : Math.round(s * 1000) / 1000, seconds: ring.length };
    },
    reset() { ring.length = 0; w = null; lastP = null; },
  };
}

/** What the measured rates mean for the TD1 decision (record faster than 60 Hz?). */
export function verdict(r) {
  if (!r || !(r.physicsHz > 0) || (r.seconds ?? 0) < ENOUGH_S) return { state: 'unknown', text: `Not measured yet: drive for ${ENOUGH_S} seconds.` };
  if (r.physicsHz >= 100 && (r.seenShare ?? 1) < 0.8) return { state: 'faster', text: `The game updates ${Math.round(r.physicsHz)} times a second; Curb & Apex reads ${Math.round(r.readHz ?? 60)} times and sees ${Math.round((r.seenShare ?? 0) * 100)} % of the updates. Faster recording could sharpen braking and steering detail (decision TD1).` };
  return { state: 'ok', text: `The game updates ${Math.round(r.physicsHz)} times a second; Curb & Apex's ${Math.round(r.readHz ?? 60)} reads a second keep up.` };
}
