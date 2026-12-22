// A small track map as SVG, shared by the error map and the track guide: the road, a line on it, and corner labels.
import { esc, fitProjection, getMirror } from './util.js';

export const W = 640, H = 440;
const d = (P, line, idx, close) => `M${idx.map((i) => P(line.x[i], line.z[i]).map((v) => v.toFixed(1)).join(' ')).join('L')}${close ? 'Z' : ''}`;
const every = (line) => { const n = line.x.length, k = Math.max(1, Math.floor(n / 700)); return Array.from({ length: Math.ceil(n / k) }, (_, i) => i * k); };

/** map: {left, right, line} (x/z each; edges may be missing). -> {svg(marks, label), P, part(from, to, cls), text(x, z, txt, cls, far)} */
export function trackMap(map) {
  const { left, right, line } = map, edges = left && right;
  const P = fitProjection(edges ? [...left.x, ...right.x] : line.x, edges ? [...left.z, ...right.z] : line.z, W, H, 50, getMirror());
  const all = every(line).map((i) => P(line.x[i], line.z[i]));
  const road = edges ? `<path class="tm-road" d="${d(P, left, every(left), true)}${d(P, right, every(right), true)}"/>` : `<path class="tm-road-line" d="${d(P, line, every(line), true)}"/>`;
  return {
    P,
    svg: (marks, label) => `<svg class="tm" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${road}<path class="tm-line" d="${d(P, line, every(line), true)}"/>${marks}</svg>`,
    /** the line from one index to another (wrapping past the start) */
    part(from, to, cls) {
      const n = line.x.length, count = ((to - from) % n + n) % n;
      return `<path class="${cls}" d="${d(P, line, Array.from({ length: count + 1 }, (_, k) => (from + k + n) % n))}"/>`;
    },
    /** a label next to a point, pushed to the side of the road with more room */
    text(x, z, txt, cls = '', far = 26) {
      const [a, b] = P(x, z), near = all.filter((p) => Math.hypot(p[0] - a, p[1] - b) < 70);
      const ux = a - near.reduce((s, p) => s + p[0], 0) / (near.length || 1), uy = b - near.reduce((s, p) => s + p[1], 0) / (near.length || 1), l = Math.hypot(ux, uy) || 1;
      return `<text class="${cls}" x="${Math.min(W - 24, Math.max(24, a + (ux / l) * far)).toFixed(1)}" y="${Math.min(H - 8, Math.max(14, b + (uy / l) * far + 4)).toFixed(1)}">${esc(txt)}</text>`;
    },
  };
}
export const spotterHint = (on) => (on ? '' : '<p class="muted" style="margin:10px 0 0">The brake spotter is off, so you will not hear it. Switch it on under Live in the sidebar.</p>');
