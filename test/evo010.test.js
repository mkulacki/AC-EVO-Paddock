// AC EVO 0.10 follow-ups (2026-12-14): AI behaviour Safe / Balanced, mandatory pit stops, Free Roam (Paddock stays
// out), physics eras for bests, M4 GT3 setups from before 0.10, the DRS tone on the tablet dash, and the game's MoTeC
// logs as a second opinion on the shared-memory readings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.js';

const env = isolate('evo010');
const race = await import('../src/race.js');
const freeroam = await import('../src/freeroam.js');
const eras = await import('../src/eras.js');
const motec = await import('../src/motec.js');
const { toneOf } = await import('../src/dash.js');
const { GameBridge } = await import('../src/gamebridge.js');

// ---------------------------------------------------------------- Race tab
test('AI behaviour: Safe / Balanced, and 0.9\'s "Preview" becomes Balanced', () => {
  assert.deepEqual(race.MODEL.aggression.map((a) => a.id), ['Safe', 'Normal']);
  assert.equal(race.MODEL.aggression.find((a) => a.id === 'Normal').label, 'Balanced');
  assert.equal(race.aggressionId('Safe'), 'Safe');
  assert.equal(race.aggressionId('Normal'), 'Normal');
  assert.equal(race.aggressionId('Preview'), 'Normal');
  assert.equal(race.aggressionId('Wild'), 'Safe');
  assert.equal(race.aggressionId(undefined), 'Safe');
});

test('mandatory pit stops only in a race on time of at least 20 minutes', () => {
  assert.deepEqual(race.pitPlan({ type: 'time', minutes: 30, pits: 2, pitTyres: true, pitFuel: false }), { allowed: true, count: 2, tyres: true, fuel: false });
  assert.deepEqual(race.pitPlan({ type: 'time', minutes: 20, pits: 1, pitFuel: true }), { allowed: true, count: 1, tyres: false, fuel: true });
  assert.equal(race.pitPlan({ type: 'time', minutes: 19, pits: 1 }).count, 0, 'under 20 minutes');
  assert.equal(race.pitPlan({ type: 'laps', laps: 50, pits: 1 }).count, 0, 'a race on laps');
  assert.equal(race.pitPlan({ type: 'time', minutes: 60, pits: 9 }).count, 3, 'at most 3');
  assert.deepEqual(race.pitPlan({ type: 'time', minutes: 60, pits: 0, pitTyres: true }), { allowed: true, count: 0, tyres: false, fuel: false }, 'no stop, no requirement');
});

test('a quick race order writes the behaviour and the pit stops into the game\'s session', (t) => {
  const cat = race.catalogue();
  const car = cat.cars[0], track = cat.tracks.find((x) => x.layouts.length);
  if (!car || !track) { t.skip('AC EVO is not installed here (no car or track catalogue)'); return; }
  const spec = { kind: 'solo', mode: 'race', car: { id: car.id }, track: { id: track.id, layout: track.layouts[0].key }, noRemember: true,
    race: { type: 'time', minutes: 30, pits: 1, pitTyres: true }, ai: { count: 5, min: 85, max: 95, aggression: 'Preview' } };
  const items = race.buildOrder(spec).steps.find((s) => s.op === 'set').items;
  const val = (k) => items.find((i) => i.path[0] === 'sessions' && i.path[1] === 0 && i.path[2] === k)?.value;
  assert.equal(val('aggressivness'), 'Normal');
  assert.equal(val('mandatory_pitstop_count'), 1);
  assert.equal(val('mandatory_pitstop_requires_tyre_change'), true);
  assert.equal(val('mandatory_pitstop_requires_refuelling'), false);
  // a race on laps: no stop, written as such
  const laps = race.buildOrder({ ...spec, race: { type: 'laps', laps: 5, pits: 2 } }).steps.find((s) => s.op === 'set').items;
  assert.equal(laps.find((i) => i.path[2] === 'mandatory_pitstop_count').value, 0);
  // the stops are part of what makes a direct start "the same session"
  assert.notEqual(race.buildOrder(spec).direct.exactKey, race.buildOrder({ ...spec, race: { ...spec.race, pits: 2 } }).direct.exactKey);
});

// ---------------------------------------------------------------- Free Roam
const LINE = (scene) => `[2026-12-14 11:40:25.043] [dataUtils] [info] [LoadingProfiler] ===== Loading started: ${scene} =====`;
const noPkg = { has: () => false }; // no game archive: only the known Free Roam maps count

test('Free Roam: the Eifel map turns Paddock off, a race track or the menu turns it back on', () => {
  freeroam.reset();
  assert.equal(freeroam.active(), false);
  assert.equal(freeroam.onLogLine(LINE('content\\tracks\\eifel\\eifel.scene'), noPkg), true);
  assert.equal(freeroam.active(), true);
  assert.equal(freeroam.status().area, 'eifel');
  // the menu's garage scene is not a session: nothing changes
  freeroam.onLogLine(LINE('content\\tracks\\interns\\track_garage\\track_garage.scene'), noPkg);
  assert.equal(freeroam.active(), true);
  freeroam.onLogLine(LINE('content\\tracks\\brands_hatch\\brands_hatch.scene'), noPkg);
  assert.equal(freeroam.active(), false);
  freeroam.onLogLine(LINE('content\\tracks\\eifel\\eifel.scene'), noPkg);
  freeroam.onMenu();
  assert.equal(freeroam.active(), false);
  assert.equal(freeroam.onLogLine('[x] some other line', noPkg), false);
});

test('Free Roam: a map the game ships traffic for counts too; telemetry is the fallback', () => {
  freeroam.reset();
  const pkg = { has: (p) => p === 'content\\tracks\\alps\\traffic.roadcache' };
  assert.equal(freeroam.isFreeRoamFolder('alps', pkg), true);
  assert.equal(freeroam.isFreeRoamFolder('monza', pkg), false);
  assert.equal(freeroam.check({ track: 'Monza', layout: 'GP' }), false);
  assert.equal(freeroam.check({ track: 'Eifel', layout: '' }), true);
  freeroam.reset();
  assert.equal(freeroam.check({ track: 'Free Roam', layout: '' }), true);
  freeroam.reset();
});

test('the game bridge hands scene-load lines to Free Roam', () => {
  const dir = fs.mkdtempSync(path.join(env.dir, 'logs-'));
  const seen = [];
  const b = new GameBridge({ snapshot: () => ({}), onCommand: () => {}, onScene: (l) => seen.push(l), appDir: path.join(dir, 'none'), logDir: dir, log: { log() {}, error() {} } });
  fs.writeFileSync(path.join(dir, 'log-1.txt'), '');
  b.tail(); // the first look at a log skips what it already holds
  fs.appendFileSync(path.join(dir, 'log-1.txt'), `${LINE('content\\tracks\\eifel\\eifel.scene')}\nnothing\n`);
  b.tail();
  assert.equal(seen.length, 1);
  assert.match(seen[0], /eifel\.scene/);
});

// ---------------------------------------------------------------- physics eras
test('eras: a lap\'s physics from its game version, or its date', () => {
  assert.deepEqual(eras.parseVersion('0.10.1+release.112'), [0, 10, 1]);
  assert.deepEqual(eras.parseVersion('0.9'), [0, 9, 0]);
  assert.equal(eras.parseVersion('x'), null);
  assert.equal(eras.eraOf('0.9.1+release.6'), 0);
  assert.equal(eras.eraOf('0.10.0+release.105'), 1);
  assert.equal(eras.eraOf('0.11.2'), 1);
  assert.equal(eras.eraOf('1.0.0'), 1);
  assert.equal(eras.eraOf(null, Date.UTC(2026, 10, 20)), 0, 'no version: by date');
  assert.equal(eras.eraOf(null, Date.UTC(2026, 11, 12)), 1);
  assert.equal(eras.eraOf(null, null), 0);
  assert.equal(eras.eraLabel(0), 'before AC EVO 0.10');
  assert.equal(eras.eraLabel(1), 'AC EVO 0.10');
});

test('eras: bests come from the current physics once there is a lap on it', () => {
  const old = { id: 1, lap_time_ms: 90000, cond: JSON.stringify({ game: '0.9.1+release.6' }), recorded_at: Date.UTC(2026, 10, 1) };
  const older = { id: 2, lap_time_ms: 91000, cond: null, recorded_at: Date.UTC(2026, 9, 1) };
  const now = { id: 3, lap_time_ms: 92000, cond: JSON.stringify({ game: '0.10.1+release.112' }), recorded_at: Date.UTC(2026, 11, 14) };
  const p = eras.pick([old, older, now]);
  assert.deepEqual(p.laps.map((l) => l.id), [3]);
  assert.equal(p.current, true);
  assert.equal(p.older, 2);
  const before = eras.pick([old, older]);
  assert.deepEqual(before.laps.map((l) => l.id), [1, 2], 'no lap on 0.10 yet: the older ones');
  assert.equal(before.current, false);
  assert.equal(before.era, 0);
  const off = eras.pick([old, now], { enabled: false });
  assert.deepEqual(off.laps.map((l) => l.id), [1, 3], 'switched off: every lap');
  assert.equal(off.era, null, 'mixed');
});

test('setups: M4 GT3 setups saved before 0.10 are flagged, later ones and other cars are not', () => {
  const before = Date.UTC(2026, 11, 1), after = Date.UTC(2026, 11, 10);
  assert.equal(eras.setupReset('ks_bmw_m4_gt3', before).era, '0.10');
  assert.match(eras.setupReset('KS_BMW_M4_GT3', before).why, /suspension/);
  assert.equal(eras.setupReset('ks_bmw_m4_gt3', after), null);
  assert.equal(eras.setupReset('ks_porsche_992_gt3_r', before), null);
});

// ---------------------------------------------------------------- tablet dash
test('the DRS button has its own colour', () => {
  assert.equal(toneOf({ kind: 'game', action: '1704:0' }), 'drs');
  assert.equal(toneOf({ kind: 'game', action: '1703:0' }), 'map', 'ERS overtake stays with the maps');
});

// ---------------------------------------------------------------- MoTeC
// A small .ld file as AC EVO writes it: header, channel list, float data
function makeLd({ start = new Date(2026, 11, 14, 12, 0, 0), channels }) {
  const HEAD = 1762, META = 124;
  const metaPtr = HEAD, dataPtr = HEAD + META * channels.length;
  const dataLen = channels.reduce((a, c) => a + c.v.length * 4, 0);
  const b = Buffer.alloc(dataPtr + dataLen);
  b.writeUInt32LE(0x40, 0); b.writeUInt32LE(metaPtr, 8); b.writeUInt32LE(dataPtr, 12);
  const p2 = (n) => String(n).padStart(2, '0');
  b.write(`${p2(start.getDate())}/${p2(start.getMonth() + 1)}/${start.getFullYear()}`, 94, 'latin1');
  b.write(`${p2(start.getHours())}:${p2(start.getMinutes())}:${p2(start.getSeconds())}`, 126, 'latin1');
  b.write('Test Car', 222, 'latin1');
  let d = dataPtr;
  channels.forEach((c, i) => {
    const p = metaPtr + i * META;
    b.writeUInt32LE(i ? p - META : 0, p); b.writeUInt32LE(i < channels.length - 1 ? p + META : 0, p + 4);
    b.writeUInt32LE(d, p + 8); b.writeUInt32LE(c.v.length, p + 12);
    b.writeUInt16LE(7, p + 18); b.writeUInt16LE(4, p + 20); b.writeUInt16LE(c.hz, p + 22);
    b.writeInt16LE(0, p + 24); b.writeInt16LE(1, p + 26); b.writeInt16LE(1, p + 28); b.writeInt16LE(0, p + 30);
    b.write(c.name, p + 32, 'latin1'); b.write(c.unit || '', p + 72, 'latin1');
    for (const x of c.v) { b.writeFloatLE(x, d); d += 4; }
  });
  return b;
}

test('MoTeC: a log is read, lined up with a lap by its speed and compared wheel by wheel', () => {
  const start = new Date(2026, 11, 14, 12, 0, 0);
  const lapStartS = 12.5, lapS = 40, hz = 60, n = (lapStartS + lapS + 5) * hz;
  const speed = (s) => 30 + 20 * Math.sin(s / 3) + 5 * Math.sin(s * 1.7); // m/s
  const temp = (w, side, s) => 80 + w * 3 + side * 2 + s / 10;
  const W = ['LF', 'RF', 'LR', 'RR'];
  const ch = (name, unit, f, rate = hz) => ({ name, unit, hz: rate, v: Array.from({ length: Math.round(n * rate / hz) }, (_, i) => f(i / rate)) });
  const channels = [ch('SPEED', 'm/s', speed), ch('G_LAT', 'm/s2', (s) => -9.81 * 0.5 * Math.sin(s)), ch('G_LON', 'm/s2', (s) => 9.81 * 0.2 * Math.cos(s))];
  for (let w = 0; w < 4; w++) {
    // L / C / R as the game names them: L is the outer side of a left wheel, the inner side of a right one
    const left = w % 2 === 0;
    channels.push(ch(`L_SURF_TEMP_${W[w]}`, 'C', (s) => temp(w, left ? 2 : 0, s), 60), ch(`C_SURF_TEMP_${W[w]}`, 'C', (s) => temp(w, 1, s), 60),
      ch(`R_SURF_TEMP_${W[w]}`, 'C', (s) => temp(w, left ? 0 : 2, s), 60), ch(`TYRE_PRESS_${W[w]}`, 'psi', () => 26 + w / 10, 20),
      ch(`BRAKE_TEMP_${W[w]}`, 'C', (s) => 300 + 10 * Math.sin(s), 20), ch(`SUS_TRAVEL_${W[w]}`, 'mm', (s) => 40 + 5 * Math.sin(s * 2), 200),
      ch(`WHEEL_SR_${W[w]}`, '', () => 0.01, 100));
  }
  const buf = makeLd({ start, channels });
  const log = motec.parseLd(buf);
  assert.equal(log.vehicle, 'Test Car');
  assert.equal(log.startMs, start.getTime());
  assert.equal(log.channels.get('SPEED').n, n);
  assert.ok(Math.abs(log.channels.get('SPEED').v[60] - speed(1)) < 1e-4);
  assert.equal(motec.summary(log).seconds, Math.round(n / hz));

  // Paddock's lap of the same minutes: 60 Hz trace, car data at 10 Hz (inner / middle / outer)
  const t = [], spd = [], glat = [], glon = [], k = [], w = [0, 1, 2, 3].map(() => ({ i: [], m: [], o: [], p: [], b: [], s: [], r: [] }));
  for (let i = 0; i < lapS * 60; i++) {
    const s = lapStartS + i / 60;
    t.push(Math.round((i / 60) * 1000)); spd.push(speed(s) * 3.6); glat.push(-0.5 * Math.sin(s)); glon.push(0.2 * Math.cos(s));
    if (i % 6 === 0) {
      k.push(i);
      for (let q = 0; q < 4; q++) {
        w[q].i.push(temp(q, 0, s)); w[q].m.push(temp(q, 1, s)); w[q].o.push(temp(q, 2, s)); w[q].p.push(26 + q / 10); w[q].b.push(300 + 10 * Math.sin(s));
        let peak = -Infinity; for (let z = 0; z <= 6; z++) peak = Math.max(peak, 40 + 5 * Math.sin((s - z / 60) * 2)); w[q].s.push(peak); w[q].r.push(0.01);
      }
    }
  }
  const lapTimeMs = lapS * 1000;
  // the clocks are 3 s apart: lining up by speed finds the right place anyway
  const lap = { id: 7, lap_time_ms: lapTimeMs, recorded_at: start.getTime() + (lapStartS + 3) * 1000 + lapTimeMs, data: { t, spd, glat, glon, car: { k, w } } };
  const r = motec.compareLap(log, lap);
  assert.equal(r.aligned, true);
  assert.ok(Math.abs(r.offset - lapStartS) < 0.05, `offset ${r.offset}`);
  const by = Object.fromEntries(r.groups.map((g) => [g.what, g]));
  for (const what of ['tyre surface temperatures', 'tyre pressures', 'brake temperatures', 'suspension travel', 'slip ratios', 'lateral G', 'longitudinal G']) {
    assert.equal(by[what]?.verdict, 'match', `${what}: ${JSON.stringify(by[what])}`);
  }

  // Paddock's inner and outer the other way round: still recognised, as swapped
  const swappedLap = { ...lap, data: { ...lap.data, car: { k, w: w.map((x) => ({ ...x, i: x.o, o: x.i })) } } };
  assert.equal(motec.compareLap(log, swappedLap).groups.find((g) => g.what === 'tyre surface temperatures').verdict, 'swapped');

  // a lap from another session does not line up
  const other = { ...lap, data: { ...lap.data, spd: spd.map((v) => v * 0.5 + 40) } };
  assert.equal(motec.compareLap(log, other).aligned, false);

  // the log on disk, found and compared with the laps of its minutes
  const dir = path.join(env.ACE_DIR, 'MoTec', 'Test Car', 'Test TrackGP');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Test Car_preset_Test TrackGP_x.ld'), buf);
  fs.writeFileSync(path.join(dir, 'Test Car_preset_Test TrackGP_empty.ld'), makeLd({ start, channels: channels.map((c) => ({ ...c, v: [] })) }));
  const all = motec.checkAll({ aceDir: env.ACE_DIR, lapsBetween: (from, to) => [lap].filter((l) => l.recorded_at >= from && l.recorded_at <= to) });
  assert.equal(all.found, 2);
  assert.equal(all.empty, 1, 'a log without laps (Telemetry Laps 0)');
  assert.equal(all.logs.length, 1);
  assert.equal(all.logs[0].car, 'Test Car');
  assert.equal(all.logs[0].laps[0].aligned, true);
});

test('MoTeC: not a log', () => {
  assert.throws(() => motec.parseLd(Buffer.alloc(10)), /not a MoTeC log/);
});
