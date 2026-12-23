// A picture of a car from straight above, drawn from its 3D body (<car>\...\*_exterior.mesh; format in carshape.js).
// f5 parts are the same body in less and less detail: the first is used. In a part: f5 points, f6 normals, f11
// triangles, f4 = materials {f1 name + file, f2 first triangle number, f3 how many numbers}.
// The PNG holds two pictures, one above the other: glass, lights and trim in their own colours, and the paintwork in
// greys, which the page tints with the lap's colour.
import { fields, sub, one, num } from './pb.js';
import { encodePNG } from './bc7.js';

export const PX_M = 64;  // pixels per metre in the picture
const FINE = 3;          // drawn this many times larger, then averaged: smooth edges

/** What a material looks like: [paint?, r, g, b, shine], or null = not drawn. */
function look(name) {
  if (/decal|shadow|blanking|masking/.test(name)) return null;
  if (/skin|bodypaint/.test(name)) return [true, 235, 235, 235, 0.35];
  if (/light/.test(name)) return [false, 200, 208, 216, 0.5];
  if (/window|glass/.test(name)) return [false, 24, 31, 40, 0.75];
  if (/chrome|alu|mirror|disc/.test(name)) return [false, 150, 156, 164, 0.5];
  return [false, 34, 36, 40, 0.2]; // plastic, rubber, carbon, grids, engine
}

function numbers(b, it) {
  const out = new Uint32Array(it.e - it.s);
  let n = 0;
  for (let p = it.s; p < it.e;) { let v = 0, s = 0, x; do { x = b[p++]; v += (x & 0x7f) * 2 ** s; s += 7; } while (x & 0x80 && p < it.e); out[n++] = v; }
  return out.subarray(0, n);
}

/** body: the mesh's bytes; shape: {tail, length, width} in metres. The nose points right. -> PNG */
export function renderTop(body, { tail, length, width }) {
  const w = Math.ceil(length * PX_M), h = Math.ceil(width * PX_M), W = w * FINE, H = h * FINE, k = PX_M * FINE;
  const deep = new Float32Array(W * H).fill(-Infinity), rgb = new Uint8Array(W * H * 3), kind = new Uint8Array(W * H); // 0 nothing, 1 trim, 2 paint
  const part = one(fields(body), 5), fs = sub(body, part), pos = one(fs, 5), nor = one(fs, 6), T = numbers(body, one(fs, 11));
  const count = Math.floor((pos.e - pos.s) / 12), P = (i, a) => body.readFloatLE(pos.s + i * 12 + a * 4), N = (i, a) => (nor ? body.readFloatLE(nor.s + i * 12 + a * 4) : a === 1 ? 1 : 0);
  for (const g of fs.filter((x) => x.f === 4 && x.wt === 2)) {
    const m = sub(body, g), ref = one(m, 1), name = ref ? body.toString('latin1', ref.s, ref.e).toLowerCase() : '';
    const file = /([^\\]+)\.material/.exec(name)?.[1] ?? name, L = look(file);
    if (!L) continue;
    const from = num(m, 2, 0), to = Math.min(T.length, from + num(m, 3, T.length));
    for (let t = from; t + 2 < to; t += 3) {
      const a = T[t], b = T[t + 1], c = T[t + 2];
      if (a >= count || b >= count || c >= count) continue;
      const x0 = (P(a, 2) - tail) * k, y0 = (P(a, 0) + width / 2) * k, x1 = (P(b, 2) - tail) * k, y1 = (P(b, 0) + width / 2) * k, x2 = (P(c, 2) - tail) * k, y2 = (P(c, 0) + width / 2) * k;
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (!area) continue;
      const h0 = P(a, 1), h1 = P(b, 1), h2 = P(c, 1);
      const xa = Math.max(0, Math.floor(Math.min(x0, x1, x2))), xb = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2))), ya = Math.max(0, Math.floor(Math.min(y0, y1, y2))), yb = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
        const u = ((x1 - x - 0.5) * (y2 - y - 0.5) - (x2 - x - 0.5) * (y1 - y - 0.5)) / area, v = ((x2 - x - 0.5) * (y0 - y - 0.5) - (x0 - x - 0.5) * (y2 - y - 0.5)) / area, q = 1 - u - v;
        if (u < 0 || v < 0 || q < 0) continue;
        const i = y * W + x, d = u * h0 + v * h1 + q * h2;
        if (d <= deep[i]) continue;
        deep[i] = d;
        let nx = u * N(a, 0) + v * N(b, 0) + q * N(c, 0), ny = Math.abs(u * N(a, 1) + v * N(b, 1) + q * N(c, 1)), nz = u * N(a, 2) + v * N(b, 2) + q * N(c, 2);
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        // light from above, a little from the front left; surfaces that fall away get dark, which draws the body's lines
        const lit = Math.max(0, ny * 0.86 + nz * 0.36 - nx * 0.36), shine = Math.max(0, ny * 0.93 + nz * 0.26 - nx * 0.26) ** 40 * L[4] * 90, f = 0.22 + 0.78 * lit * lit;
        kind[i] = L[0] ? 2 : 1;
        for (let j = 0; j < 3; j++) rgb[i * 3 + j] = Math.min(255, L[1 + j] * f + shine);
      }
    }
  }
  // what can be seen through but is closed in by the car (an open cockpit) is dark inside, not road
  const open = new Uint8Array(W * H), todo = [];
  const visit = (i) => { if (!kind[i] && !open[i]) { open[i] = 1; todo.push(i); } };
  for (let x = 0; x < W; x++) { visit(x); visit((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { visit(y * W); visit(y * W + W - 1); }
  while (todo.length) { const i = todo.pop(), x = i % W; if (x) visit(i - 1); if (x < W - 1) visit(i + 1); if (i >= W) visit(i - W); if (i < W * (H - 1)) visit(i + W); }
  for (let i = 0; i < W * H; i++) if (!kind[i] && !open[i]) { kind[i] = 1; rgb.fill(20, i * 3, i * 3 + 3); }
  // edges between heights (roof and window lines, wings) a little darker, then averaged down into the two pictures
  const out = Buffer.alloc(w * h * 2 * 4), full = FINE * FINE;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (const want of [1, 2]) {
    let n = 0, r = 0, g = 0, b = 0;
    for (let sy = 0; sy < FINE; sy++) for (let sx = 0; sx < FINE; sx++) {
      const X = x * FINE + sx, Y = y * FINE + sy, i = Y * W + X;
      if (kind[i] !== want) continue;
      let e = 1;
      for (const j of [X > 1 ? i - 2 : i, X < W - 2 ? i + 2 : i, Y > 1 ? i - 2 * W : i, Y < H - 2 ? i + 2 * W : i]) if (deep[j] - deep[i] > 0.05) e = 0.55; // in the shade of something higher
      n++; r += rgb[i * 3] * e; g += rgb[i * 3 + 1] * e; b += rgb[i * 3 + 2] * e;
    }
    if (!n) continue;
    const o = ((want === 2 ? h : 0) + y) * w * 4 + x * 4;
    out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = Math.round((n / full) * 255);
  }
  return encodePNG(out, w, h * 2);
}
