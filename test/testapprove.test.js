// Test & approve (2026-12-14): what Paddock approves by itself (src/autoverify.js, src/channels.js confirmAuto,
// src/ingametests.js autoSet), the new MoTeC comparisons (src/motec.js) and the shared test list (src/testlist.js).
// Scratch data dir, no game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isolate } from './helpers.js';

isolate('testapprove');
const channels = await import('../src/channels.js');
const autoverify = await import('../src/autoverify.js');
const ingameTests = await import('../src/ingametests.js');
const testlist = await import('../src/testlist.js');
const motec = await import('../src/motec.js');
let game = '0.10.0', hud = '0.18.0';
const setGame = (v) => { game = v; channels.configure({ gameVersion: () => game, hudVersion: () => hud }); };
setGame('0.10.0');

test('the test list: unique, valid ids; automatic ones say how Paddock checks them', () => {
  assert.ok(testlist.ALL.length >= 30, `found ${testlist.ALL.length} tests`);
  const ids = testlist.ALL.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const id of ids) assert.match(id, /^[a-z0-9][a-z0-9-]{0,47}$/, id);
  for (const t of testlist.ALL) { assert.ok(t.do?.length && t.see, `${t.id} says what to do and what to see`); if (t.auto) assert.match(t.auto, /^Paddock checks this by itself/); }
  assert.deepEqual(testlist.ALL.filter((t) => t.auto).map((t) => t.id).sort(), ['after-report', 'hud-install', 'rec-laps']);
});

test('an automatic check approves a group, counts per game version, and never replaces the driver\'s own answer', () => {
  assert.equal(channels.confirmAuto('tyres', { method: "the game's MoTeC log, 2 laps" }), true);
  const e = channels.evaluate('tyres');
  assert.equal(e.status, 'verified');
  assert.equal(e.auto, true);
  assert.match(e.reason, /^Checked automatically \(the game's MoTeC log, 2 laps\) on AC EVO 0\.10\.0/);
  assert.equal(channels.confirmAuto('tyres', { method: 'again' }), false, 'already counting: left as it is');
  // the driver's "does not match" stays, whatever the log says
  channels.confirm('brakes', false);
  assert.equal(channels.confirmAuto('brakes', { method: 'log' }), false);
  assert.equal(channels.status('brakes'), 'mismatch');
  // the driver's own "matches" stays theirs
  channels.confirm('conditions', true);
  assert.equal(channels.confirmAuto('conditions', { method: 'log' }), false);
  assert.equal(channels.evaluate('conditions').auto, false);
  // a new game version: the automatic check no longer counts, and can be made again
  setGame('0.10.1');
  assert.equal(channels.status('tyres'), 'unverified');
  assert.equal(channels.confirmAuto('tyres', { method: 'log' }), true);
  assert.equal(channels.status('tyres'), 'verified');
  // no game version known: nothing recorded
  setGame(null);
  assert.equal(channels.confirmAuto('suspension', { method: 'log', car: 'Car A' }), false);
  setGame('0.10.1');
  // groups that are not Paddock's to approve
  assert.throws(() => channels.confirmAuto('core', { method: 'x' }), /cannot be checked automatically/);
  assert.throws(() => channels.confirmAuto('assists', { method: 'x' }), /cannot be checked automatically/);
});

test('slip (shown nowhere in the game) counts as checked only through the game\'s log', () => {
  assert.equal(channels.status('slip'), 'unverified');
  assert.throws(() => channels.confirm('slip', true), /cannot be checked against the game/);
  assert.equal(channels.confirmAuto('slip', { method: "the game's MoTeC log, 3 laps" }), true);
  assert.equal(channels.status('slip'), 'verified');
  setGame('0.11.0');
  assert.equal(channels.status('slip'), 'unverified');
  setGame('0.10.1');
});

test('suspension and aids count per car', () => {
  assert.equal(channels.confirmAuto('suspension', { method: 'log', car: 'Car A' }), true);
  assert.equal(channels.status('suspension', { car: 'Car A' }), 'verified');
  assert.equal(channels.status('suspension', { car: 'Car B' }), 'unverified');
  assert.equal(channels.confirmAuto('suspension', { method: 'log', car: 'Car B' }), true);
  assert.equal(channels.status('suspension', { car: 'Car B' }), 'verified');
});

// a motec.checkAll result with laps whose groups are given as {group: [[what, verdict], ...]}
const result = (laps) => ({ logs: [{ laps: laps.map((l, i) => ({ aligned: true, game: l.game ?? '0.10.1', car: l.car ?? 'Car A', recordedAt: 1000 + i,
  groups: Object.entries(l.groups).flatMap(([group, parts]) => parts.map(([what, verdict]) => ({ group, what, verdict, diff: 0.1, tol: 1, unit: '' }))) })) }] });
const TY = [['tyre surface temperatures', 'match'], ['tyre pressures', 'match']];

test('the game\'s log: a group needs every part on MIN_LAPS laps of this game version, and no lap that differs', () => {
  let v = autoverify.motecVerdicts(result([{ groups: { tyres: TY } }]), '0.10.1');
  assert.deepEqual([v.tyres.pass, v.tyres.fail], [1, 0]);
  v = autoverify.motecVerdicts(result([{ groups: { tyres: TY } }, { groups: { tyres: TY } }, { game: '0.9.1', groups: { tyres: [['tyre pressures', 'differs']] } }]), '0.10.1');
  assert.deepEqual([v.tyres.pass, v.tyres.fail], [2, 0], 'a lap of another game version does not count');
  v = autoverify.motecVerdicts(result([{ groups: { tyres: TY } }, { groups: { tyres: [...TY, ['tyre core temperatures (game: tyre air)', 'differs']] } }]), '0.10.1');
  assert.deepEqual([v.tyres.pass, v.tyres.fail], [1, 1]);
  assert.match(v.tyres.issues[0], /^tyre core temperatures/);
  v = autoverify.motecVerdicts(result([{ groups: { tyres: [['tyre pressures', 'match']] } }]), '0.10.1');
  assert.equal(v.tyres.pass, 0, 'surface temperatures missing: the lap says nothing about the tyres');
  v = autoverify.motecVerdicts(result([{ groups: { aids: [['ABS level', 'match']] } }, { groups: { aids: [['TC level', 'match']] } }]), '0.10.1');
  assert.equal(v.aids.pass, 2, 'aids: TC or ABS is enough (a car without one)');
  // approving: brakes pass twice, conditions differ once
  const brakesOk = [['brake temperatures', 'match']];
  const cond = [['air temperature', 'match'], ['track temperature', 'match']];
  v = autoverify.motecVerdicts(result([{ groups: { brakes: brakesOk, conditions: cond } }, { groups: { brakes: brakesOk, conditions: [['air temperature', 'differs'], ['track temperature', 'match']] } }]), '0.10.1');
  channels.confirm('brakes', null); // forget the driver's "does not match" of the earlier test
  channels.confirm('conditions', null);
  assert.deepEqual(autoverify.approveFromMotec(v), ['brakes']);
  assert.equal(channels.status('brakes'), 'verified');
  assert.equal(channels.status('conditions'), 'unverified');
});

test('pit-box readings: approved only when they read the recognised setup file exactly', () => {
  const parts = (dp = 0, bias = true) => [
    ...['FL', 'FR', 'RL', 'RR'].map((c) => ({ k: `pressure_${c}`, you: 26.5 + dp, file: 26.5 })),
    ...['FL', 'FR', 'RL', 'RR'].map((c) => ({ k: `camber_${c}`, you: -3.2, file: -3.2 })),
    ...(bias ? [{ k: 'brake_bias', you: 56.5, file: 56.5 }] : [])];
  const live = (p, match = 'matched') => ({ at: 1, result: { name: 'Paddock test', match, scores: [{ name: 'Paddock test', d: 0, parts: p }] } });
  assert.equal(autoverify.setupEvidence(live(parts(), 'standard')).ok, false);
  assert.equal(autoverify.setupEvidence(live(parts(0, false))).ok, false, 'brake bias not read');
  const noBias = { at: 1, result: { name: 'Paddock test', match: 'matched', scores: [{ name: 'Paddock test', d: 0, parts: parts(0, false), bias: false }] } };
  assert.match(autoverify.setupEvidence(noBias).why, /has no brake bias/);
  assert.match(autoverify.setupEvidence(live(parts(0.3))).why, /not exact: pressure_FL 26\.8 against 26\.5/);
  assert.equal(autoverify.setupEvidence(live(parts(0.05))).ok, true);
  assert.equal(autoverify.approveFromSetup(live(parts())), true);
  const e = channels.evaluate('setupProbe');
  assert.equal(e.status, 'verified');
  assert.match(e.reason, /the loaded setup file "Paddock test"/);
});

test('feature tests Paddock answers by itself never replace the driver\'s answer', () => {
  const ctx = { game: '0.10.1', paddock: '0.12.0', hud: '0.18.0' };
  assert.equal(ingameTests.autoSet('hud-install', 'all there', { ...ctx, game: null }), false, 'tied to a game version');
  assert.equal(ingameTests.autoSet('hud-install', 'all there', ctx), true);
  assert.deepEqual([ingameTests.view().results['hud-install'].state, ingameTests.view().results['hud-install'].by], ['works', 'paddock']);
  assert.equal(ingameTests.autoSet('hud-install', 'again', ctx), false, 'same game version: kept');
  assert.equal(ingameTests.autoSet('hud-install', 'newer game', { ...ctx, game: '0.10.2' }), true, 'renewed on a new game version');
  ingameTests.set('rec-laps', 'broken', 'times are off', ctx);
  assert.equal(ingameTests.autoSet('rec-laps', 'fine', { ...ctx, game: '0.10.2' }), false);
  assert.equal(ingameTests.view().results['rec-laps'].state, 'broken');
  // the driver's "works" on an older game version is renewed (otherwise the Tests page asks again); on this one, kept
  ingameTests.set('after-report', 'works', 'seen', { ...ctx, game: '0.9.1' });
  assert.equal(ingameTests.autoSet('after-report', 'checked', ctx), true, 'older game version: renewed');
  assert.equal(ingameTests.view().results['after-report'].by, 'paddock');
  ingameTests.set('after-report', 'works', 'seen', ctx);
  assert.equal(ingameTests.autoSet('after-report', 'checked', ctx), false, 'this game version: the driver\'s answer stays');
  // the prepared test drive is kept with the answers
  ingameTests.setDrive({ car: 'Car A', track: 'Track', layout: 'GP', setup: 'Paddock test' });
  assert.equal(ingameTests.getDrive().setup, 'Paddock test');
  ingameTests.set('hud-basics', 'works', '', ctx);
  assert.equal(ingameTests.getDrive().car, 'Car A', 'an answer keeps the test drive');
});

// a small .ld file (header, channel list, float data), as in evo010.test.js
function makeLd({ start, channels: list }) {
  const HEAD = 1762, META = 124, metaPtr = HEAD, dataPtr = HEAD + META * list.length;
  const b = Buffer.alloc(dataPtr + list.reduce((a, c) => a + c.v.length * 4, 0));
  b.writeUInt32LE(0x40, 0); b.writeUInt32LE(metaPtr, 8); b.writeUInt32LE(dataPtr, 12);
  const p2 = (n) => String(n).padStart(2, '0');
  b.write(`${p2(start.getDate())}/${p2(start.getMonth() + 1)}/${start.getFullYear()}`, 94, 'latin1');
  b.write(`${p2(start.getHours())}:${p2(start.getMinutes())}:${p2(start.getSeconds())}`, 126, 'latin1');
  let d = dataPtr;
  list.forEach((c, i) => {
    const p = metaPtr + i * META;
    b.writeUInt32LE(i ? p - META : 0, p); b.writeUInt32LE(i < list.length - 1 ? p + META : 0, p + 4);
    b.writeUInt32LE(d, p + 8); b.writeUInt32LE(c.v.length, p + 12);
    b.writeUInt16LE(7, p + 18); b.writeUInt16LE(4, p + 20); b.writeUInt16LE(c.hz, p + 22);
    b.writeInt16LE(0, p + 24); b.writeInt16LE(1, p + 26); b.writeInt16LE(1, p + 28); b.writeInt16LE(0, p + 30);
    b.write(c.name, p + 32, 'latin1');
    for (const x of c.v) { b.writeFloatLE(x, d); d += 4; }
  });
  return b;
}

test('MoTeC: tyre core, lock-ups, air and track temperature and TC / ABS levels are compared too', () => {
  const start = new Date(2026, 11, 14, 12, 0, 0);
  const lapStartS = 5, lapS = 30, hz = 60, n = (lapStartS + lapS + 3) * hz;
  const speed = (s) => 30 + 20 * Math.sin(s / 3) + 5 * Math.sin(s * 1.7);
  const locked = (s) => s % 10 > 8 && s % 10 < 8.6; // a lock-up for 0.6 s every 10 s
  const W = ['LF', 'RF', 'LR', 'RR'];
  const ch = (name, f, rate = hz) => ({ name, hz: rate, v: Array.from({ length: Math.round((n * rate) / hz) }, (_, i) => f(i / rate)) });
  const list = [ch('SPEED', speed), ch('AIR_TEMP', () => 21.4, 20), ch('ROAD_TEMP', () => 30.2, 20), ch('TC', () => 3, 20), ch('ABS', () => 2, 20)];
  for (let w = 0; w < 4; w++) list.push(ch(`TYRE_TAIR_${W[w]}`, (s) => 70 + w + s / 20, 20), ch(`WHEEL_SR_${W[w]}`, (s) => (w === 0 && locked(s) ? -0.9 : 0.01), 100));
  const log = motec.parseLd(makeLd({ start, channels: list }));
  const t = [], spd = [], k = [], w = [0, 1, 2, 3].map(() => ({ c: [], l: [] }));
  for (let i = 0; i < lapS * 60; i++) {
    const s = lapStartS + i / 60;
    t.push(Math.round((i / 60) * 1000)); spd.push(speed(s) * 3.6);
    if (i % 6 === 0) {
      k.push(i);
      for (let q = 0; q < 4; q++) { w[q].c.push(70 + q + s / 20); let lk = 0; for (let z = 0; z <= 6; z++) if (q === 0 && locked(s - z / 60)) lk = 1; w[q].l.push(lk); }
    }
  }
  const lap = { lap_time_ms: lapS * 1000, recorded_at: start.getTime() + (lapStartS + lapS) * 1000, data: { t, spd, car: { k, w } },
    cond: JSON.stringify({ airC: 21.6, roadC: 33, game: '0.10.1' }), aids: JSON.stringify({ lv: { tc: 3, abs: 1 }, min: { tc: 3, abs: 1 }, partial: false }) };
  const r = motec.compareLap(log, lap);
  assert.equal(r.aligned, true);
  const by = Object.fromEntries(r.groups.map((g) => [g.what, g]));
  assert.equal(by['tyre core temperatures (game: tyre air)'].verdict, 'match');
  assert.equal(by['lock-ups'].verdict, 'match');
  assert.equal(by['air temperature'].verdict, 'match');
  assert.equal(by['track temperature'].verdict, 'differs', '33 against 30.2 °C');
  assert.equal(by['TC level'].verdict, 'match');
  assert.equal(by['ABS level'].verdict, 'differs');
  assert.match(by['ABS level'].note, /HUD says ABS 1, the log 2/);
  // a level changed during the lap is not compared (the log's channel may be "acting", not the level)
  const moved = motec.compareLap(log, { ...lap, aids: JSON.stringify({ lv: { tc: 3 }, min: { tc: 2 }, partial: false }) });
  assert.equal(moved.groups.some((g) => g.what === 'TC level'), false);
  // Paddock seeing no lock-up where the game does: differs
  const noLocks = { ...lap, data: { ...lap.data, car: { k, w: w.map((x) => ({ ...x, l: x.l.map(() => 0) })) } } };
  assert.equal(motec.compareLap(log, noLocks).groups.find((g) => g.what === 'lock-ups').verdict, 'differs');
});

test('the test drive answers "laps saved with the game\'s time" and "session report" by itself (real data shape)', async () => {
  const db = await import('../src/db.js');
  const { createTestDrive } = await import('../src/testdrive.js');
  const g = '0.10.1+release.112';
  const sid = db.createSession({ track: 'Brands Hatch', layout: 'Indy', car: 'Car T', sessionType: 'practice', driver: 'Me', startedAt: Date.now() });
  const data = { t: [0, 1], spd: [0, 1] };
  for (let i = 1; i <= 3; i++) {
    const id = db.insertLap({ sessionId: sid, track: 'Brands Hatch', layout: 'Indy', car: 'Car T', lapNumber: i, lapTimeMs: 58000 + i, valid: true, driver: 'Me', recordedAt: Date.now() + i, trackLength: 1900, data });
    // the gap of the running timer at the line was ~35 ms on the driver's own laps: the saved time is still the game's
    db.setLapCond(id, { game: g, timing: { src: 'game', gapMs: -35, endMs: -35, distPct: -1 } });
  }
  db.saveReport(sid, { best: 58001 });
  const logs = [];
  const td = createTestDrive({ aceDir: '/nowhere', ctx: () => ({ game: g, paddock: '0.11.0', hud: '0.18.0' }), setupLive: () => null, session: () => null,
    liveCar: () => null, hudStatus: () => null, log: (s) => logs.push(s) });
  ingameTests.set('rec-laps', null, '', {});
  ingameTests.set('after-report', null, '', {});
  td.autoTests({ force: true });
  const r = ingameTests.view().results;
  assert.equal(r['rec-laps']?.by, 'paddock', logs.join('\n'));
  assert.equal(r['after-report']?.by, 'paddock');
  assert.match(r['after-report'].note, new RegExp(`Session ${sid} `));
});
