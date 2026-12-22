// TL1 data foundation: calculated G (src/gcalc.js), the update-rate probe (src/rateprobe.js), the lap timing check
// (src/recorder.js Recorder.timing) and their summary (src/dataquality.js). Pure: the mock car's frames, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isolate, seedRandom } from './helpers.js';

isolate('tl1');
seedRandom(7);
const { MockSource } = await import('../src/mock.js');
const { calcG, checkLap, summarise } = await import('../src/gcalc.js');
const { createRateProbe, verdict, ENOUGH_S } = await import('../src/rateprobe.js');
const { Recorder } = await import('../src/recorder.js');
const dq = await import('../src/dataquality.js');

/** One full mock lap as recorded channels (the second lap: the first is an out lap). */
function mockLap() {
  const src = new MockSource();
  const ch = { t: [], d: [], spd: [], x: [], z: [], glat: [], glon: [], kerb: [] };
  let lap = src.lapCount;
  while (src.lapCount < 1) src.step();
  lap = src.lapCount;
  while (src.lapCount === lap) {
    const f = src.frame();
    ch.t.push(f.lapTimeMs); ch.d.push(f.npos * f.trackLength); ch.spd.push(f.speed); ch.x.push(f.x); ch.z.push(f.z);
    ch.glat.push(f.glat); ch.glon.push(f.glon); ch.kerb.push(0);
    src.step();
  }
  return ch;
}
const lap = mockLap();

test('calculated G follows the mock car: lateral from speed and line, longitudinal from speed', () => {
  const c = calcG(lap);
  const pairs = (k) => lap.t.map((_, i) => [lap[k][i], c[k][i]]).filter(([a, b], i) => Number.isFinite(b) && lap.spd[i] > 40);
  const rmse = (p) => Math.sqrt(p.reduce((s, [a, b]) => s + (a - b) ** 2, 0) / p.length);
  assert.ok(pairs('glat').length > 1000);
  assert.ok(rmse(pairs('glat')) < 0.25, `lateral rmse ${rmse(pairs('glat'))}`);
  assert.ok(rmse(pairs('glon')) < 0.25, `longitudinal rmse ${rmse(pairs('glon'))}`);
});

test('checkLap: agreeing G, G counted the other way round, and flat G', () => {
  const ok = checkLap(lap);
  assert.equal(ok.agrees, true, JSON.stringify(ok));
  assert.equal(ok.lat.sign, 1);
  const flipped = checkLap({ ...lap, glat: lap.glat.map((v) => -v) });
  assert.equal(flipped.lat.sign, -1);
  assert.equal(flipped.agrees, true);
  const flat = checkLap({ ...lap, glon: lap.glon.map(() => 0) });
  assert.equal(flat.agrees, false);
  assert.equal(checkLap({ t: [] }), null);
  assert.equal(summarise([ok, ok, ok, ok, flat]).verdict, 'agrees');
  assert.equal(summarise([flat, flat]).verdict, 'differs');
  assert.equal(summarise([]).verdict, 'none');
});

test('rate probe: the game counter climbs faster than Curb & Apex reads', () => {
  let now = 0;
  const p = createRateProbe({ now: () => now });
  let packet = 0;
  for (let i = 0; i < 60 * (ENOUGH_S + 2); i++) { now += 1000 / 60; packet += 6; p.onFrame({ status: 2, packetId: packet, gPacketId: Math.floor(packet / 6) }); }
  const s = p.summary();
  assert.ok(Math.abs(s.physicsHz - 360) < 5, JSON.stringify(s));
  assert.ok(Math.abs(s.graphicsHz - 60) < 2);
  assert.ok(Math.abs(s.readHz - 60) < 2);
  assert.ok(Math.abs(s.seenShare - 1 / 6) < 0.02);
  assert.equal(verdict(s).state, 'faster');
  // a pause or a new session restarts the window; a menu frame is ignored
  p.onFrame({ status: 0 });
  assert.equal(verdict({ physicsHz: 60, readHz: 60, seenShare: 1, seconds: 3 }).state, 'unknown');
  assert.equal(verdict({ physicsHz: 60, readHz: 60, seenShare: 1, seconds: 40 }).state, 'ok');
});

test('lap timing: official time against the running timer, trace end, speed against distance', () => {
  const b = { t: [0, 1000, 2000], spd: [36, 36, 36], d: [0, 10, 20] };
  const t = Recorder.timing(b, 2010, true, 2000);
  assert.deepEqual(t, { src: 'game', gapMs: 10, endMs: 10, distPct: 0 });
  assert.equal(Recorder.timing(b, 2010, false, 2010).src, 'estimate');
  assert.equal(Recorder.timing(b, 2010, false, 2010).gapMs, null);
});

test('data quality summary: timing jump after a game update, G verdict, remembered rates', () => {
  const cond = (game, gapMs) => ({ game, timing: { src: 'game', gapMs, endMs: 5, distPct: 0.3 }, gcheck: { agrees: true, lat: { sign: 1 } } });
  const conds = [...Array(5).fill(cond('0.7', 120)), ...Array(5).fill(cond('0.6', 8))];
  const s = dq.build({ conds, savedRates: { physicsHz: 333, readHz: 60, seenShare: 0.18, seconds: 60 } });
  assert.equal(s.timing.state, 'warn');
  assert.equal(s.timing.jump.game, '0.7');
  assert.equal(s.g.verdict, 'agrees');
  assert.equal(s.rates.state, 'faster');
  assert.equal(s.rates.live, false);
  const calm = dq.build({ conds: Array(6).fill(cond('0.6', 8)) });
  assert.equal(calm.timing.state, 'ok');
  assert.equal(calm.rates.state, 'unknown');
  assert.equal(dq.build({}).timing.state, 'unknown');
});

test('G group checked by calculation: 10+ agreeing laps of this game version, never another version', async () => {
  const { autoCheck } = await import('../src/gcalc.js');
  const ok = { agrees: true, lat: { sign: 1 } }, bad = { agrees: false, lat: { sign: 1 } };
  const conds = (n, game, g = ok) => Array.from({ length: n }, () => ({ game, gcheck: g }));
  assert.equal(autoCheck(conds(9, '1.0'), '1.0'), null, 'too few laps');
  assert.match(autoCheck(conds(12, '1.0'), '1.0').reason, /12 of 12 laps/);
  assert.equal(autoCheck(conds(12, '0.9'), '1.0'), null, 'another game version does not count');
  assert.equal(autoCheck([...conds(6, '1.0'), ...conds(6, '1.0', bad)], '1.0'), null, 'half of them disagree');
  assert.equal(autoCheck(conds(12, '1.0'), null), null, 'game version not known');
  const channels = await import('../src/channels.js');
  assert.equal(channels.status('gforce'), 'unverified');
  channels.setAutoCheck('gforce', () => ({ ok: true, reason: 'test' }));
  assert.equal(channels.status('gforce'), 'verified');
});
