// A car from above at its real size and shape (src/carshape.js: metres, x forward), for the lap map and the replay.
import { css } from './util.js';

// a car the game's files say nothing about: a usual GT car
const USUAL = { length: 4.6, width: 1.9, tail: -2.3, wheelbase: 2.65, front: 1.62, rear: 1.62,
  half: [0.78, 0.86, 0.9, 0.94, 0.95, 0.95, 0.94, 0.92, 0.91, 0.91, 0.91, 0.92, 0.94, 0.95, 0.95, 0.93, 0.88, 0.78, 0.55], cabin: { from: 5, half: [0.55, 0.62, 0.64, 0.64, 0.62, 0.56] } };
const TYRE_L = 0.66, TYRE_W = 0.27;

/** The shape's sides as a closed path; from / list: which slices (all, or the cabin). */
function path(ctx, s, from, list) {
  const d = s.length / s.half.length, X = (i) => s.tail + (from + i + 0.5) * d;
  ctx.beginPath();
  list.forEach((h, i) => (i ? ctx.lineTo(X(i), h) : ctx.moveTo(X(i), h)));
  for (let i = list.length - 1; i >= 0; i--) ctx.lineTo(X(i), -list[i]);
  ctx.closePath();
}

const pics = new Map(); // shape -> its loaded picture: glass and trim above, the paintwork in greys below
const dressed = new Map(); // picture address + colour -> the finished car on a canvas

/** Loads the pictures of these cars ({name: shape}). Until then, or without one, a car is drawn as its outline. */
export function loadCars(shapes = {}) {
  return Promise.all(Object.entries(shapes).filter(([, s]) => s).map(async ([name, s]) => {
    const img = new Image();
    img.src = `/api/cars/top?car=${encodeURIComponent(name)}`;
    try { await img.decode(); pics.set(s, img); } catch { /* no picture: the outline stays */ }
  }));
}

const PAD = 0.3; // metres around the body: open wheels stand out of it
/** The car in this colour, nose to the right, on its wheels: canvases, each half the size of the one before. */
function dress(img, s, fill) {
  const key = `${img.src}|${fill}`;
  if (dressed.has(key)) return dressed.get(key);
  const w = img.width, h = img.height / 2, m = w / s.length, pad = PAD * m;
  const sheet = (W, H) => Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d');
  const paint = sheet(w, h);
  paint.drawImage(img, 0, -h);
  paint.globalCompositeOperation = 'multiply'; paint.fillStyle = fill; paint.fillRect(0, 0, w, h);
  paint.globalCompositeOperation = 'destination-in'; paint.drawImage(img, 0, h, w, h, 0, 0, w, h);
  const out = sheet(Math.ceil(w + 2 * pad), Math.ceil(h + 2 * pad));
  out.translate(pad, pad);
  for (const [ax, t] of [[s.wheelbase / 2, s.front], [-s.wheelbase / 2, s.rear]]) for (const side of [-1, 1]) {
    const x = (ax - TYRE_L / 2 - s.tail) * m, y = h / 2 + (side * t / 2 - TYRE_W / 2) * m, g = out.createLinearGradient(x, 0, x + TYRE_L * m, 0);
    g.addColorStop(0, '#1d1f23'); g.addColorStop(0.5, '#5a5e66'); g.addColorStop(1, '#1d1f23'); // round: lit on top
    out.fillStyle = g; out.beginPath(); out.roundRect(x, y, TYRE_L * m, TYRE_W * m, 0.05 * m); out.fill();
  }
  out.drawImage(img, 0, 0, w, h, 0, 0, w, h);
  out.drawImage(paint.canvas, 0, 0);
  // halved again and again: shrunk in one go, the lines of the body would break up into dots
  const sizes = [out.canvas];
  while (sizes.at(-1).width > 24) { const c = sizes.at(-1), half = sheet(Math.ceil(c.width / 2), Math.ceil(c.height / 2)); half.imageSmoothingQuality = 'high'; half.drawImage(c, 0, 0, half.canvas.width, half.canvas.height); sizes.push(half.canvas); }
  dressed.set(key, sizes);
  return sizes;
}

/**
 * Draws a car at (x, y) pointing along angle. scale = pixels per metre: the car has its real size, but is never drawn
 * shorter than min pixels, so it can still be seen from far away.
 */
export function drawCarTop(ctx, x, y, angle, scale, shape, fill, min = 14) {
  const s = shape || USUAL, k = Math.max(scale, min / s.length), px = 1 / k;
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(k, k); ctx.lineJoin = 'round';
  const img = pics.get(shape);
  if (img) {
    const t = ctx.getTransform(), long = (s.length + 2 * PAD) * Math.hypot(t.a, t.b); // on screen, in pixels
    const c = dress(img, s, fill).findLast((v, i) => !i || v.width >= long);
    ctx.imageSmoothingQuality = 'high'; ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = Math.min(14, 0.35 * k + 2);
    ctx.drawImage(c, s.tail - PAD, -s.width / 2 - PAD, s.length + 2 * PAD, s.width + 2 * PAD);
    ctx.restore();
    return;
  }
  // wheels first: covered cars hide most of them, open-wheelers show them
  for (const [ax, w] of [[s.wheelbase / 2, s.front], [-s.wheelbase / 2, s.rear]]) for (const side of [-1, 1]) {
    ctx.fillStyle = '#15181c'; ctx.strokeStyle = css('--text-muted'); ctx.lineWidth = 0.7 * px;
    ctx.beginPath(); ctx.rect(ax - TYRE_L / 2, side * (w / 2) - TYRE_W / 2, TYRE_L, TYRE_W); ctx.fill(); ctx.stroke();
  }
  path(ctx, s, 0, s.half);
  ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = css('--surface-1'); ctx.lineWidth = 1.2 * px; ctx.stroke();
  if (s.cabin && s.length * k > 18) { path(ctx, s, s.cabin.from, s.cabin.half); ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fill(); }
  if (s.length * k > 40) { // close up: where the wheels stand under the body
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = px;
    for (const [ax, w] of [[s.wheelbase / 2, s.front], [-s.wheelbase / 2, s.rear]]) for (const side of [-1, 1]) ctx.strokeRect(ax - TYRE_L / 2, side * (w / 2) - TYRE_W / 2, TYRE_L, TYRE_W);
  }
  ctx.restore();
}
