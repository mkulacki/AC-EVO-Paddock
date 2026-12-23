import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { isolate } from './helpers.js';
isolate('carshape');
const { readShape } = await import('../src/carshape.js');
const { renderTop } = await import('../src/cartop.js');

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

test('car from above: the highest surface wins, paint and glass apart, decals left out, an open cockpit is dark', () => {
  const varint = (f, v) => Buffer.concat([len(f * 8), len(v)]);
  const quad = (x0, x1, z0, z1, y) => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];
  // paint all round a hole in the middle, a window above the front, a decal over everything
  const quads = [quad(-1, 1, -2, -0.5, 1), quad(-1, 1, 0.5, 2, 1), quad(-1, -0.5, -0.5, 0.5, 1), quad(0.5, 1, -0.5, 0.5, 1), quad(-0.5, 0.5, 1, 1.5, 2), quad(-1, 1, -2, 2, 3)];
  const tris = Buffer.concat(quads.flatMap((_, q) => [0, 1, 2, 0, 2, 3].map((i) => len(q * 4 + i))));
  const mat = (name, from, n) => field(4, Buffer.concat([field(1, field(1, Buffer.from(`a\\${name}.material`))), varint(2, from), varint(3, n)]));
  const up = points(quads.flat().map(() => [0, 1, 0]));
  const png = renderTop(field(5, Buffer.concat([mat('EXT_Skin', 0, 24), mat('EXT_Windows', 24, 6), mat('EXT_Decals', 30, 6), field(5, points(quads.flat())), field(6, up), field(11, tris)])), { tail: -2, length: 4, width: 2 });
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20) / 2;
  assert.deepEqual([w, h], [256, 128]);
  const at = png.indexOf('IDAT'), raw = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)));
  const px = (layer, z, x) => [...raw.subarray((layer * h + Math.floor((x + 1) * 64)) * (w * 4 + 1) + 1 + Math.floor((z + 2) * 64) * 4).subarray(0, 4)];
  assert.ok(px(1, -1.2, 0)[0] > 150 && px(1, -1.2, 0)[3] === 255 && px(0, -1.2, 0)[3] === 0, 'paint');
  assert.ok(px(0, 1.25, 0)[3] === 255 && px(0, 1.25, 0)[0] < 120 && px(1, 1.25, 0)[3] === 0, 'glass over paint');
  assert.ok(px(0, 0, 0)[3] === 255 && px(0, 0, 0)[0] < 30, 'cockpit');
});
