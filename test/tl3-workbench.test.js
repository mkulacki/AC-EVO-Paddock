// TL3/TL4 workbench: the formula language (public/mathchan.js), the lap data (src/workbench.js) and the saved sheets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isolate, seedRandom } from './helpers.js';

isolate('tl3');
seedRandom(5);
const mc = await import('../public/mathchan.js');
const db = await import('../src/db.js');
const wb = await import('../src/workbench.js');
const { seedLaps } = await import('../src/mock.js');

const env = (chs, t) => ({ n: t.length, t, get: (id) => chs[id] });

test('formulas: arithmetic, precedence, comparisons, functions, ternary', () => {
  const t = [0, 1, 2, 3, 4];
  const chs = { a: [1, 2, 3, 4, 5], b: [5, 4, 3, 2, 1] };
  const run = (s) => mc.evaluate(mc.compile(s, (x) => x in chs).ast, env(chs, t));
  assert.deepEqual(run('a + b * 2'), [11, 10, 9, 8, 7]);
  assert.deepEqual(run('(a + b) * 2'), [12, 12, 12, 12, 12]);
  assert.deepEqual(run('-a ^ 2'), [-1, -4, -9, -16, -25]);
  assert.deepEqual(run('a > b'), [0, 0, 0, 1, 1]);
  assert.deepEqual(run('a > 2 && b > 1'), [0, 0, 1, 1, 0]);
  assert.deepEqual(run('a > 3 ? a : 0'), [0, 0, 0, 4, 5]);
  assert.deepEqual(run('max(a, b)'), [5, 4, 3, 4, 5]);
  assert.deepEqual(run('clamp(a, 2, 4)'), [2, 2, 3, 4, 4]);
  assert.deepEqual(run('d(a * 2)'), [2, 2, 2, 2, 2]);
  assert.deepEqual(run('integral(1)'), [0, 1, 2, 3, 4]);
  assert.deepEqual(run('lag(a, 1)').map((v) => (Number.isNaN(v) ? null : v)), [null, 1, 2, 3, 4]);
  assert.deepEqual(run('smooth(a, 1)'), [1.5, 2, 3, 4, 4.5]);
  assert.ok(run('a / 0').every(Number.isNaN));
  assert.ok(Math.abs(run('pi')[0] - Math.PI) < 1e-12);
});

test('formulas: errors point at the problem; no eval, no unknown names', () => {
  const k = (x) => x === 'spd';
  const bad = [['', /Empty/], ['spd +', /ends too early/], ['spd ++ ', /ends too early/], ['foo', /Unknown channel "foo"/], ['spd)', /Unexpected/], ['sqrt(1, 2)', /takes 1 argument/],
    ['constructor', /Unknown channel/], ['process.exit()', /Not a number|Unexpected|Unknown/], ['spd $ 2', /Unexpected "\$"/], ['nope(1)', /Unknown function/], ['x'.repeat(500), /At most/]];
  for (const [s, re] of bad) assert.throws(() => mc.compile(s, k), re, s);
  try { mc.compile('spd + * 2', k); } catch (e) { assert.equal(e.pos, 6); }
  // fuzz: random strings never throw anything but a FormulaError, and evaluating what compiles never throws
  const chars = 'spd0123456789+-*/^()<>=!&|?:,. abcdgilmnorstx';
  for (let i = 0; i < 2000; i++) {
    const s = Array.from({ length: 1 + Math.floor(Math.random() * 14) }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    let c = null;
    try { c = mc.compile(s, k); } catch (e) { assert.ok(e instanceof mc.FormulaError, `${s}: ${e.message}`); }
    if (c) assert.equal(mc.evaluate(c.ast, { n: 3, t: [0, 1, 2], get: () => [1, 2, 3] }).length, 3);
  }
});

test('math channels: ordered by use; a loop is an error', () => {
  const known = (x) => x === 'spd';
  const r = mc.order([{ id: 'b', expr: 'a * 2' }, { id: 'a', expr: 'spd + 1' }, { id: 'x', expr: 'y' }, { id: 'y', expr: 'x' }, { id: 'bad', expr: 'spd +' }], known);
  assert.deepEqual(r.list.map((m) => m.id), ['a', 'b']);
  assert.ok(r.errors.has('x') && r.errors.has('y') && r.errors.has('bad'));
});

test('lap data: laps on one distance grid with worked-out G, car data and provenance; other tracks left out', async () => {
  await seedLaps(3);
  const ids = db.listLaps().map((l) => l.id);
  const d = wb.lapData(ids);
  assert.equal(d.laps.length, 3);
  for (const l of d.laps) { assert.equal(l.trace.spd.length, d.grid.n); assert.equal(l.trace.glatC.length, d.grid.n); assert.ok(l.car?.d.length > 10); assert.ok(l.car.tc0.length === l.car.d.length); }
  assert.equal(d.catalog.find((c) => c.id === 'glatC').status, 'calculated');
  assert.equal(d.catalog.find((c) => c.id === 'spd').status, 'verified');
  assert.ok(d.available.length >= 3);
  assert.throws(() => wb.lapData([]), /Pick a lap/);
  assert.throws(() => wb.lapData([987654]), /not found/);
  assert.equal(wb.lapData([...ids, 99999]).notes.length, 1);
});

test('sheets and math channels: saved as far as valid, built-in names kept, file in data', () => {
  const v = wb.save({ sheets: [{ name: 'Overview', panels: [{ type: 'line', channels: ['spd'] }] }, { name: 'Mine', panels: [{ type: 'line', channels: ['spd', 'bad id!'], height: 9999 }, { type: 'evil' }, { type: 'scatter', x: 'glatC', y: 'spd' }] }],
    math: [{ id: 'trail', name: 'Trail', expr: 'brk > 10 && abs(str) > 0.05', unit: '' }, { id: 'spd', expr: '1' }, { id: '1bad', expr: '1' }] });
  assert.deepEqual(v.sheets.map((s) => s.name), ['Mine']);
  assert.deepEqual(v.sheets[0].panels.map((p) => p.type), ['line', 'scatter']);
  assert.deepEqual(v.sheets[0].panels[0].channels, ['spd']);
  assert.equal(v.sheets[0].panels[0].height, 400);
  assert.deepEqual(v.math.map((m) => m.id), ['trail']);
  assert.ok(fs.existsSync(wb.FILE));
  const lib = wb.library();
  assert.deepEqual(lib.sheets.slice(0, 4).map((s) => s.name), ['Overview', 'Braking', 'Traction', 'Tyres']);
  assert.equal(lib.sheets.length, 5);
});

test('review fix: math channel names never shadow trace keys or Object.prototype names; the mock frame keeps tc/abs', async () => {
  const v = wb.normalise({ math: ['t', 'x', 'constructor', 'toString', '__proto__', 'ok_name'].map((id) => ({ id, expr: '1' })) });
  assert.deepEqual(v.math.map((m) => m.id), ['ok_name']);
  const { MockSource } = await import('../src/mock.js');
  const f = new MockSource().frame();
  assert.equal(f.tc, 0); assert.equal(f.abs, 0);
});
