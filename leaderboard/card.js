// Draws the pictures shown when a link to the website is posted (Discord, forums): 1200 x 630 PNG, in plain JavaScript,
// because a Worker has no canvas. Text and the logo are outlines (cardart.js), the track is the line of a shared lap.
// Every shape goes through one filler with smooth edges; a pixel is an index into short colour ramps, which keeps the
// drawing and the PNG small and quick (the Workers free plan gives a request about 10 ms of processor time).
import { FONTS, LOGO } from './cardart.js';

const W = 1200, H = 630, STEPS = 15; // smooth-edge steps per ramp
const COLOUR = { bg: [12, 15, 20], panel: [21, 25, 32], ink: [236, 238, 234], muted: [154, 163, 166], cyan: [0, 229, 255], red: [255, 30, 56], grey: [139, 144, 150], road: [50, 58, 69] };

const parsed = new Map(); // outline -> [[command, numbers], ...]: read once per Worker instance
const commands = (d) => { if (!parsed.has(d)) parsed.set(d, [...d.matchAll(/([MLQ])([^MLQZ]*)/g)].map(([, c, s]) => [c, s.match(/-?[\d.]+/g).map(Number)])); return parsed.get(d); };
/** An outline (M, L, Q, Z) as polygons, scaled by k (y by ky) and moved to x, y. */
function flatten(d, x, y, k, ky = k) {
  const out = []; let cur = null, px = 0, py = 0;
  for (const [c, nums] of commands(d)) {
    const a = nums.map((v, i) => (i % 2 ? y + v * ky : x + v * k));
    if (c === 'M') { cur = [a[0], a[1]]; out.push(cur); } else if (c === 'L') cur.push(a[0], a[1]);
    else {
      const n = Math.max(2, Math.min(8, Math.ceil(Math.sqrt(Math.abs(px - 2 * a[0] + a[2]) + Math.abs(py - 2 * a[1] + a[3])))));
      for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; cur.push(u * u * px + 2 * u * t * a[0] + t * t * a[2], u * u * py + 2 * u * t * a[1] + t * t * a[3]); }
    }
    px = a[a.length - 2]; py = a[a.length - 1];
  }
  return out;
}
/** A line of the given width through points [x, y, x, y, ...], as polygons that all turn the same way (so they add up). */
const CIRCLE = Array.from({ length: 24 }, (_, i) => (i % 2 ? Math.sin : Math.cos)(((i >> 1) * Math.PI) / 6)); // x, y of 12 points
function stroke(p, width) {
  const r = width / 2, out = [];
  for (let i = 0; i < p.length; i += 2) {
    out.push(CIRCLE.map((v, k) => p[i + (k % 2)] + r * v));
    if (i + 3 >= p.length) break;
    const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const nx = (-dy / l) * r, ny = (dx / l) * r;
    out.push([p[i] - nx, p[i + 1] - ny, p[i + 2] - nx, p[i + 3] - ny, p[i + 2] + nx, p[i + 3] + ny, p[i] + nx, p[i + 1] + ny]);
  }
  return out;
}

let scratch = null; // the coverage rows, all zero between two fills
function canvas() {
  scratch ??= new Float32Array((W + 2) * H);
  const px = new Uint8Array(W * H), palette = [COLOUR.bg], ramps = new Map();
  /** The first palette index of the ramp from one colour to another (its steps follow). */
  const ramp = (under, over) => {
    const key = `${under}>${over}`;
    if (!ramps.has(key)) {
      const base = palette.length;
      for (let i = 1; i <= STEPS; i++) palette.push(COLOUR[under].map((v, k) => Math.round(v + ((COLOUR[over][k] - v) * i) / STEPS)));
      ramps.set(key, base);
    }
    return ramps.get(key);
  };
  /** Fills polygons that lie on the colour `under`. Exact area coverage per pixel, added up along each row. */
  const fill = (polys, over, under = 'bg') => {
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (const p of polys) for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
    const w = x1 - x0, h = y1 - y0;
    if (w <= 0 || h <= 0) return;
    const row = w + 2, acc = scratch, base = ramp(under, over);
    for (const p of polys) {
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) edge(acc, row, w, h, p[j] - x0, p[j + 1] - y0, p[i] - x0, p[i + 1] - y0);
    }
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let x = 0, a = y * row, o = (y0 + y) * W + x0; x < w; x++, a++, o++) {
        const c = acc[a];
        if (c !== 0) { sum += c; acc[a] = 0; } else if (sum < 1e-4 && sum > -1e-4) continue;
        const v = Math.round(Math.min(1, Math.abs(sum)) * STEPS);
        if (v) { const at = base + v - 1; if (px[o] < base || px[o] >= base + STEPS || px[o] < at) px[o] = at; }
      }
      acc[y * row + w] = acc[y * row + w + 1] = 0;
    }
  };
  return { px, palette, fill };
}
/** Adds one edge to the coverage rows: each pixel gets the change of covered area it causes. */
function edge(acc, row, w, h, ax, ay, bx, by) {
  if (ay === by) return;
  let dir = 1;
  if (ay > by) { dir = -1; [ax, ay, bx, by] = [bx, by, ax, ay]; }
  const slope = (bx - ax) / (by - ay), clip = (v) => Math.max(0, Math.min(w, v));
  let x = ax;
  if (ay < 0) { x -= ay * slope; ay = 0; }
  for (let y = Math.floor(ay), end = Math.min(h, Math.ceil(by)); y < end; y++) {
    const dy = Math.min(y + 1, by) - Math.max(y, ay), next = x + slope * dy, d = dy * dir;
    const l = clip(Math.min(x, next)), r = clip(Math.max(x, next)), li = Math.floor(l), ri = Math.ceil(r), o = y * row;
    if (ri <= li + 1) { const m = (l + r) / 2 - li; acc[o + li] += d * (1 - m); acc[o + li + 1] += d * m; }
    else {
      const s = 1 / (r - l); let before = 0;
      for (let i = li; i < ri; i++) { // the area right of the edge, pixel by pixel
        const from = Math.max(l, i), to = Math.min(r, i + 1), done = (from - l) * s, part = (to - from) * s, area = done + part * (i + 1 - (from + to) / 2);
        acc[o + i] += d * (area - before); before = area;
      }
      acc[o + ri] += d * (1 - before);
    }
    x = next;
  }
}

/** Only characters the fonts have: others lose their accent or go. '' when hardly anything of the text is left. */
export function drawable(s, font = 'text') {
  const g = FONTS[font].glyphs, chars = [...String(s ?? '').replace(/\s+/g, ' ').trim()];
  const out = chars.map((c) => (Object.hasOwn(g, c) ? c : [...c.normalize('NFKD')].filter((x) => Object.hasOwn(g, x)).join('')));
  return out.filter(Boolean).length * 2 > chars.length ? out.join('').trim() : '';
}
const widthOf = (s, f, size) => [...s].reduce((n, c) => n + (f.glyphs[c]?.[0] ?? 0), 0) * (size / f.em);
/** Text at x, on the baseline y; smaller (down to min) and then cut with … when wider than max. Gives back its width. */
function text(cv, s, { x, y, font = 'text', size, max = W, min = size * 0.6, colour = 'ink', right = false }) {
  const f = FONTS[font]; let t = drawable(s, font);
  while (size > min && widthOf(t, f, size) > max) size -= 2;
  if (widthOf(t, f, size) > max) { while (t && widthOf(`${t}…`, f, size) > max) t = t.slice(0, -1).trimEnd(); t += '…'; }
  const k = size / f.em, w = widthOf(t, f, size); let at = right ? x - w : x;
  for (const c of t) { const [adv, d] = f.glyphs[c] ?? [0, '']; if (d) cv.fill(flatten(d, at, y, k, -k), colour); at += adv * k; }
  return w;
}
function logo(cv, x, y, height) {
  const [bx, by, , bh] = LOGO.box, k = height / bh, X = x - bx * k, Y = y - by * k;
  for (const s of LOGO.shapes) {
    if (s.dot) cv.fill(stroke([X + s.dot[0] * k, Y + s.dot[1] * k], 2 * s.dot[2] * k), s.colour);
    else cv.fill(s.width ? stroke(flatten(s.d, X, Y, k)[0], s.width * k) : flatten(s.d, X, Y, k), s.colour, s.colour === 'red' ? 'ink' : 'bg');
  }
}
/** The track in a box: the road, and the line on it in parts [{from, to, colour}] (sample numbers). */
function track(cv, { x, z }, parts, box) {
  const n = x.length; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, x[i]); x1 = Math.max(x1, x[i]); z0 = Math.min(z0, z[i]); z1 = Math.max(z1, z[i]); }
  const k = Math.min(box.w / Math.max(1, x1 - x0), box.h / Math.max(1, z1 - z0)), step = Math.max(1, Math.floor(n / 240));
  const X = (i) => box.x + box.w / 2 + (x[i] - (x0 + x1) / 2) * k, Y = (i) => box.y + box.h / 2 + (z[i] - (z0 + z1) / 2) * k;
  const pts = (from, to) => { const p = []; for (let i = from; i < to; i += step) p.push(X(i), Y(i)); p.push(X(to), Y(to)); return p; };
  cv.fill(stroke([...pts(0, n - 1), X(0), Y(0)], 22), 'road');
  for (const c of new Set(parts.map((p) => p.colour))) cv.fill(parts.filter((p) => p.colour === c).flatMap((p) => stroke(pts(p.from, p.to), 7)), c, 'road');
  cv.fill(stroke([X(0), Y(0)], 20), 'ink', 'road');
}

let crcTable = null;
function crc(bytes) {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
async function png(px, palette) {
  const raw = new Uint8Array((W + 1) * H);
  for (let y = 0; y < H; y++) raw.set(px.subarray(y * W, (y + 1) * W), y * (W + 1) + 1); // each row starts with filter 0
  const data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk = (type, body) => {
    const b = new Uint8Array(body.length + 12), v = new DataView(b.buffer);
    v.setUint32(0, body.length); for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
    b.set(body, 8); v.setUint32(8 + body.length, crc(b.subarray(4, 8 + body.length)));
    return b;
  };
  const head = new Uint8Array(13), hv = new DataView(head.buffer); hv.setUint32(0, W); hv.setUint32(4, H); head[8] = 8; head[9] = 3; // 8 bit, palette
  return new Uint8Array(await new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('PLTE', Uint8Array.from(palette.flat())), chunk('IDAT', data), chunk('IEND', new Uint8Array(0))]).arrayBuffer());
}

/**
 * One preview picture. label: the small line on top; title, sub: track and car; then either big (a lap time) with by
 * (its driver), or duel: [{name, time}, {name, time}] with gap; foot: the bottom line; line: {x[], z[]} of a lap for the
 * map, with parts (see track; none = the whole line in cyan).
 */
export async function drawCard({ label, title, sub, big, by, duel, gap, foot, line = null, parts = null }) {
  const cv = canvas(), left = 64, max = line ? 610 : W - 2 * left;
  logo(cv, left, 48, 46);
  text(cv, 'CURB & APEX', { x: left + 98, y: 84, font: 'title', size: 36 });
  if (label) text(cv, label, { x: W - left, y: 82, size: 25, colour: 'muted', right: true, max: 560 });
  text(cv, title, { x: left, y: 214, font: 'title', size: 92, max, min: 50 });
  if (sub) text(cv, sub, { x: left, y: 262, size: 32, colour: 'muted', max });
  if (duel) {
    duel.forEach((d, i) => {
      const y = 368 + i * 84, colour = i ? 'ink' : 'cyan', w = text(cv, d.time, { x: left + max, y, font: 'time', size: 60, colour, right: true });
      text(cv, d.name || 'A driver', { x: left, y, font: 'title', size: 54, colour, max: max - w - 28 });
    });
    if (gap) text(cv, gap, { x: left, y: 530, size: 32, max });
  } else {
    if (big) text(cv, big, { x: left, y: 414, font: 'time', size: 136, colour: 'cyan', max });
    if (by) text(cv, by, { x: left, y: 474, size: 36, max });
  }
  if (foot) text(cv, foot, { x: left, y: 582, size: 27, colour: 'muted', max: W - 2 * left - (line ? 440 : 0) });
  if (line) track(cv, line, parts ?? [{ from: 0, to: line.x.length - 1, colour: 'cyan' }], { x: 740, y: 140, w: 380, h: 420 });
  return png(cv.px, cv.palette);
}
