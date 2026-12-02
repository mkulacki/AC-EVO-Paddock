// TL8: weekly challenges and setups shared with board laps (leaderboard/worker.js + migration 0005), on the local board
// with a scratch database; Steam is faked. Nothing goes to the internet or the live board.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import zlib from 'node:zlib';
import { isolate } from './helpers.js';

const env = isolate('tl8');
const worker = await import('../leaderboard/worker.js');
const { serve } = await import('../leaderboard/local.mjs');
const telc = await import('../src/telcodec.js');

const STEAM_LOGIN = 'https://steamcommunity.com/openid/login';
async function fakeSteam(url, opts = {}) {
  if (url === STEAM_LOGIN && opts.method === 'POST') return new Response(`ns:http://specs.openid.net/auth/2.0\nis_valid:${new URLSearchParams(opts.body).get('openid.sig') === 'good'}\n`);
  const m = /profiles\/(\d+)\/\?xml=1$/.exec(String(url));
  if (m) return new Response(`<profile><steamID><![CDATA[Driver ${m[1].slice(-2)}]]></steamID></profile>`);
  throw new Error(`unexpected fetch ${url}`);
}
const ADMIN = '76561198000000001', D2 = '76561198000000002', D3 = '76561198000000003';
const server = await serve({ port: 0, file: path.join(env.dir, 'board.db'), fetchImpl: fakeSteam, admins: ADMIN });
const URL0 = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
let ipN = 0;
const tokens = {};
async function tokenFor(steamId) {
  if (tokens[steamId]) return tokens[steamId];
  const ip = `10.1.0.${++ipN}`, state = crypto.randomBytes(16).toString('hex');
  const r1 = await fetch(`${URL0}/v1/auth/steam?${new URLSearchParams({ return: 'http://127.0.0.1:9/cb', state })}`, { redirect: 'manual' });
  const returnTo = new URL(r1.headers.get('location')).searchParams.get('openid.return_to');
  const back = new URL(returnTo), claimed = `https://steamcommunity.com/openid/id/${steamId}`;
  for (const [k, v] of Object.entries({ 'openid.ns': 'http://specs.openid.net/auth/2.0', 'openid.mode': 'id_res', 'openid.op_endpoint': STEAM_LOGIN,
    'openid.claimed_id': claimed, 'openid.identity': claimed, 'openid.return_to': returnTo, 'openid.sig': 'good' })) back.searchParams.set(k, v);
  const r2 = await fetch(back, { redirect: 'manual', headers: { 'cf-connecting-ip': ip } });
  const code = new URL(r2.headers.get('location')).searchParams.get('code');
  const t = await (await fetch(`${URL0}/v1/auth/token`, { method: 'POST', headers: { 'cf-connecting-ip': ip }, body: JSON.stringify({ code }) })).json();
  return (tokens[steamId] = t.token);
}
const post = async (who, p, body) => fetch(`${URL0}${p}`, { method: 'POST', headers: who ? { authorization: `Bearer ${await tokenFor(who)}` } : {}, body: JSON.stringify(body) });
const get = async (p) => (await fetch(`${URL0}${p}`)).json();
const NOW = Date.now();
const lap = (o = {}) => ({ ref: `r${Math.random()}`, track: 'Monza', layout: 'GP', car: 'Huracan GT3', valid: true, lapMs: 108000, sectors: [36000, 40000, 32000],
  airC: 24, roadC: 31, game: '0.9', app: '0.9.0', drivenAt: NOW - 1000, ...o });
const SETUP = '{"carModel":"huracan_gt3","values":[1,2,3]}';
const gzB64 = (s) => zlib.gzipSync(Buffer.from(s)).toString('base64');

test('isoWeek: Monday-start weeks, the Thursday decides the year', () => {
  assert.equal(worker.isoWeek(Date.UTC(2026, 11, 2)).week, '2026-W49');
  assert.equal(worker.isoWeek(Date.UTC(2027, 0, 1)).week, '2026-W53');
  assert.equal(worker.isoWeek(Date.UTC(2024, 11, 30)).week, '2025-W01');
  const w = worker.isoWeek(Date.UTC(2026, 11, 2, 15));
  assert.equal(new Date(w.start).getUTCDay(), 1);
  assert.equal(w.end - w.start, 7 * 86400e3);
});

test('setups go with laps: stored when valid, read back, flagged on the board, too large refused', async () => {
  let r = await (await post(D2, '/v1/laps', lap({ lapMs: 107000, sectors: [36000, 39000, 32000], setup: { name: 'Quali', data: gzB64(SETUP) } }))).json();
  assert.equal(r.ok, true, JSON.stringify(r));
  r = await (await post(D3, '/v1/laps', lap({ lapMs: 107500, sectors: [36000, 39500, 32000], setup: { stock: true, name: 'Default' } }))).json();
  assert.equal(r.ok, true);
  r = await (await post(D3, '/v1/laps', lap({ setup: { data: 'x'.repeat(70000) } }))).json();
  assert.match(r.error, /setup too large/);
  const b = await get('/v1/board?track=Monza&layout=GP&car=Huracan%20GT3');
  const row = b.rows.find((x) => x.driver === D2);
  assert.equal(row.setup, true);
  const s = await get(`/v1/setup?lap=${row.lapId}`);
  assert.equal(s.name, 'Quali');
  assert.equal(zlib.gunzipSync(Buffer.from(s.data, 'base64')).toString(), SETUP);
  const stock = await get(`/v1/setup?lap=${b.rows.find((x) => x.driver === D3).lapId}`);
  assert.equal(stock.stock, true);
  // hidden with its lap, deleted with it
  await post(ADMIN, '/v1/admin/moderate', { lapId: row.lapId, action: 'hide', reason: 'test' });
  assert.equal((await get(`/v1/setup?lap=${row.lapId}`)).ok, false);
  await post(ADMIN, '/v1/admin/moderate', { lapId: row.lapId, action: 'show', reason: 'test' });
  await post(D2, '/v1/laps/delete', { lapId: row.lapId });
  assert.equal((await get(`/v1/setup?lap=${row.lapId}`)).ok, false);
});

test('weekly challenge: the rotation picks a busy board; its board is this week\'s laps; a moderator can set it', async () => {
  await post(D2, '/v1/laps', lap({ lapMs: 106000, sectors: [35000, 39000, 32000] }));
  const c = await get(`/v1/challenge?me=${D2}`);
  assert.equal(c.ok, true);
  assert.equal(c.challenge.track, 'Monza');
  assert.equal(c.challenge.source, 'auto');
  assert.equal(c.challenge.current, true);
  assert.ok(c.rows.length >= 2);
  assert.equal(c.rows[0].lapMs, 106000);
  assert.equal(c.rows.find((x) => x.me)?.driver, D2);
  // the same challenge all week
  assert.equal((await get('/v1/challenge')).challenge.week, c.challenge.week);
  // a moderator sets next week's; it is logged
  assert.equal((await post(D2, '/v1/admin/challenge', { track: 'Spa', car: 'X' })).status, 403);
  const next = worker.isoWeek(NOW + 7 * 86400e3).week;
  const set = await (await post(ADMIN, '/v1/admin/challenge', { week: next, track: 'Spa', layout: 'GP', car: 'Huracan GT3', reason: 'special' })).json();
  assert.equal(set.week, next);
  const nc = await get(`/v1/challenge?week=${next}`);
  assert.equal(nc.challenge.track, 'Spa');
  assert.equal(nc.challenge.source, 'admin');
  assert.equal(nc.rows.length, 0);
  const logR = await fetch(`${URL0}/v1/admin/log`, { headers: { authorization: `Bearer ${await tokenFor(ADMIN)}` } });
  assert.ok((await logR.json()).entries.some((e) => e.action === 'challenge'));
});

test('the app sends the setup only with the switch on; stock setups as Stock; telcodec untouched', async () => {
  const lb = await import('../src/leaderboard.js');
  const base = { id: 1, recorded_at: NOW, track: 'Monza', layout: 'GP', car: 'Huracan GT3', valid: 1, lap_time_ms: 108000, cond: JSON.stringify({ game: '0.9' }), data: null };
  assert.equal(lb.lapSetup({ ...base, setup_info: null }), undefined);
  assert.equal(lb.lapSetup({ ...base, setup_name: 'Standard', setup_info: JSON.stringify({ id: null }) }), undefined);
  assert.deepEqual(lb.lapSetup({ ...base, setup_name: 'Default', setup_info: JSON.stringify({ stock: { state: 'stock', name: 'Default' } }) }), { stock: true, name: 'Default' });
  assert.equal(lb.lapSetup({ ...base, setup_name: 'Mine', setup_info: JSON.stringify({ id: 'missing-file' }) }), undefined, 'a deleted file: the lap goes without it');
  assert.ok(telc.TEL_VERSION >= 1);
});
