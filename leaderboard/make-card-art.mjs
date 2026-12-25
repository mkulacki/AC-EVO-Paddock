// Writes cardart.js: the outlines the link preview pictures (card.js) are drawn with, from the site's own fonts (Barlow,
// SIL Open Font License, site/fonts/LICENSE-Barlow.txt) and the logo in site/index.html. Only needed when one of them changes:
//   npm i --no-save opentype.js@1.3.4 && node leaderboard/make-card-art.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url)), require = createRequire(process.env.OPENTYPE_FROM || import.meta.url);
const opentype = require('opentype.js');
const load = (family, f) => { const b = fs.readFileSync(path.join(HERE, '..', 'node_modules', '@fontsource', family, 'files', f)); return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i));
const LETTERS = [...range(0x20, 0x7e), ...range(0xa1, 0x17e), ...'ȘșȚț–…'], TIMES = [...'0123456789:.+-s '];
const FONTS = { title: ['barlow-condensed', '800-italic', LETTERS], text: ['barlow', '600-normal', LETTERS], time: ['barlow-condensed', '700-normal', TIMES] };

/** {em, glyphs: {char: [advance, path]}}; paths have only M, L, Q and Z with whole numbers, y up from the baseline. */
function font([family, style, chars]) {
  const files = ['latin', 'latin-ext'].map((s) => load(family, `${family}-${s}-${style}.woff`)), glyphs = {};
  for (const ch of chars) {
    const f = files.find((x) => x.charToGlyphIndex(ch) > 0);
    if (!f) continue;
    const g = f.charToGlyph(ch), n = (v) => Math.round(v);
    glyphs[ch] = [n(g.advanceWidth), g.path.commands.map((c) => {
      if (c.type === 'C') throw new Error('cubic outline');
      return c.type === 'Z' ? 'Z' : c.type === 'Q' ? `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}` : `${c.type}${n(c.x)} ${n(c.y)}`;
    }).join('')];
  }
  return { em: files[0].unitsPerEm, glyphs };
}

/** An SVG path with M, L, H, V, Q, A and Z (all absolute) as one with only M, L, Q and Z: arcs become curves of at most 30 degrees. */
function plain(d) {
  let x = 0, y = 0, sx = 0, sy = 0, out = '';
  const r1 = (v) => Math.round(v * 10) / 10, put = (c, ...a) => { out += c + a.map(r1).join(' '); };
  for (const [, c, s] of d.matchAll(/([MLHVQAZ])([^MLHVQAZ]*)/g)) {
    const a = (s.match(/-?[\d.]+/g) || []).map(Number);
    if (c === 'M') { [x, y] = a; sx = x; sy = y; put('M', x, y); for (let i = 2; i < a.length; i += 2) { x = a[i]; y = a[i + 1]; put('L', x, y); } }
    else if (c === 'L') for (let i = 0; i < a.length; i += 2) { x = a[i]; y = a[i + 1]; put('L', x, y); }
    else if (c === 'H') { x = a[0]; put('L', x, y); } else if (c === 'V') { y = a[0]; put('L', x, y); }
    else if (c === 'Q') for (let i = 0; i < a.length; i += 4) { put('Q', a[i], a[i + 1], a[i + 2], a[i + 3]); x = a[i + 2]; y = a[i + 3]; }
    else if (c === 'Z') { out += 'Z'; x = sx; y = sy; }
    else if (c === 'A') { // circles only (rx = ry), as in the logo
      const [r, , , large, sweep, ex, ey] = a, dx = (x - ex) / 2, dy = (y - ey) / 2, h2 = dx * dx + dy * dy, rr = Math.max(r, Math.sqrt(h2));
      const k = Math.sqrt(Math.max(0, rr * rr - h2) / h2) * (large === sweep ? -1 : 1), cx = (x + ex) / 2 + k * dy, cy = (y + ey) / 2 - k * dx;
      const a0 = Math.atan2(y - cy, x - cx); let da = Math.atan2(ey - cy, ex - cx) - a0;
      if (sweep && da < 0) da += 2 * Math.PI; if (!sweep && da > 0) da -= 2 * Math.PI;
      const n = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 6))), w = da / n, rc = rr / Math.cos(w / 2);
      for (let i = 0; i < n; i++) { const m = a0 + (i + 0.5) * w, e = a0 + (i + 1) * w; put('Q', cx + rc * Math.cos(m), cy + rc * Math.sin(m), cx + rr * Math.cos(e), cy + rr * Math.sin(e)); }
      x = ex; y = ey;
    }
  }
  return out;
}
const svg = /<a class="brand"[^>]*>(<svg.*?<\/svg>)/s.exec(fs.readFileSync(path.join(HERE, 'site', 'index.html'), 'utf8'))[1];
const [vx, vy, vw, vh] = /viewBox="([^"]+)"/.exec(svg)[1].split(' ').map(Number);
const attr = (t, k) => new RegExp(`\\s${k}="([^"]*)"`).exec(t)?.[1], ink = { 'var(--logo-ink)': 'ink', 'var(--logo-stripe)': 'ink', '#ff1e38': 'red', '#8b9096': 'grey', '#00e5ff': 'cyan' };
const logo = { box: [vx, vy, vw, vh], shapes: [
  ...[...svg.matchAll(/<path[^>]*>/g)].map(([t]) => (attr(t, 'stroke') ? { colour: ink[attr(t, 'stroke')], width: Number(attr(t, 'stroke-width')), d: plain(attr(t, 'd')) } : { colour: ink[attr(t, 'fill')], d: plain(attr(t, 'd')) })),
  ...[...svg.matchAll(/<circle[^>]*>/g)].map(([t]) => ({ colour: 'cyan', dot: [Number(attr(t, 'cx')), Number(attr(t, 'cy')), Number(attr(t, 'r'))] })),
] };
const fonts = Object.fromEntries(Object.entries(FONTS).map(([k, v]) => [k, font(v)]));
fs.writeFileSync(path.join(HERE, 'cardart.js'), `// Made by make-card-art.mjs, do not edit. Outlines of Barlow and Barlow Condensed (c) The Barlow Project Authors, SIL Open Font License 1.1 (site/fonts/LICENSE-Barlow.txt).
export const LOGO = ${JSON.stringify(logo)};
export const FONTS = ${JSON.stringify(fonts).replace(/\],"/g, '],\n"')};
`);
console.log(Object.entries(fonts).map(([k, f]) => `${k}: ${Object.keys(f.glyphs).length} glyphs, em ${f.em}`).join('\n'));
