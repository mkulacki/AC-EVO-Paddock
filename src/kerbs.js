// The kerbs of a layout, from the 3D models in AC EVO's own track files (content.kspkg, <track>\...\*kerb*.mesh).
// A mesh is protobuf: f5 = parts, each with f5 = points (float x, y, z in the track's world coordinates) and
// f11 = triangles (varint point numbers). Only the stretch at the edge of this layout's road is kept.
import { fields, sub } from './pb.js';

const NAME = /kerb|curb|rumble/;
const NOT = /drain|border|board|station|bridge|collider|asph|paint/; // named after a kerb, but something else
const INSIDE = 3, OUTSIDE = 4; // metres from the road's edge that still belong to it
const CELL = 25;               // metres, for finding the nearest point of the road

const varints = (b, it) => {
  const out = [];
  for (let p = it.s; p < it.e;) { let v = 0, s = 0, x; do { x = b[p++]; v += (x & 0x7f) * 2 ** s; s += 7; } while (x & 0x80 && p < it.e); out.push(v); }
  return out;
};

/** Calls each(x, z) for points at most 1 m apart along every triangle side of a mesh. */
function eachPoint(b, each) {
  for (const part of fields(b)) {
    if (part.f !== 5 || part.wt !== 2) continue;
    const fs = sub(b, part), pos = fs.find((x) => x.f === 5 && x.wt === 2), tri = fs.find((x) => x.f === 11 && x.wt === 2);
    if (!pos) continue;
    const n = Math.floor((pos.e - pos.s) / 12), X = (i) => b.readFloatLE(pos.s + i * 12), Z = (i) => b.readFloatLE(pos.s + i * 12 + 8);
    const T = tri ? varints(b, tri) : [];
    for (let i = 0; i < n; i++) each(X(i), Z(i));
    for (let i = 0; i + 2 < T.length; i += 3) for (const [p, q] of [[T[i], T[i + 1]], [T[i + 1], T[i + 2]], [T[i + 2], T[i]]]) {
      if (p >= n || q >= n) continue;
      const x = X(p), z = Z(p), dx = X(q) - x, dz = Z(q) - z, len = Math.hypot(dx, dz);
      if (len > 60) continue; // no kerb has a side this long
      for (let k = 1; k < len; k++) each(x + (dx * k) / len, z + (dz * k) / len);
    }
  }
}

/**
 * p: the archive ({list, read}); dir: the track's folder; road: {left, right, centre} ({x, z} each, same length).
 * -> [{in: {x, z}, out: {x, z}}]: strips along the road, their side nearest the road and the far side.
 */
export function kerbStrips(p, dir, { left, right, centre }) {
  const n = centre.x.length, cells = new Map(), key = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  for (let i = 0; i < n; i++) { const k = key(centre.x[i], centre.z[i]); if (cells.has(k)) cells.get(k).push(i); else cells.set(k, [i]); }
  // per side and place along the road: how far from the middle of the road the kerb starts and ends
  const sides = [left, right].map((e) => ({ e, from: new Array(n).fill(null), to: new Array(n).fill(null) }));
  for (const name of p.list(dir)) {
    const base = name.slice(name.lastIndexOf('\\') + 1);
    if (!base.endsWith('.mesh') || !NAME.test(base) || NOT.test(base)) continue;
    try {
      eachPoint(p.read(name), (x, z) => {
        let best = -1, bd = Infinity;
        const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
        for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (const i of cells.get(`${cx + a},${cz + c}`) || []) {
          const d = (centre.x[i] - x) ** 2 + (centre.z[i] - z) ** 2;
          if (d < bd) { bd = d; best = i; }
        }
        if (best < 0) return;
        const d = Math.sqrt(bd), ux = left.x[best] - centre.x[best], uz = left.z[best] - centre.z[best];
        const s = sides[(x - centre.x[best]) * ux + (z - centre.z[best]) * uz >= 0 ? 0 : 1];
        const edge = Math.hypot(s.e.x[best] - centre.x[best], s.e.z[best] - centre.z[best]);
        if (d < edge - INSIDE || d > edge + OUTSIDE) return;
        if (s.from[best] == null || d < s.from[best]) s.from[best] = d;
        if (s.to[best] == null || d > s.to[best]) s.to[best] = d;
      });
    } catch (e) { console.error(`[tracks] kerb ${base} not read: ${e.message}`); }
  }
  const strips = [], r2 = (v) => Math.round(v * 100) / 100;
  for (const { e, from, to } of sides) {
    for (let i = 1; i < n - 1; i++) if (from[i] == null && from[i - 1] != null && from[i + 1] != null) { from[i] = (from[i - 1] + from[i + 1]) / 2; to[i] = (to[i - 1] + to[i + 1]) / 2; }
    const at = (i, d) => { const dx = e.x[i] - centre.x[i], dz = e.z[i] - centre.z[i], l = Math.hypot(dx, dz) || 1; return [r2(centre.x[i] + (dx / l) * d), r2(centre.z[i] + (dz / l) * d)]; };
    let cur = null;
    for (let i = 0; i < n; i++) {
      if (from[i] == null || to[i] - from[i] < 0.1) { cur = null; continue; }
      if (!cur) strips.push(cur = { in: { x: [], z: [] }, out: { x: [], z: [] } });
      for (const [line, d] of [[cur.in, from[i]], [cur.out, to[i]]]) { const [x, z] = at(i, d); line.x.push(x); line.z.push(z); }
    }
  }
  return strips.filter((s) => s.in.x.length > 1);
}
