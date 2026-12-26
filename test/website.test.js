// The website (leaderboard/site), served by the same Worker as the leaderboard: pages, security headers, the drivers
// list, and that what drivers type cannot become markup.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isolate, ROOT } from './helpers.js';

const { dir } = isolate('website');
const { serve } = await import('../leaderboard/local.mjs');
const site = await import('../leaderboard/site/site.js');

const SITE = path.join(ROOT, 'leaderboard', 'site'), file = path.join(dir, 'board.db');
const A = '76561198000000001', B = '76561198000000002', C = '76561198000000003';
const server = await serve({ port: 0, file }), base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
{
  const db = new DatabaseSync(file);
  for (const [id, name] of [[A, 'Alice'], [B, 'Bob'], [C, 'Hidden']]) db.prepare('INSERT INTO players (steam_id, name, updated_at) VALUES (?, ?, 1)').run(id, name);
  const ins = db.prepare(`INSERT INTO laps (player_id, player_name, ref, track, layout, car, track_key, layout_key, car_key, lap_ms, sectors, driven_at, received_at, hidden)
    VALUES (?, 'x', ?, 'Monza', 'GP', ?, 'monza', 'gp', ?, ?, '[1]', 1, 1, ?)`);
  let n = 0;
  for (const [id, car, ms, hidden] of [[A, 'golf', 100000, 0], [A, 'golf', 99000, 0], [B, 'golf', 101000, 0], [B, 'solo', 90000, 0], [C, 'golf', 50000, 1]]) ins.run(id, String(n++), car, car, ms, hidden);
  db.close();
}
const get = (p) => fetch(base + p, { redirect: 'manual' });

test('every page answers with the security headers; unknown addresses get the 404 page; files outside the site do not', async () => {
  for (const f of fs.readdirSync(SITE).filter((x) => x.endsWith('.html') && x !== '404.html')) {
    const r = await get(f === 'index.html' ? '/' : `/${f.slice(0, -5)}`);
    assert.equal(r.status, 200, f);
    assert.match(r.headers.get('content-security-policy'), /default-src 'none'; script-src 'self'/);
    // the CSP forbids inline code and styles, so a page that has them would be broken
    assert.doesNotMatch(await r.text(), /\sstyle=|<style|\son[a-z]+=|<script(?![^>]*src=)/i, f);
  }
  const r = await get('/board.html?track=Monza');
  assert.equal(r.status, 307); assert.equal(r.headers.get('location'), '/board?track=Monza');
  for (const p of ['/nope', '/_headers', '/..%2Fworker.js', '/%E0%A4%A']) { const x = await get(p); assert.equal(x.status, 404, p); assert.match(await x.text(), /Page not found/, p); }
  assert.deepEqual(await (await get('/v1/nope')).json(), { ok: false, error: 'not found' }, 'the API keeps answering in JSON');
});

test('every address a page links to on this site exists', async () => {
  for (const f of fs.readdirSync(SITE).filter((x) => x.endsWith('.html'))) {
    for (const [, p] of fs.readFileSync(path.join(SITE, f), 'utf8').matchAll(/(?:href|src)="(\/[^"#]*)/g)) assert.equal((await get(p)).status, 200, `${f} -> ${p}`);
  }
});

test('drivers: by drivers beaten; a first place alone on a board is no win; hidden laps do not count', async () => {
  assert.deepEqual((await (await get('/v1/drivers')).json()).drivers, [
    { driver: A, name: 'Alice', boards: 1, wins: 1, beaten: 1 }, { driver: B, name: 'Bob', boards: 2, wins: 0, beaten: 0 }]);
});

test('records: the fastest lap of each board with its driver; latest laps say the place each has now', async () => {
  const { records } = await (await get('/v1/records')).json();
  assert.deepEqual(records.map((r) => [r.car, r.lapMs, r.name]), [['golf', 99000, 'Alice'], ['solo', 90000, 'Bob']]);
  const { laps } = await (await get('/v1/recent')).json();
  assert.deepEqual(laps.map((l) => [l.car, l.lapMs, l.rank]), [['solo', 90000, 1], ['golf', 101000, 2], ['golf', 99000, 1], ['golf', 100000, 1]]);
});

test('newest game version: the boards, lists and records keep to it on request; one driver cannot start a version', async () => {
  const db = new DatabaseSync(file), ids = [A, B, '76561198000000004'];
  const ins = db.prepare(`INSERT INTO laps (player_id, player_name, ref, track, layout, car, track_key, layout_key, car_key, lap_ms, sectors, game, driven_at, received_at, hidden)
    VALUES (?, 'x', ?, 'Imola', 'GP', ?, 'imola', 'gp', ?, ?, '[1]', ?, 1, 1, 0)`);
  let n = 100;
  const put = (id, car, ms, game) => ins.run(id, String(n++), car, car, ms, game);
  put(A, 'cup', 80000, '0.9.1+release.6'); put(A, 'old', 81000, '0.9.1+release.6');
  ids.forEach((id, i) => put(id, 'cup', 90000 + i, `0.10.${i}+release.${i}`)); // patches of one version count together
  put(C, 'cup', 10000, '99.0.0+x');
  db.close();
  await fetch(base + '/v1/logout', { method: 'POST' }); // any write drops the lists kept in memory
  const j = async (p) => (await get(p)).json(), at = 'track=Imola&layout=GP&car=cup';
  assert.deepEqual((await j(`/v1/board?${at}&game=latest`)).rows.map((r) => r.lapMs), [90000, 90001, 90002]);
  assert.deepEqual((await j(`/v1/board?${at}`)).rows.map((r) => r.lapMs), [10000, 80000, 90001, 90002], 'without it: every version, as installed apps ask');
  assert.equal((await j(`/v1/board?${at}&game=0.9.1%2Brelease.6`)).rows.length, 1);
  assert.equal((await j(`/v1/versions?${at}`)).latest, '0.10');
  const c = await j('/v1/combos?game=latest');
  assert.deepEqual([c.latest, c.combos.map((x) => [x.car, x.drivers, x.best])], ['0.10', [['cup', 3, 90000]]]);
  assert.equal((await j('/v1/combos')).combos.length, 4);
  assert.deepEqual((await j('/v1/records?game=latest')).records.map((r) => [r.car, r.lapMs]), [['cup', 90000]]);
  const rec = (await j('/v1/recent')).laps.filter((l) => l.car === 'cup').map((l) => [l.lapMs, l.rank, l.older]);
  assert.deepEqual(rec, [[10000, 1, true], [90002, 3, false], [90001, 2, false], [90000, 1, false], [80000, 2, true]], 'a lap of the newest version is placed among its own');
});

test('names, cars and tracks are escaped; times and dates read right', () => {
  const bad = '<img src=x onerror=alert(1)>"\'&';
  const html = site.lapsTable([{ driver: A, name: bad, car: bad, lapMs: 65184, sectors: [20000], game: bad, drivenAt: 0, roadC: null }, { driver: bad, name: bad, car: bad, lapMs: 65684, sectors: [], game: null, drivenAt: 0, roadC: 30.4 }], { cls: true })
    + site.boardsTable([{ track: bad, layout: bad, car: bad, drivers: 1, best: 60000 }]);
  assert.doesNotMatch(html, /<img|onerror=alert\(1\)>"/);
  assert.match(html, /1:05\.184/); assert.match(html, /\+0\.500/); assert.match(html, /30 °C/);
  assert.equal(site.lapTime(600005), '10:00.005');
  assert.equal(site.daysLeft(864e5 * 3, 0), '3 days left'); assert.equal(site.daysLeft(1000, 0), 'Last day'); assert.equal(site.daysLeft(0, 1), 'Ended');
});

test('latest laps: each lap with its sectors and the date and time it was sent', () => {
  const lap = { driver: A, name: 'Alice', track: 'Monza', layout: 'GP', car: 'golf', rank: 1, lapMs: 65184, sectors: [20000, 21184, 24000], receivedAt: new Date(2026, 11, 24, 18, 5).getTime() };
  const html = site.latestTable([lap, { ...lap, sectors: [30000, 35184] }]);
  assert.match(html, /<th class="num opt">S3<\/th>/);
  assert.match(html, />20\.000<\/td><td class="num opt">21\.184<\/td><td class="num opt">24\.000<\/td>/);
  assert.match(html, />35\.184<\/td><td class="num opt">–<\/td>/, 'a track with fewer sectors');
  assert.match(html, /24 Dec 2026, 18:05/);
});

test('a shared setup: a button only where there is one; the file is named the way the app reads it; names are escaped', () => {
  const row = { driver: A, name: 'Alice', car: 'golf', lapMs: 65184, sectors: [], drivenAt: 0, roadC: null };
  assert.doesNotMatch(site.lapsTable([row]), /<button/);
  assert.match(site.lapsTable([{ ...row, setup: true }]), /data-do="Setup" data-i="0"/);
  assert.match(site.challengeTable([{ ...row, points: 25, setup: true }], null), /data-do="Setup"/);
  const s = { name: '<b>Quali - wet', driver: 'a/b', car: 'Golf', track: 'Red Bull - Ring', layout: 'GP', stock: false, data: 'x' };
  assert.equal(site.setupFile(s), 'Golf - Red Bull Ring - b Quali wet (a b).carsetup');
  assert.match(site.setupHtml(s), /Download setup/); assert.doesNotMatch(site.setupHtml(s), /<b>/);
  assert.doesNotMatch(site.setupHtml({ ...s, stock: true, data: null }), /Download/);
});

test("the Worker starts on Cloudflare: its runtime refuses a module that exports a plain number or string", async () => {
  for (const [name, v] of Object.entries(await import('../leaderboard/worker.js'))) assert.match(typeof v, /^(object|function)$/, name);
});
