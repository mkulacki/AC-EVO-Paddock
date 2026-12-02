// TL2: corner names (src/cornernames.js) and the session timeline (src/timeline.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isolate, seedRandom } from './helpers.js';

isolate('tl2');
seedRandom(11);
const db = await import('../src/db.js');
const cn = await import('../src/cornernames.js');
const { seedLaps } = await import('../src/mock.js');
const timeline = await import('../src/timeline.js');

// a synthetic track model: 1000 m, four corners
const model = (apexes) => ({ trackId: 'test_ring', layout: 'GP', L: 1000, corners: apexes.map((a, i) => ({ n: i + 1, name: `T${i + 1}`, apexD: a })) });

test('names follow the nearest corner by position; a renumbered layout keeps them; far names are orphans', () => {
  const m = model([100, 300, 600, 900]);
  const v = cn.save(m, [{ pos: 0.1, name: 'Paddock' }, { pos: 0.3, name: '  Druids\n' }, { pos: 0.6, name: '' }]);
  assert.equal(v.source, 'mine');
  assert.deepEqual(v.corners.map((c) => c.label), ['Paddock', 'Druids', null, null]);
  // a game update finds an extra corner at 200 m: T2 is now that one, Druids is T3 and keeps its name
  const m2 = model([100, 200, 305, 600, 900]);
  const labels = cn.labelsFor(m2);
  assert.equal(labels.get('T1'), 'Paddock');
  assert.equal(labels.get('T3'), 'Druids');
  assert.equal(labels.get('T2'), undefined);
  // the corner moved far away: the name is listed to fix, not applied
  const m3 = model([100, 450, 600, 900]);
  assert.deepEqual(cn.view(m3).orphans.map((o) => o.name), ['Druids']);
  // labels go on corner objects; long names keep the number in the HUD
  cn.save(m, [{ pos: 0.1, name: 'A very long corner name' }]);
  const cs = cn.label(m.corners.map((c) => ({ name: c.name })), cn.labelsFor(m));
  assert.equal(cs[0].label, 'A very long corner name');
  assert.equal(cs[0].hud, 'T1');
  assert.equal(cn.cn(cs[0]), 'A very long corner name');
  assert.equal(cn.cn(cs[1]), 'T2');
  // a name at no corner is refused; reset removes them
  assert.throws(() => cn.save(m, [{ pos: 0.45, name: 'Nowhere' }]), /not at a corner/);
  assert.equal(cn.save(m, [], { reset: true }).source, 'none');
  assert.equal(db.cornerNames('test_ring', 'gp').length, 0);
});

test('default names apply until the driver saves names for that layout', () => {
  const indy = { trackId: 'brands_hatch', layout: 'Indy', L: 1915, corners: [272, 610, 859, 1221, 1393].map((a, i) => ({ n: i + 1, name: `T${i + 1}`, apexD: a })) };
  const v = cn.view(indy);
  assert.equal(v.source, 'default');
  assert.deepEqual(v.corners.map((c) => c.label), ['Paddock Hill Bend', 'Druids', 'Graham Hill Bend', 'Surtees', 'Clearways']);
  cn.save(indy, [{ pos: v.corners[1].pos, name: 'Druids Hairpin' }]);
  assert.deepEqual(cn.view(indy).corners.map((c) => c.label), [null, 'Druids Hairpin', null, null, null]);
  assert.equal(cn.save(indy, null, { reset: true }).source, 'default');
});

test('timeline: laps in clock time, a gap between laps, setup changes, personal bests', async () => {
  await seedLaps(5);
  const laps = db.listLaps().sort((a, b) => a.recorded_at - b.recorded_at);
  const sid = laps[0].session_id;
  // laps back to back in clock time (the mock drives them in a moment), then a two-minute stop before lap 4 (pits)
  let at = 1_800_000_000_000;
  laps.forEach((l, k) => { at += l.lap_time_ms + (k === 3 ? 120000 : 0); db.raw.prepare('UPDATE laps SET recorded_at = ? WHERE id = ?').run(at, l.id); });
  db.setLapSetups([laps[0].id, laps[1].id, laps[2].id], { name: 'Quali', match: 'exact' });
  db.setLapSetups([laps[3].id, laps[4].id], { name: 'Race', match: 'exact' });
  const t = timeline.build(sid);
  assert.equal(t.laps.length, 5);
  for (const l of t.laps) assert.ok(l.end - l.start === l.ms);
  const big = t.gaps.filter((g) => !g.first);
  assert.equal(big.length, 1);
  assert.equal(big[0].ms, 120000);
  assert.deepEqual(t.setups.map((s) => s.name), ['Quali', 'Race']);
  assert.equal(t.laps.filter((l) => l.sessionBest).length, 1);
  assert.ok(t.car && t.car.length >= 1, 'tyre and brake data per lap from the mock car');
  assert.throws(() => timeline.build(99999), /not found/);
});
