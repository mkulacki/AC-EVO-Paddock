import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isolate } from './helpers.js';
isolate('carshape');
const { readShape } = await import('../src/carshape.js');

const len = (n) => { const o = []; do { o.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0)); n = Math.floor(n / 128); } while (n); return Buffer.from(o); };
const field = (f, body) => Buffer.concat([len(f * 8 + 2), len(body.length), body]);
const num = (f, v) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return Buffer.concat([len(f * 8 + 5), b]); };
const points = (a) => { const b = Buffer.alloc(a.length * 12); a.forEach((p, i) => p.forEach((v, k) => b.writeFloatLE(v, i * 12 + k * 4))); return b; };

test('car shape: wheelbase, wheel spacing, outline and cabin; a rear wing is not the cabin', () => {
  const car = field(2, Buffer.concat([num(2, 2.6), num(52, 1.6), num(53, 1.5)]));
  const pts = [];
  for (let z = -2.2; z <= 2.3001; z += 0.05) {
    pts.push([z > 1.9 ? 0.6 : 0.9, 0.5, z], [z > 1.9 ? -0.6 : -0.9, 0.2, z]); // the nose is narrower
    if (z > -0.8 && z < 0.6) pts.push([0.55, 1.3, z]);
    if (z < -2) pts.push([0.8, 1.25, z]); // the wing
  }
  const s = readShape(car, field(5, field(5, points(pts))));
  assert.deepEqual([s.wheelbase, s.front, s.rear], [2.6, 1.6, 1.5]);
  assert.ok(Math.abs(s.length - 4.5) < 0.06 && Math.abs(s.width - 1.8) < 0.01);
  assert.ok(s.half[2] > 0.85 && s.half.at(-1) < 0.65, 'tail first, nose last');
  assert.ok(s.cabin.from > 10 && s.cabin.half.length < 20);
  assert.equal(readShape(field(2, num(2, 90)), field(5, field(5, points(pts)))), null, 'not a car');
});
