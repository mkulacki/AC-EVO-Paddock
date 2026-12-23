// A car seen from above, in metres, from AC EVO's own files (content.kspkg or a mod's pack):
//   data\*.car          f2 = chassis {f2 wheelbase, f52 / f53 distance between the front / rear wheels};
//                       no f53 = a single wheel in the middle of the back
//   *_exterior.mesh     the body: f5 = parts, each with f5 = points (float x to the side, y up, z to the front)
// The body's origin is halfway between the axles. Read once per car, then kept in data\carcache.
import fs from 'node:fs';
import path from 'node:path';
import { fields, sub, one, num } from './pb.js';
import { DATA_DIR } from './db.js';
import { match, packOf, picture } from './cars.js';

const VERSION = 2, SLICES = 48;
const CACHE = path.join(DATA_DIR, 'carcache');
const r3 = (v) => Math.round(v * 1000) / 1000;

/** car: the file bytes of data\*.car; body: those of *_exterior.mesh. -> the shape, or null when they do not fit a car. */
export function readShape(car, body) {
  const ch = one(fields(car), 2), c = ch && sub(car, ch);
  const wheelbase = c && num(c, 2), front = c && num(c, 52), rear = c && num(c, 53);
  const ok = (v, lo, hi) => typeof v === 'number' && v > lo && v < hi;
  if (!ok(wheelbase, 1.4, 5) || !ok(front, 0.8, 2.5)) return null;
  const pts = []; // every part's points
  let z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const part of fields(body)) {
    if (part.f !== 5 || part.wt !== 2) continue;
    const pos = one(sub(body, part), 5);
    if (!pos || pos.wt !== 2) continue;
    pts.push(pos);
    for (let o = pos.s; o + 12 <= pos.e; o += 12) {
      const y = body.readFloatLE(o + 4), z = body.readFloatLE(o + 8);
      if (z < z0) z0 = z; if (z > z1) z1 = z; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  const length = z1 - z0;
  if (!ok(length, 2, 8)) return null;
  // half the width in each slice from tail to nose; the same for the cabin (what is above 70 % of the height)
  const half = new Array(SLICES).fill(0), cab = new Array(SLICES).fill(0), high = y0 + (y1 - y0) * 0.7;
  for (const pos of pts) for (let o = pos.s; o + 12 <= pos.e; o += 12) {
    const x = Math.abs(body.readFloatLE(o)), i = Math.min(SLICES - 1, Math.floor(((body.readFloatLE(o + 8) - z0) / length) * SLICES));
    if (x > half[i]) half[i] = x;
    if (x > cab[i] && body.readFloatLE(o + 4) > high) cab[i] = x;
  }
  for (let i = 1; i < SLICES - 1; i++) if (!half[i]) half[i] = (half[i - 1] + half[i + 1]) / 2;
  // the cabin is the stretch around the middle of the car: a rear wing is high too, but apart from it
  const mid = Math.round((-z0 / length) * SLICES);
  let a = -1;
  for (let k = 0; k < SLICES / 4 && a < 0; k++) a = cab[mid - k] ? mid - k : cab[mid + k] ? mid + k : -1;
  let b = a;
  if (a >= 0) { while (a > 0 && cab[a - 1]) a--; while (b < SLICES - 1 && cab[b + 1]) b++; }
  return { length: r3(length), width: r3(2 * Math.max(...half)), tail: r3(z0), wheelbase: r3(wheelbase), front: r3(front), rear: r3(ok(rear, 0, 2.5) ? rear : 0),
    half: half.map(r3), cabin: a < 0 ? null : { from: a, half: cab.slice(a, b + 1).map(r3) } };
}

const bodyFile = (p, car) => p.list(`content\\cars\\${car.id}\\`).find((n) => n.endsWith('_exterior.mesh'));
const keyOf = (p, car) => `${car.id.replace(/[^\w-]+/g, '_')}-${p.stamp}`;

/** The picture of a car from above (cartop.js), by the name laps carry. -> Promise<png file | null> */
export async function topOf(display) {
  const shape = shapeOf(display);
  if (!shape) return null;
  const car = match(display), p = packOf(car);
  return picture(path.join(CACHE, `top-v1-${keyOf(p, car)}.png`), () => ({ data: p.read(bodyFile(p, car)), shape }));
}

const known = new Map(); // car id + archive -> shape | null
/** The shape of a car by the name laps carry, or null (unknown car, or its files say too little). */
export function shapeOf(display) {
  try {
    const car = match(display), p = car && packOf(car);
    if (!p) return null;
    p.load();
    const key = keyOf(p, car);
    if (known.has(key)) return known.get(key);
    const file = path.join(CACHE, `shape-v${VERSION}-${key}.json`);
    let s = null;
    try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {
      const all = p.list(`content\\cars\\${car.id}\\`);
      const data = all.filter((n) => /\\data\\[^\\]+\.car$/.test(n)).sort((x, y) => /test/.test(x) - /test/.test(y))[0], body = bodyFile(p, car);
      s = data && body ? readShape(p.read(data), p.read(body)) : null;
      fs.mkdirSync(CACHE, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(s));
    }
    known.set(key, s);
    return s;
  } catch (e) { console.error(`[cars] shape of ${display}: ${e.message}`); return null; }
}
