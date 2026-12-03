// TL5: grip envelope, grip use, shift points and track width (src/capability.js) on synthetic laps with known answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isolate, seedRandom, near } from './helpers.js';

isolate('tl5');
seedRandom(3);
const cap = await import('../src/capability.js');
const { seedLaps } = await import('../src/mock.js');

// a trace: n samples, every channel from functions of the index
function trace(n, f, step = 2) {
  const R = { n, step, L: n * step, d: [], t: [], spd: [], thr: [], brk: [], str: [], gear: [], rpm: [], x: [], z: [] };
  const glat = [], glon = [];
  for (let i = 0; i < n; i++) { const s = f(i); R.d.push(i * step); R.t.push(i * 20); for (const k of ['spd', 'thr', 'brk', 'str', 'gear', 'rpm', 'x', 'z']) R[k].push(s[k] ?? 0); glat.push(s.glat ?? 0); glon.push(s.glon ?? 0); }
  return { R, glat, glon, meta: { id: 1, track: 't', layout: 'l' } };
}

test('envelope: the 98th percentile per speed band and direction; envAt interpolates and borrows nearby bands', () => {
  // cornering at 100 km/h between 0.5 and 1.5 g, braking at 150 km/h up to 2.0 g
  const tr = trace(4000, (i) => (i < 2000 ? { spd: 100, glat: 0.5 + (i % 100) / 100 } : { spd: 150, glon: -(0.5 + 1.5 * ((i % 100) / 100)) }));
  const env = cap.buildEnvelope([tr]);
  const b100 = env.bands.find((b) => b.kmh === 110), b150 = env.bands.find((b) => b.kmh === 150);
  assert.ok(near(b100.dirs[3].g, 1.47, 0.03), JSON.stringify(b100.dirs[3]));
  assert.ok(near(b150.dirs[0].g, 1.97, 0.04), JSON.stringify(b150.dirs[0]));
  assert.equal(b100.dirs[0].g, null, 'no braking samples at 100');
  assert.ok(near(cap.envAt(env, 120, 0), 1.47, 0.03), 'borrowed from the nearest band within 40 km/h');
  assert.equal(cap.envAt(env, 250, 0), null, 'too far from any band');
  // grip use: a pass at 1.0 g uses about 68 % of it
  const pass = trace(200, () => ({ spd: 100, glat: 1.0, str: 0.5 }));
  const g = cap.passGrip(pass, { a: 0, b: 199, apexIdx: 100 }, env);
  assert.ok(near(g.mid, 1.0 / 1.47, 0.03), JSON.stringify(g));
});

test('shift points: where the next gear pulls harder, what the driver does, and the rough cost', () => {
  // gear 1: a = 1.0 - v/100 g; gear 2: a = 0.6 - v/250 g: they cross at 66.7 km/h. The driver shifts at 90 km/h.
  const laps = [0, 1, 2].map(() => trace(3000, (i) => {
    const v = 30 + (i % 1000) * 0.08; // 30 … 110 km/h, three runs a lap
    if (i % 1000 < 750) return { spd: v, gear: 1, thr: 1, glon: 1.0 - v / 100, rpm: 3000 + v * 60 };
    return { spd: v - 40, gear: 2, thr: 1, glon: 0.6 - (v - 40) / 250, rpm: 2500 + v * 40 };
  }, 1));
  // the gear-2 samples at the same speeds (so both curves exist where they cross)
  laps.push(trace(2000, (i) => { const v = 30 + i * 0.04; return { spd: v, gear: 2, thr: 1, glon: 0.6 - v / 250, rpm: 2500 + v * 40 }; }, 1));
  const sp = cap.shiftPoints(laps);
  const p = sp.pairs.find((x) => x.from === 1);
  assert.ok(p, JSON.stringify(sp.pairs));
  assert.ok(Math.abs(p.bestKmh - 66.7) <= 1.5, `best ${p.bestKmh}`);
  assert.ok(p.yourKmh > 85 && p.yourKmh < 95, `you ${p.yourKmh}`);
  assert.ok(p.lossMs > 0, `loss ${p.lossMs}`);
});

test('track width: outside edge at turn-in and exit, inside at the apex, minus half the car', () => {
  // straight edges at z = +5 (left) and z = -5 (right); the car runs at z = 3 at the apex, z = -2 at turn-in and exit
  const model = { left: { x: [0, 1000], z: [5, 5] }, right: { x: [0, 1000], z: [-5, -5] } };
  const tr = trace(500, (i) => ({ spd: i === 250 ? 60 : 100, x: i * 2, z: Math.abs(i - 250) < 30 ? 3 : -2, str: Math.abs(i - 250) < 40 ? 0.5 : 0 }));
  const w = cap.passWidth(tr.R, { a: 150, b: 350, apexIdx: 250 }, model, 1.0);
  assert.equal(w.apex, 1); // 5 - 3 - 1
  assert.equal(w.turnIn, 2); // turn-in (where steering starts) at z = -2: outside = right edge, 3 m, minus 1
  assert.equal(w.exit, 2);
});

test('the page view on mock laps: envelope, grip per corner, shift table; no track model = no width', async () => {
  await seedLaps(6);
  const v = await cap.view({ track: 'mock_ring', layout: 'gp', car: 'mock_gt3' });
  assert.ok(v.laps >= 5);
  assert.ok(v.envelope.bands.some((b) => b.dirs.some((d) => d.g != null)));
  assert.ok(v.grip.length >= 5);
  assert.equal(v.width, null);
  assert.ok(Array.isArray(v.shift.pairs));
});

test('real-data fix: a short neutral during the shift (3 → 0 → 4) is one upshift; the throttle cut does not hide it', () => {
  const gears = [...Array(50).fill(3), 0, 0, 0, ...Array(50).fill(4)];
  const tr = trace(gears.length, (i) => ({ gear: gears[i], spd: 100 + i, rpm: gears[i] === 3 ? 7000 + i * 10 : 5500, thr: i >= 48 && i <= 54 ? 0.2 : 1 }), 1);
  const s = cap.upshifts([tr]);
  assert.equal(s.length, 1);
  assert.deepEqual([s[0].from, s[0].to, s[0].kmh, s[0].rpm], [3, 4, 149, 7490]);
  // a downshift through neutral is not an upshift; a long neutral (stopped in the pits) is not a shift
  const down = trace(60, (i) => ({ gear: i < 30 ? 4 : i < 32 ? 0 : 3, spd: 100, thr: 1 }), 1);
  const long = trace(80, (i) => ({ gear: i < 20 ? 2 : i < 60 ? 0 : 3, spd: 100, thr: 1 }), 1);
  assert.equal(cap.upshifts([down, long]).length, 0);
});
