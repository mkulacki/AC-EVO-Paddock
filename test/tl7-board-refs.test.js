// TL7: a board lap as the HUD reference (src/live.js), corner benchmarks against the field and the rating
// (src/benchmarks.js). Online laps are made here from mock laps; no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { isolate, seedRandom } from './helpers.js';

isolate('tl7');
seedRandom(9);
const db = await import('../src/db.js');
const svc = await import('../src/service.js');
const bm = await import('../src/benchmarks.js');
const { LiveHud } = await import('../src/live.js');
const { seedLaps } = await import('../src/mock.js');

await seedLaps(6);
const own = db.listLaps();
const combo = { track: own[0].track, layout: own[0].layout, car: own[0].car };
// "online" laps: copies of own laps from other drivers, some driven quicker (time scaled down, speed up)
function addOnline(driver, scale) {
  const lap = db.getLap(own[0].id);
  const data = { ...lap.data, t: lap.data.t.map((v) => v * scale), spd: lap.data.spd.map((v) => v / scale) };
  const id = db.insertLap({ sessionId: null, track: combo.track, layout: combo.layout, car: combo.car, lapNumber: 0, lapTimeMs: Math.round(lap.lap_time_ms * scale), valid: true,
    driver, source: 'online', recordedAt: Date.now(), trackLength: lap.track_length, data });
  db.setLapBoard(id, { online: 1000 + id, driver: `steam-${driver}`, name: driver });
  return id;
}

test('field benchmarks: none, too few drivers, then percentiles and what faster drivers do', () => {
  assert.equal(bm.fieldView(combo).state, 'none');
  addOnline('A', 0.97); addOnline('B', 0.98);
  assert.equal(bm.fieldView(combo).state, 'few');
  addOnline('C', 0.96); addOnline('D', 1.03); addOnline('E', 0.95); addOnline('E', 0.99); // E twice: one lap per driver counts
  svc.invalidate();
  const v = bm.fieldView(combo);
  assert.equal(v.state, 'ok', v.text);
  assert.equal(v.drivers, 5);
  assert.ok(v.corners.length >= 5);
  const c = v.corners[0];
  assert.ok(c.percentile >= 0 && c.percentile <= 100);
  assert.ok(c.field.minSpeed.p10 <= c.field.minSpeed.p90);
  // the quicker copies carry more speed: where 3+ are faster, they say so
  const said = v.corners.filter((x) => x.faster.n >= 3).flatMap((x) => x.faster.says);
  assert.ok(said.some((s) => /km\/h more to the apex|exit .* faster/.test(s)), JSON.stringify(said));
  // another game version on the board is left out
  assert.equal(bm.fieldView(combo, { game: '9.9' }).drivers, 5, 'laps without a version are kept');
});

test('rating: percentile per class from board places; history one entry a day', () => {
  const profile = { boards: [
    { car: 'a', carClass: 'GT3', rank: 1, of: 11, lapMs: 100000, leader: null },
    { car: 'b', carClass: 'GT3', rank: 6, of: 11, lapMs: 102000, leader: { lapMs: 100000 } },
    { car: 'c', carClass: 'GT4', rank: 2, of: 2, lapMs: 101000, leader: { lapMs: 100000 } }, // too few drivers
  ] };
  const r = bm.rating(profile);
  assert.deepEqual(r.map((x) => x.cls), ['GT3']);
  assert.equal(r[0].percentile, 75);
  assert.equal(r[0].gapPct, 1);
  bm.recordRating(r, Date.UTC(2026, 11, 1)); bm.recordRating(r, Date.UTC(2026, 11, 1, 12)); bm.recordRating([{ ...r[0], percentile: 80 }], Date.UTC(2026, 11, 2));
  const h = bm.ratingHistory();
  assert.deepEqual(h.GT3.map((x) => [x.day, x.percentile]), [['2026-12-01', 75], ['2026-12-02', 80]]);
});

test('HUD: a board lap becomes the "board" reference with its label; F8 cycles to it', async () => {
  const rec = new EventEmitter();
  rec.state = { status: 'live', packetAt: Date.now() };
  rec.session = { key: `${combo.track}|${combo.layout}|${combo.car}|0`, id: own[0].session_id, ...combo };
  const h = new LiveHud(rec);
  const online = db.listLaps().find((l) => l.source === 'online');
  h.boardRefSource = async () => ({ lapId: online.id, label: 'P1 DRIVER C' });
  h.loadRefs();
  for (let i = 0; i < 200 && !h.refs; i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(h.refs?.board, 'board reference loaded');
  assert.equal(h.refs.board.label, 'P1 DRIVER C');
  h.setMode('board');
  const s = h.snapshot();
  assert.equal(s.ref.mode, 'board');
  assert.equal(s.ref.label, 'P1 DRIVER C');
  assert.equal(s.ref.available.board, true);
  h.setMode('cycle');
  assert.equal(h.mode, 'best');
});

test('review fix: a board lap of another car is never used as the reference', async () => {
  const rec = new EventEmitter();
  rec.state = { status: 'live', packetAt: Date.now() };
  rec.session = { key: 'other|gp|another_car|0', id: null, track: combo.track, layout: combo.layout, car: 'another_car' };
  const h = new LiveHud(rec);
  const online = db.listLaps().find((l) => l.source === 'online');
  h.boardRefSource = async () => ({ lapId: online.id, label: 'P1 X' });
  h.loadRefs();
  for (let i = 0; i < 200 && !h.refs; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(h.refs?.board ?? null, null);
});
