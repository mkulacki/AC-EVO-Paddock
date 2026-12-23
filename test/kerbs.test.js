import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kerbStrips } from '../src/kerbs.js';

const tag = (f, wt) => Buffer.from([f * 8 + wt]);
const len = (n) => { const o = []; do { o.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0)); n >>= 7; } while (n); return Buffer.from(o); };
const field = (f, body) => Buffer.concat([tag(f, 2), len(body.length), body]);
const floats = (a) => { const b = Buffer.alloc(a.length * 4); a.forEach((v, i) => b.writeFloatLE(v, i * 4)); return b; };
// one flat rectangle as two triangles
const mesh = (x0, x1, z0, z1) => field(5, Buffer.concat([field(5, floats([x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1])), field(11, Buffer.from([0, 1, 2, 0, 2, 3]))]));

test('kerbs: the strip at the edge of the road is found on its side; other things are left out', () => {
  // a straight road along x: 300 m long, a point every 3 m, 10 m wide; left = z +5
  const line = (z) => ({ x: Array.from({ length: 101 }, (_, i) => i * 3), z: new Array(101).fill(z) });
  const files = {
    't\\a\\kerb_1.mesh': mesh(60, 90, 5, 6.5),       // left kerb, 30 m long, 1.5 m wide
    't\\a\\kerb_far.mesh': mesh(60, 90, 40, 42),     // another road's
    't\\a\\kerb_drain_1.mesh': mesh(120, 150, -6, -5),
    't\\a\\wall.mesh': mesh(180, 200, 5, 6),
    't\\a\\curb_broken.mesh': Buffer.from([0x2a, 0xff]),
  };
  const err = console.error; console.error = () => {};
  let s;
  try { s = kerbStrips({ list: (d) => Object.keys(files).filter((k) => k.startsWith(d)), read: (k) => files[k] }, 't\\a\\', { left: line(5), right: line(-5), centre: line(0) }); } finally { console.error = err; }
  assert.equal(s.length, 1);
  assert.ok(Math.abs(s[0].in.x[0] - 60) <= 3 && Math.abs(s[0].in.x.at(-1) - 90) <= 3);
  assert.ok(s[0].in.z.every((z) => Math.abs(z - 5) < 0.3) && s[0].out.z.every((z) => Math.abs(z - 6.5) < 0.3));
});
