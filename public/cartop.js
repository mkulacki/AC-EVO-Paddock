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

/**
 * Draws a car at (x, y) pointing along angle. scale = pixels per metre: the car has its real size, but is never drawn
 * shorter than min pixels, so it can still be seen from far away.
 */
export function drawCarTop(ctx, x, y, angle, scale, shape, fill, min = 14) {
  const s = shape || USUAL, k = Math.max(scale, min / s.length), px = 1 / k;
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(k, k); ctx.lineJoin = 'round';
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
