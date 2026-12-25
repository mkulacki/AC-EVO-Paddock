// The weekly challenge with its seasons, link previews, races between two laps and the Discord messages (leaderboard/),
// against a scratch database. Nothing goes to the internet: Discord is a function that writes down what it was sent.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { isolate, ROOT } from './helpers.js';

const { dir } = isolate('site-extras');
const { serve, localD1 } = await import('../leaderboard/local.mjs');
const { SOURCES, isoWeek, seasonOf, seasonOfWeeks, challengeOf, challengeRows } = await import('../leaderboard/worker.js');
const { announce, plain } = await import('../leaderboard/discord.js');
const { PAGE_HEADERS, fasterParts } = await import('../leaderboard/share.js');
const { drawable, drawCard } = await import('../leaderboard/card.js');
const { encodeTel, decodeTel, toBase64 } = await import('../src/telcodec.js');
const race = await import('../leaderboard/site/race.js');

const A = '76561198000000001', B = '76561198000000002', C = '76561198000000003', DAY = 86_400_000, HOUR = 3_600_000;
const EVIL = '"><script>@everyone</script>';
const W1 = Date.UTC(2026, 10, 30); // Monday of 2026-W49, the first week of season 1
/** A round track of 1000 m, driven at an even pace (or slower in the second half). */
const telOf = (ms, late = false) => {
  const n = 501, R = { n, step: 2, t: [], spd: [], thr: [], brk: [], str: [], gear: [], rpm: [], x: [], z: [] };
  for (let i = 0; i < n; i++) {
    const p = i / (n - 1), a = p * 2 * Math.PI;
    R.t.push(ms * (late ? (p < 0.5 ? p * 0.8 : 0.4 + (p - 0.5) * 1.2) : p)); R.spd.push(100); R.thr.push(1); R.brk.push(0); R.str.push(0); R.gear.push(3); R.rpm.push(5000); R.x.push(159 * Math.cos(a)); R.z.push(159 * Math.sin(a));
  }
  return encodeTel(R, ms);
};
let nextId = 1;
/** Puts laps straight into a database file: {who, ms, driven, received, car, tier, flags, hidden, tel}. */
function put(file, laps) {
  const db = new DatabaseSync(file);
  for (const [id, name] of [[A, 'Alice'], [B, 'Bob'], [C, EVIL]]) db.prepare('INSERT OR IGNORE INTO players (steam_id, name, updated_at) VALUES (?, ?, 1)').run(id, name);
  const ids = laps.map(({ who, ms, driven, received = driven + 1000, track = 'Monza', car = 'Kart', tier = 'telemetry', flags = null, hidden = 0, tel = null }) => {
    const id = nextId++;
    db.prepare(`INSERT INTO laps (id, player_id, player_name, ref, track, layout, car, track_key, layout_key, car_key, lap_ms, sectors, game, driven_at, received_at, hidden, has_tel, tier, flags)
      VALUES (?, ?, 'x', ?, ?, 'GP', ?, ?, 'gp', ?, ?, '[1]', '0.10.1+x', ?, ?, ?, ?, ?, ?)`).run(id, who, String(id), track, car, track.toLowerCase(), car.toLowerCase(), ms, driven, received, hidden, tel ? 1 : 0, tier, flags);
    if (tel) db.prepare('INSERT INTO telemetry (lap_id, data) VALUES (?, ?)').run(id, toBase64(zlib.gzipSync(tel)));
    return id;
  });
  db.close();
  return ids;
}
const setWeek = (file, week, start, car = 'Kart') => { const db = new DatabaseSync(file); db.prepare("INSERT INTO challenges (week, track, layout, car, starts_at, ends_at, source, created_at) VALUES (?, 'Monza', 'GP', ?, ?, ?, 'auto', 1)").run(week, car, start, start + 7 * DAY); db.close(); };

test('a week counts laps driven in it that arrived in time, whatever the driver did before', async () => {
  const file = path.join(dir, 'week.db'), db = localD1(file);
  setWeek(file, '2026-W49', W1);
  put(file, [
    { who: A, ms: 90000, driven: W1 - DAY },                                       // Alice's personal best, last week
    { who: A, ms: 95000, driven: W1 + DAY },                                       // slower, but this week
    { who: B, ms: 91000, driven: W1 - DAY, received: W1 + DAY },                   // driven before, sent this week
    { who: B, ms: 96000, driven: W1 + 7 * DAY - HOUR, received: W1 + 7 * DAY + HOUR }, // in time, arrived an hour late
    { who: C, ms: 92000, driven: W1 + 6 * DAY, received: W1 + 7 * DAY + 4 * HOUR },    // arrived too late
    { who: C, ms: 93000, driven: W1 + DAY, hidden: 1 },
  ]);
  const rows = await challengeRows(db, await challengeOf(db, W1 + DAY, '2026-W49'));
  assert.deepEqual(rows.map((r) => [r.name, r.lapMs, r.points]), [['Alice', 95000, 25], ['Bob', 96000, 18]]);
  db.close();
});

test('seasons: six weeks each; points add up, wins break a tie; the running week counts', async () => {
  assert.deepEqual([W1, W1 + 41 * DAY, W1 + 42 * DAY].map((t) => seasonOf(t).n), [1, 1, 2]);
  assert.equal(seasonOf(0).n, 1);
  const file = path.join(dir, 'season.db'), db = localD1(file), W2 = W1 + 7 * DAY;
  setWeek(file, '2026-W49', W1); setWeek(file, '2026-W50', W2, 'Van'); setWeek(file, '2027-W02', W1 + 42 * DAY);
  put(file, [{ who: A, ms: 90000, driven: W1 + 1 }, { who: B, ms: 91000, driven: W1 + 1 }, { who: B, ms: 80000, driven: W2 + 1, car: 'Van' }]);
  const s = await seasonOfWeeks(db, W2 + DAY, 1);
  assert.deepEqual(s.weeks.map((w) => [w.week, w.drivers, w.winner.name, w.current, w.final]), [['2026-W49', 2, 'Alice', false, true], ['2026-W50', 1, 'Bob', true, false]]);
  assert.deepEqual(s.standings.map((d) => [d.name, d.points, d.weeks, d.wins]), [['Bob', 43, 2, 1], ['Alice', 25, 1, 1]]);
  db.close();
});

test('the rotation gives the boards of the last weeks a rest, unless there is nothing else', async () => {
  const file = path.join(dir, 'rotation.db'), db = localD1(file), now = W1 + 8 * DAY;
  setWeek(file, '2026-W49', W1);
  const laps = [A, B].map((who) => ({ who, ms: 90000, driven: W1 + 1 }));
  put(file, laps);
  assert.equal((await challengeOf(db, W1 + 15 * DAY)).car, 'Kart', 'the only board there is');
  put(file, [{ who: A, ms: 70000, driven: W1 + 1, car: 'Van' }]);
  assert.equal((await challengeOf(db, now)).car, 'Van');
  assert.equal(await challengeOf(db, now, '2026-W40'), null, 'a week that had none does not get one now');
  db.close();
});

// ---------------------------------------------------------------- previews
const file = path.join(dir, 'site.db');
const server = await serve({ port: 0, file }), base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
const T = Date.now(), week = isoWeek(T);
setWeek(file, week.week, week.start);
const [a1, b1, c1, hid] = put(file, [
  { who: A, ms: 60000, driven: week.start + 1, tel: telOf(60000) }, { who: B, ms: 61000, driven: week.start + 1, tel: telOf(61000, true) },
  { who: C, ms: 59000, driven: week.start + 1, car: 'Solo' }, { who: B, ms: 50000, driven: week.start + 1, hidden: 1, tel: telOf(50000) }]);
const text = async (p) => (await fetch(base + p)).text();
const meta = (html, p) => new RegExp(`property="${p}" content="([^"]*)"`).exec(html)[1];

test('previews: each page says what it shows; what a driver typed stays text; unknown addresses get the plain page', async () => {
  const board = await text('/board?track=monza&layout=gp&car=kart');
  assert.match(board, /<title>Monza GP, Kart: 1:00\.000 · Curb &#38; Apex<\/title>/);
  assert.match(meta(board, 'og:description'), /1:00\.000 by Alice\. 2 drivers so far/);
  assert.match(meta(board, 'og:image'), /\/card\.png\?kind=board&#38;track=monza/);
  assert.match(await text(`/race?a=${a1}&b=${b1}`), /<title>Alice against Bob at Monza GP/);
  assert.match(await text(`/challenge?week=${week.week}`), /Weekly challenge: Monza GP, Kart/);
  assert.match(await text(`/driver?id=${A}`), /<title>Alice/);
  for (const p of [`/driver?id=${C}`, `/race?a=${c1}`, '/board?track=monza&layout=gp&car=solo']) {
    const html = await text(p);
    assert.doesNotMatch(html, /<script>@everyone/, p); assert.match(html, /&#60;script&#62;@everyone/, p);
  }
  for (const p of ['/board?track=%3Cb%3EFake&car=x', '/race?a=999999', '/race?a=1%20OR%201', `/race?a=${hid}`, '/driver?id=1', '/challenge?week=2020-W01', '/challenge?week=x']) {
    const f = `${p.slice(1).split('?')[0]}.html`, plainTitle = /<title>[^<]*/.exec(fs.readFileSync(path.join(ROOT, 'leaderboard/site', f), 'utf8'))[0];
    assert.equal(/<title>[^<]*/.exec(await text(p))[0], plainTitle, p);
  }
});

test('previews: the pages that pass through the Worker keep the security headers of site/_headers', async () => {
  const r = await fetch(`${base}/board?track=monza&layout=gp&car=kart`), rules = fs.readFileSync(path.join(ROOT, 'leaderboard/site/_headers'), 'utf8').split(/\r?\n(?=\S)/)[0];
  for (const [k, v] of Object.entries(PAGE_HEADERS)) { assert.ok(rules.includes(`${k}: ${v}`), k); assert.equal(r.headers.get(k), v); }
  assert.equal(rules.trim().split('\n').length - 1, Object.keys(PAGE_HEADERS).length);
});

test('/card.png: a 1200 x 630 PNG for each kind of page, 404 for nothing to show', async () => {
  for (const p of ['kind=board&track=monza&layout=gp&car=kart', `kind=driver&id=${A}`, `kind=race&a=${a1}&b=${b1}`, `kind=race&a=${a1}`, `kind=race&a=${c1}`, 'kind=challenge', `kind=driver&id=${C}`]) {
    const r = await fetch(`${base}/card.png?${p}`), b = Buffer.from(await r.arrayBuffer());
    assert.equal(r.headers.get('content-type'), 'image/png', p);
    assert.deepEqual([b.toString('latin1', 1, 4), b.readUInt32BE(16), b.readUInt32BE(20)], ['PNG', 1200, 630], p);
    const at = b.indexOf('IDAT'), len = b.readUInt32BE(at - 4);
    assert.equal(zlib.crc32(b.subarray(at, at + 4 + len)), b.readUInt32BE(at + 4 + len), 'the checksum is right');
    assert.equal(zlib.inflateSync(b.subarray(at + 4, at + 4 + len)).length, 1201 * 630);
  }
  for (const p of ['kind=nope', 'kind=constructor', '', `kind=race&a=${hid}`]) assert.equal((await fetch(`${base}/card.png?${p}`)).status, 404, p);
});

test('card text: letters the font has stay, others go; a name of only others is left out', async () => {
  assert.equal(drawable('Żółć telekérem'), 'Żółć telekérem');
  assert.equal(drawable('漢字かな'), ''); assert.equal(drawable(null), '');
  assert.ok((await drawCard({ title: '漢字', duel: [{ name: '漢', time: '1:00.000' }, { name: 'x'.repeat(200), time: '1:00.000' }] })).length > 1000);
});

test('the Worker, not the 404 page, answers sign-in and the pages it changes when a browser opens them', () => {
  const toml = fs.readFileSync(path.join(ROOT, 'leaderboard/wrangler.toml'), 'utf8'), first = JSON.parse(/^run_worker_first = (\[.*\])$/m.exec(toml)[1]);
  for (const p of ['/v1/*', '/card.png', '/board', '/driver', '/race', '/challenge']) assert.ok(first.includes(p), p);
});

// ---------------------------------------------------------------- race
test('race: where a lap is at a time, and the gap where the one behind is', () => {
  const a = race.playable(decodeTel(telOf(60000))), b = race.playable(decodeTel(telOf(61000, true)));
  assert.equal(race.sampleAt(a, -5), 0); assert.equal(race.sampleAt(a, 1e9), 500);
  assert.ok(Math.abs(race.sampleAt(a, 30000) - 250) < 0.1);
  assert.ok(race.gapAt(a, b, 15000) > 0, 'b is quicker in the first half'); assert.ok(Math.abs(race.gapAt(a, b, 1e9) + 1) < 0.01, 'a wins by a second');
  const c = race.playable({ ...decodeTel(telOf(60000)), t: Array.from({ length: 501 }, (_, i) => i * 120 - (i % 7 === 0 ? 900 : 0)) });
  assert.ok(c.t.every((t, i) => !i || t >= c.t[i - 1]), 'the clock never runs back');
  const parts = fasterParts(decodeTel(telOf(60000)), decodeTel(telOf(61000, true)));
  assert.deepEqual([parts[0].colour, parts.at(-1).colour, parts.at(-1).to], ['ink', 'cyan', 500]);
});

// ---------------------------------------------------------------- Discord
const HOOK = 'https://discord.com/api/webhooks/123/abc-DEF_1';
function channel(name) {
  const f = path.join(dir, `${name}.db`), posts = [], env = { DB: localD1(f), DISCORD_WEBHOOK: HOOK, status: 204 };
  env.FETCH = async (url, o) => { posts.push({ url, body: JSON.parse(o.body) }); return new Response(null, { status: env.status }); };
  return { f, posts, env, run: (now) => announce(env, now, SOURCES) };
}

test('Discord: a first place taken from somebody else, once; names cannot mention anyone', async () => {
  const { f, posts, env, run } = channel('firsts'), t = W1 + 2 * DAY;
  put(f, [{ who: B, ms: 90000, driven: t - HOUR, tel: telOf(90000) }]);
  assert.equal(await run(t), 0, 'the first run only remembers where it starts');
  put(f, [{ who: C, ms: 89000, driven: t + 1000, tel: telOf(89000) }, { who: A, ms: 70000, driven: t + 1000, car: 'Van' }]);
  assert.equal(await run(t + 30_000), 0, 'too young: the next run');
  env.status = 500;
  await assert.rejects(run(t + 10 * 60_000), (e) => /500/.test(e.message) && !e.message.includes(HOOK));
  env.status = 204;
  assert.equal(await run(t + 20 * 60_000), 1, 'tried again; a board nobody else is on is no news');
  const { url, body } = posts.at(-1);
  assert.equal(url, HOOK); assert.deepEqual(body.allowed_mentions, { parse: [] });
  assert.ok(!/(^|[^\\])@everyone/.test(JSON.stringify(body)) && body.embeds[0].title.includes('\\@everyone'));
  assert.match(body.embeds[0].description, /1:29\.000\*\*, 1\.000 s faster than Bob/); assert.match(body.embeds[0].url, /^https:\/\/curbandapex\.com\/race\?a=\d+&b=\d+$/);
  put(f, [{ who: C, ms: 88000, driven: t + 21 * 60_000 }]);
  assert.equal(await run(t + 30 * 60_000), 0, 'their own first place made faster is no news');
  put(f, [{ who: A, ms: 60000, driven: t + 31 * 60_000, flags: '[{"code":"far_ahead"}]' }]);
  assert.equal(await run(t + 40 * 60_000), 0, 'a lap with a flag is not announced');
  env.DB.close();
});

test('Discord: on Monday, after the late laps, the result and the new challenge, once', async () => {
  const { f, posts, env, run } = channel('monday'), W2 = W1 + 7 * DAY;
  setWeek(f, '2026-W49', W1);
  put(f, [{ who: A, ms: 90000, driven: W1 + DAY }, { who: B, ms: 91000, driven: W1 + DAY }, { who: B, ms: 80000, driven: W1 + DAY, car: 'Van' }]);
  await run(W1 + 2 * DAY);
  assert.equal(await run(W2 + HOUR), 0);
  assert.equal(await run(W2 + 4 * HOUR), 2);
  const [won, next] = posts[0].body.embeds;
  assert.match(won.title, /^Alice wins the week at Monza GP/); assert.match(won.description, /1\\\. Alice \*\*1:30\.000\*\* \(25 points\)\n2\\\. Bob/); assert.match(won.description, /Alice leads season 1 with 25 points/);
  assert.match(next.title, /New weekly challenge: Monza GP/); assert.match(next.description, /^Van/);
  assert.equal(await run(W2 + 5 * HOUR), 0);
  env.DB.close();
});

test('Discord: off without the secret; only a Discord address is ever used', async () => {
  const { posts, env, run } = channel('off');
  delete env.DISCORD_WEBHOOK; assert.equal(await run(W1), 0);
  for (const bad of ['http://discord.com/api/webhooks/1/a', 'https://example.com/api/webhooks/1/a', 'https://discord.com.example.com/api/webhooks/1/a']) { env.DISCORD_WEBHOOK = bad; await assert.rejects(run(W1), /not a Discord webhook/); }
  assert.equal(posts.length, 0); assert.equal(plain('a_b\u202e*c*'), 'a\\_b\\*c\\*');
  env.DB.close();
});
