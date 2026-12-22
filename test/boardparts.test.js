// Two leaderboard laps against each other, the best sectors of a board and the grid of records (public/boardparts.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.js';
import { compareLaps, duelHtml, bestSectors, recordsGrid, aidsText } from '../public/boardparts.js';

test("the website's copies are up to date (npm run site:shared)", () => {
  for (const f of ['public/boardparts.js', 'src/telcodec.js']) {
    const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replaceAll('\r\n', '\n');
    assert.equal(read(`leaderboard/site/shared/${path.basename(f)}`), read(f), f);
  }
});

/** A 3 km lap on a circle with corners at 600, 1500 and 2400 m; slow: km/h taken off the speed around one of them. */
function lap(slowAt = -1, slow = 0) {
  const n = 1501, step = 2, spd = [], t = [0], x = [], z = [];
  for (let i = 0; i < n; i++) {
    const m = i * step, near = (c) => Math.max(0, 1 - Math.abs(m - c) / 200);
    spd.push(200 - 100 * Math.max(near(600), near(1500), near(2400)) - slow * near(slowAt));
    if (i) t.push(t[i - 1] + (step / (spd[i] / 3.6)) * 1000);
    x.push(500 * Math.cos((i / n) * 2 * Math.PI)); z.push(500 * Math.sin((i / n) * 2 * Math.PI));
  }
  return { n, step, spd, t, x, z };
}
const near = (a, b, d) => assert.ok(Math.abs(a - b) <= d, `${a} is not near ${b}`);

test('the time is lost in the corner that was slower, and nowhere else', () => {
  const a = lap(1500, 20), b = lap(), m = compareLaps(a, b), lost = (a.t.at(-1) - b.t.at(-1)) / 1000;
  near(m.endS, lost, 0.03);
  assert.equal(m.corners.length, 3);
  assert.equal(m.top.length, 1);
  near(m.top[0].at * 2, 1500, 4); near(m.top[0].lossS, lost, 0.05);
  near(m.top[0].a, 80, 1); near(m.top[0].b, 100, 1);
  const back = compareLaps(b, a); // the faster lap: where it wins
  assert.ok(back.endS < 0 && back.top.length === 1 && back.top[0].lossS < 0);
  assert.match(duelHtml(back, 'A', 'B'), /Time gained/);
  assert.equal(compareLaps(b, b).top.length, 0);
});

test('laps of another length or a stub are not compared; names cannot become markup', () => {
  const b = lap(), cut = { ...b, n: 1300 };
  assert.equal(compareLaps(cut, b), null);
  assert.equal(compareLaps({ ...b, n: 50 }, { ...b, n: 50 }), null);
  assert.doesNotMatch(duelHtml(compareLaps(lap(600, 10), b), '<img src=x>', '"><script>'), /<img|<script/);
});

test('best sectors: whose they are and what they add up to; none when laps have different sectors', () => {
  const rows = [{ name: 'A', sectors: [10, 21] }, { name: 'B', sectors: [11, 20] }];
  assert.deepEqual(bestSectors(rows), { best: [{ ms: 10, name: 'A', driver: undefined }, { ms: 20, name: 'B', driver: undefined }], ms: 30 });
  assert.equal(bestSectors([...rows, { name: 'C', sectors: [30] }]), null);
  assert.equal(bestSectors([]), null);
});

test('records grid: a row per car, a column per track, spellings of one car together; aids in words', () => {
  const r = (trackKey, carKey, car) => ({ trackKey, layoutKey: 'gp', carKey, track: trackKey, layout: 'GP', car, lapMs: 1 });
  const h = recordsGrid([r('spa', 'c1', 'Car 1'), r('monza', 'c1', 'car_1'), r('spa', 'c2', '<b>')], () => 'X');
  assert.equal(h.match(/<tr>/g).length, 3); assert.equal(h.match(/<td>X/g).length, 3); assert.equal(h.match(/<td><\/td>/g).length, 1);
  assert.doesNotMatch(h, /<b>/);
  assert.equal(aidsText({ cls: 'assisted', tc: 3, abs: 0, esc: null }), 'TC 3'); assert.equal(aidsText({ cls: 'pro' }), 'PRO'); assert.equal(aidsText(null), '–');
});
