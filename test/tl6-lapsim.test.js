// TL6: the lap simulation (src/lapsim.js) against textbook answers, the self-check, and the understeer measure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isolate, near } from './helpers.js';

isolate('tl6');
const sim = await import('../src/lapsim.js');

const circle = (R, n = 2000) => ({ x: Array.from({ length: n }, (_, i) => R * Math.cos((2 * Math.PI * i) / n)), z: Array.from({ length: n }, (_, i) => R * Math.sin((2 * Math.PI * i) / n)) });
const flat = (lat, acc = 0.8, brk = 1.5) => ({ lat: () => lat, acc: () => acc, brk: () => brk });
// an envelope with the same G at every speed band
const envOf = (lat, acc, brk) => ({ bands: [50, 150, 250].map((kmh) => ({ kmh, dirs: [-90, -60, -30, 0, 30, 60, 90].map((deg) => ({ deg, g: deg === 0 ? lat : deg === 90 ? acc : deg === -90 ? brk : (lat + (deg > 0 ? acc : brk)) / 2, n: 100 })) })) });

test('a circle at the grip limit: v = sqrt(μ g R), lap = 2πR / v', () => {
  const R = 100, mu = 1.5;
  const path = sim.pathOf(circle(R));
  const k = sim.curvature(path.x, path.z, sim.STEP);
  assert.ok(near(Math.abs(k[100]), 1 / R, 1e-4), `curvature ${k[100]}`);
  const s = sim.simulate(path, flat(mu), 400);
  const v = Math.sqrt(mu * 9.81 * R);
  assert.ok(near(s.v[150], v, 0.2), `${s.v[150]} vs ${v}`);
  assert.ok(near(s.lapS, (2 * Math.PI * R) / v, 0.1), `${s.lapS}`);
  // a top speed below the cornering limit: the lap is length / top speed
  const capped = sim.simulate(path, flat(mu), 100);
  assert.ok(near(capped.lapS, (2 * Math.PI * R) / (100 / 3.6), 0.1));
});

test('a stadium: braking before the bend and accelerating out of it, within the limits', () => {
  // two 300 m straights joined by 50 m radius half circles
  const x = [], z = [];
  for (let i = 0; i < 300; i++) { x.push(i); z.push(0); }
  for (let i = 0; i < 157; i++) { const a = -Math.PI / 2 + (Math.PI * i) / 157; x.push(300 + 50 * Math.cos(a)); z.push(50 + 50 * Math.sin(a)); }
  for (let i = 0; i < 300; i++) { x.push(300 - i); z.push(100); }
  for (let i = 0; i < 157; i++) { const a = Math.PI / 2 + (Math.PI * i) / 157; x.push(50 * Math.cos(a)); z.push(50 + 50 * Math.sin(a)); }
  const path = sim.pathOf({ x, z });
  const s = sim.simulate(path, flat(1.5, 0.6, 1.2), 300);
  const vBend = Math.sqrt(1.5 * 9.81 * 50);
  assert.ok(Math.min(...s.v) <= vBend * 1.02 && Math.min(...s.v) >= vBend * 0.9, `min ${Math.min(...s.v)} vs ${vBend}`);
  // nowhere faster than braking at 1.2 g into the bend allows, nowhere accelerating harder than 0.6 g
  for (let i = 1; i < s.v.length; i++) {
    const a = (s.v[i] ** 2 - s.v[i - 1] ** 2) / (2 * sim.STEP);
    assert.ok(a <= 0.6 * 9.81 + 0.05 && a >= -1.2 * 9.81 - 0.05, `a ${a} at ${i}`);
  }
});

test('carLimit: a target when the simulation beats your best; "too small" when it does not; none without a line', () => {
  const R = 100, model = { ideal: circle(R) };
  const grid = { n: 315, step: 2, L: 2 * Math.PI * R };
  const corners = [{ name: 'T1', a: 0, b: 150 }, { name: 'T2', a: 150, b: 314 }];
  const env = envOf(1.5, 0.8, 1.5);
  const ok = sim.carLimit({ model, env, grid, corners, bestMs: 20000, vMaxKmh: 300 });
  assert.equal(ok.state, 'ok');
  assert.ok(near(ok.lapMs, 16380, 150), String(ok.lapMs));
  assert.equal(ok.grid.spd.length, grid.n);
  assert.ok(ok.corners.every((c) => c.limitMs > 0));
  assert.equal(sim.carLimit({ model, env, grid, corners, bestMs: 15000, vMaxKmh: 300 }).state, 'conservative');
  assert.equal(sim.carLimit({ model: {}, env, grid, corners, bestMs: 15000, vMaxKmh: 300 }).state, 'none');
  assert.equal(sim.carLimit({ model, env: { bands: [] }, grid, corners, bestMs: 15000, vMaxKmh: 300 }).state, 'none');
});

test('understeer: speed taken out; a hairpin driven in the linear range reads 100 %, past the grip limit more', () => {
  // a car with steer = a·curvature + k·lateralG (a = 3, k = 0.04 per g) at many speeds; at 1.2 g it needs 30 % more
  const A = 3, K = 0.04, R = { n: 0, step: 1, spd: [], str: [] }, glat = [];
  const add = (kmh, ay, extra = 1) => { const v = kmh / 3.6, kappa = (ay * 9.81) / (v * v); R.spd.push(kmh); R.str.push((A * kappa + K * ay) * extra); glat.push(ay); R.n++; };
  for (let i = 0; i < 400; i++) add(50 + (i % 20) * 8, 0.2 + (i % 7) * 0.05);
  add(60, 1.0); add(220, 1.0); add(180, 1.2, 1.3);
  const m = sim.understeerModel([{ R, glat }]);
  assert.ok(m);
  assert.ok(near(m.a, A, 0.01) && near(m.k, K, 0.001), `a ${m.a} k ${m.k}`);
  assert.ok(near(m.at(R, glat, 400), 1, 0.01), 'slow hairpin, linear: 100 %');
  assert.ok(near(m.at(R, glat, 401), 1, 0.01), 'fast corner, linear: 100 % (the old ratio read this as understeer)');
  assert.ok(near(m.at(R, glat, 402), 1.3, 0.01), 'past the limit: 130 %');
  assert.equal(m.at(R, glat, 10), null, 'gentle samples are the baseline, not measured');
});
