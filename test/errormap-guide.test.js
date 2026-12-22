// Error map (src/errormap.js), track guide (src/guide.js), laps cut short (src/recorder.js) and the lap start of layouts
// whose start gate the game's data lacks (src/trackdata.js startSource).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isolate, near } from './helpers.js';

isolate('errormap');
const db = await import('../src/db.js');
const svc = await import('../src/service.js');
const settings = await import('../src/settings.js');
const trackdata = await import('../src/trackdata.js');
const em = await import('../src/errormap.js');
const guide = await import('../src/guide.js');
const { Recorder } = await import('../src/recorder.js');
const { LiveHud } = await import('../src/live.js');
const { createSpotter } = await import('../src/spotter.js');
const { difference } = await import('../public/errors.js');
const { STATUS } = await import('../src/shm.js');
const { seedLaps } = await import('../src/mock.js');

const buf = (spd, ok = spd.map(() => 1)) => ({ d: spd.map((_, i) => i * 10), x: spd.map((_, i) => i), z: spd.map(() => 0), spd, ok });

test('lapError: where the lap became invalid, or where a spin began; a standing start or an invalid start is no error', () => {
  assert.equal(em.lapError(buf([0, 5, 30, 90, 120, 80, 100])), null);
  assert.deepEqual(em.lapError(buf([90, 120, 111.4, 100], [1, 1, 0, 0])), { kind: 'limits', d: 20, x: 2, z: 0, kmh: 111 });
  assert.deepEqual(em.lapError(buf([0, 90, 130, 40, 5, 60])), { kind: 'stop', d: 20, x: 2, z: 0, kmh: 130 });
  assert.equal(em.lapError(buf([90, 120], [0, 0])), null);
  assert.equal(em.lapError(undefined), null);
});

test('cornerOf: the corner segment, or the nearest corner across the line', () => {
  const cs = [{ aD: 100, bD: 300, apexD: 200 }, { aD: 400, bD: 900, apexD: 800 }];
  assert.equal(em.cornerOf(cs, 299, 1000), 0);
  assert.equal(em.cornerOf(cs, 950, 1000), 1);
  assert.equal(em.cornerOf(cs, 20, 1000), 0);
  assert.equal(em.cornerOf([], 20, 1000), -1);
});

const frame = (o) => ({ status: STATUS.LIVE, track: 'Cut Track', layout: 'GP', car: 'Car', sessionType: 0, driver: 'Me', trackLength: 1000, npos: 0, speed: 100, gas: 1, brake: 0,
  steer: 0, gear: 3, rpm: 5000, x: 1, z: 2, glat: 0, glon: 0, valid: true, inPit: false, lapCount: 0, lastLapMs: 0, lapTimeMs: 0, packetId: 0, ...o });
function drive(end, { paused = false, crash = false } = {}) {
  db.raw.exec('DELETE FROM lap_incidents');
  const rec = new Recorder(() => 'Me'); rec.setPaused(paused);
  for (let i = 0; i < 40; i++) rec.onFrame(frame({ packetId: i, lapTimeMs: 100 + i * 100, npos: i / 100, valid: crash || i < 20, speed: crash && i > 30 ? 2 : 100 }));
  if (end === 'restart') rec.onFrame(frame({ packetId: 99, lapTimeMs: 0 })); else rec.endSession();
  return db.incidentsFor('Cut Track', 'GP', 'Car');
}
test('a lap cut short keeps only its first error; not when recording is paused, and parking before leaving is no crash', () => {
  const [e, ...more] = drive('restart');
  assert.equal(more.length, 0);
  assert.equal(e.kind, 'limits'); assert.equal(e.kmh, 100); assert.ok(near(e.d, 200, 15), String(e.d));
  assert.equal(drive('leave').length, 1);
  assert.equal(drive('restart', { paused: true }).length, 0);
  assert.equal(drive('restart', { crash: true })[0].kind, 'stop');
  assert.equal(drive('leave', { crash: true }).length, 0);
  assert.equal(db.listLaps().length, 0, 'the lap itself is not saved');
});

test('the error map of a track + car: errors per corner, cut laps included, and a warning ahead of the corner', async () => {
  await seedLaps(4);
  const l = db.listLaps()[0], combo = { track: l.track, layout: l.layout, car: l.car };
  const before = await em.view(combo), c = before.corners[1];
  assert.equal(before.laps, 4); assert.ok(before.corners.length >= 3); assert.ok(before.map.line.x.length > 50);
  db.addIncident(combo, { kind: 'limits', d: (((c.aD + c.bD) / 2) * l.track_length) / before.L, x: 0, z: 0, kmh: 90 }, l.track_length);
  const v = await em.view(combo);
  assert.equal(v.corners[1].errors, c.errors + 1); assert.equal(v.cut, 1);
  assert.equal(v.errors.length, v.corners.reduce((s, x) => s + x.errors, 0));
  const [w] = await em.setWarning(combo, c.name, true);
  assert.ok(w.pos <= c.apexD / v.L && w.pos > w.from, 'where braking starts, after the corner before');
  assert.equal((await em.view(combo)).corners[1].warn, true);
  await assert.rejects(em.setWarning(combo, 'T99', true), /No such corner/);

  // live: nothing before the corner in front is passed, then the distance to the braking point
  const hud = new LiveHud(Object.assign(new Recorder(() => 'Me'), { session: { ...combo, key: 'k', id: null }, state: { status: 'live' } }));
  const at = (pos) => { hud.frame = { trackLength: 1000, speed: 180, inPit: false }; hud.rec.lap = { full: true, lapNumber: 3, buf: { d: [pos * 1000] } }; return hud.nextWarn(); };
  assert.equal(at(w.from - 0.01), null);
  assert.ok(near(at(w.pos - 0.01).inM, 10, 0.01));
  assert.equal(at(w.pos + 0.01), null);
  assert.deepEqual(await em.setWarning(combo, c.name, false), []);
});

test('the warning sounds once a lap, about 4 s ahead, and only with the spotter on', () => {
  const said = [], cfg = { on: true };
  const sp = createSpotter({ config: () => cfg, emit: (c) => said.push(c.say) });
  const nw = (inM, lap = 1) => ({ corner: 'T1', lap, inM, speedMs: 50 });
  sp.warn(nw(400)); assert.deepEqual(said, []);
  sp.warn(nw(200)); sp.warn(nw(190)); assert.deepEqual(said, ['warn']);
  sp.warn(nw(200, 2)); assert.equal(said.length, 2);
  cfg.on = false; sp.warn(nw(200, 3)); assert.equal(said.length, 2);
});

test('the sentence names only clear differences', () => {
  const clean = { n: 10, brakeM: 150, minKmh: 96, fullM: 30 };
  assert.equal(difference({ n: 4, brakeM: 149, minKmh: 103, fullM: 50 }, clean), 'On the laps that went wrong you carry 7 km/h more through the corner and are back on full throttle 20 m later.');
  assert.equal(difference({ n: 4, brakeM: 146, minKmh: 97, fullM: 33 }, clean), '');
  assert.equal(difference({ n: 1, brakeM: 90, minKmh: 120, fullM: 99 }, clean), '', 'one lap says nothing');
});

// a straight at 200 km/h, slowing evenly over 200 m to 80 at 500 m, back up by 700; a small dip on the way in
const spd = Array.from({ length: 1000 }, (_, d) => (d < 300 ? 200 : d < 500 ? 200 - (d - 300) * 0.6 : d < 700 ? 80 + (d - 500) * 0.6 : 200) - (d >= 340 && d < 345 ? 10 : 0));
test('zones: corners close together are one braking zone, measured back to the top speed', () => {
  const [z, ...more] = guide.zones(spd, 1000, [{ name: 'T1', apexD: 490, dir: 'left' }, { name: 'T2', apexD: 560, dir: 'right' }]);
  assert.equal(more.length, 0); assert.deepEqual(z.names, ['T1', 'T2']);
  assert.equal(z.minKmh, 80); assert.equal(z.fromKmh, 200); assert.ok(near(z.brakeM, 201, 2), String(z.brakeM));
});
test('driven: the first braking for a corner on a real lap, not the one for the corner before', () => {
  const R = { n: 1000, step: 1, spd, x: spd.map((_, i) => i), z: spd.map(() => 0), thr: spd.map((_, d) => (d < 300 ? 1 : 0)), brk: spd.map((_, d) => ((d >= 320 && d < 480) || (d > 100 && d < 150) ? 0.8 : 0)) };
  const r = guide.driven(R, 495, 1);
  assert.equal(r.minKmh, 80); assert.ok(near(r.brakeM, 180, 1), String(r.brakeM));
});

test('the guide: says why there is none; its marks stand in only while there is no best lap here', async () => {
  const combo = { track: 'Nowhere', layout: 'GP', car: 'Car' };
  assert.equal((await guide.build(combo)).state, 'none');
  await assert.rejects(guide.setActive(combo, true), /racing line/);
  db.setMeta('guide|New|GP|Car', JSON.stringify({ placed: true, marks: [{ id: 'g0', pos: 0.5, kind: 'brake' }] }));
  const s = { track: 'New', layout: 'GP', car: 'Car', key: 'n', id: null };
  assert.equal(guide.isActive(s), true);
  const hud = new LiveHud(Object.assign(new Recorder(() => 'Me'), { session: s, state: { status: 'live' }, lap: { full: true, lapNumber: 1, buf: { d: [300] } } }));
  hud.frame = { trackLength: 1000, speed: 180, inPit: false };
  hud.loadRefs = () => ({ corners: [], best: null });
  assert.ok(near(hud.nextBrake().inM, 200, 0.01));
  hud.loadRefs = () => ({ corners: [], best: { id: 1 } });
  assert.equal(hud.nextBrake(), null, 'the best lap takes over');
  hud.loadRefs = () => null;
  assert.equal(hud.nextBrake(), null, 'not while the best lap is still being read');
  // the driver's own marks come first
  hud.loadRefs = () => ({ corners: [], best: null });
  settings.update({ spotter: { points: 'mine' } });
  db.setBrakeMarks('New', 'GP', 'Car', [{ pos: 0.4, kind: 'brake' }]);
  assert.ok(near(hud.nextBrake().inM, 100, 0.01));
});

let game = false; try { game = trackdata.catalog().some((t) => t.id === 'laguna_seca'); } catch { /* not installed */ }
test('a layout without a start gate takes its start from the first timed lap seen', { skip: game ? false : 'AC EVO is not installed' }, () => {
  const m = svc.trackModel('Laguna Seca', 'GP');
  assert.equal(m.startKnown, false);
  const i = Math.round(m.n / 3), start = { x: m.ideal.x[i], z: m.ideal.z[i], d: 0 };
  svc.learnStart({ track: 'Laguna Seca', layout: 'GP' }, start);
  const k = svc.trackModel('Laguna Seca', 'GP');
  assert.equal(k.startKnown, true);
  assert.ok(Math.hypot(k.ideal.x[0] - start.x, k.ideal.z[0] - start.z) < 2);
  assert.equal(k.corners[0].name, 'T1');
  svc.learnStart({ track: 'Laguna Seca', layout: 'GP' }, { x: 0, z: 0, d: 0 });
  assert.equal(svc.trackModel('Laguna Seca', 'GP'), k, 'learnt once');
  assert.equal(svc.trackModel('Monza', 'GP').startKnown, true);
});
