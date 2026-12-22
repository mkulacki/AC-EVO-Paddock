// A session restarted just before the line is not a finished lap: not recorded, and refused by the leaderboard server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { isolate } from './helpers.js';

isolate('unfinished');
const db = await import('../src/db.js');
const { Recorder, dropUnfinished } = await import('../src/recorder.js');
const { STATUS } = await import('../src/shm.js');
const { resample } = await import('../src/analysis.js');
const telc = await import('../src/telcodec.js');
const { checkTel } = await import('../leaderboard/worker.js');

const L = 3000; // 40 m/s: 75 s a lap, one frame every 100 ms
const frame = (i, o) => ({ status: STATUS.LIVE, track: 'T', layout: 'GP', car: 'C', sessionType: 0, driver: 'Me', trackLength: L, speed: 144, gas: 1, brake: 0, steer: 0, gear: 3, rpm: 5000,
  x: i, z: 2 * i, glat: 0, glon: 0, valid: true, inPit: false, lapCount: 0, lastLapMs: 0, packetId: i, lapTimeMs: i * 100, npos: (i * 4) / L, ...o });
/** Drives up to `end` metres, then the timer resets there; official: the game's time for the lap, when it gives one. */
function lap(end, official = 0) {
  db.raw.exec('DELETE FROM laps');
  const rec = new Recorder(() => 'Me'), n = end / 4;
  for (let i = 0; i < n; i++) rec.onFrame(frame(i));
  for (let i = 0; i < 70; i++) rec.onFrame(frame(n + i, { lapTimeMs: i * 100, npos: (i * 4) / L, lastLapMs: i > 2 ? official : 0, lapCount: official ? 1 : 0 }));
  return db.listLaps();
}

test('a restart in the last 10 % of a lap saves no lap; a finished lap is saved with or without the game time', () => {
  assert.equal(lap(2800).length, 0);
  assert.equal(lap(3000).length, 1);
  assert.equal(lap(3000, 75020)[0].lap_time_ms, 75020);
  assert.equal(lap(2900, 73800).length, 1, 'finished, with a gap in the recording: the time covers the missing stretch');
});

test('laps of this kind saved by older versions become invalid once; good laps stay', () => {
  const [good] = lap(3000), data = db.getLap(good.id).data, cut = {};
  for (const [k, v] of Object.entries(data)) cut[k] = Array.isArray(v) ? v.slice(0, 700) : v;
  const id = db.insertLap({ sessionId: good.session_id, track: 'T', layout: 'GP', car: 'C', lapNumber: 2, lapTimeMs: cut.t.at(-1), valid: true, driver: 'Me', recordedAt: 2, trackLength: L, data: cut });
  for (const x of [good.id, id]) db.setLapCond(x, { timing: { src: 'estimate' } });
  assert.equal(dropUnfinished(), 1);
  assert.deepEqual(db.listLaps().map((l) => [l.id, l.valid]).sort(), [[good.id, 1], [id, 0]].sort());
  assert.equal(dropUnfinished(), 0);
  // the same two laps as an older app sends them
  const send = (l) => telc.toBase64(zlib.gzipSync(telc.encodeTel(resample(l.data, L, l.lap_time_ms, telc.TEL_STEP), l.lap_time_ms)));
  return Promise.all([good.id, id].map((x) => { const l = db.getLap(x); return checkTel(send(l), l.lap_time_ms); }))
    .then((r) => assert.deepEqual(r, [null, telc.STOPS_SHORT]));
});
