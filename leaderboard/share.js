// What a link to the website shows when it is posted (Discord, forums, chats): each board, driver, race and weekly
// challenge gets its own title, text and picture. sharedPage() writes them into the page's <head> on the server, because
// the programs that read them run no scripts; card() answers /card.png with the picture (card.js).
// Names come from the database, never from the address: an address that matches nothing gets the plain page.
import { decodeTel, fromBase64 } from '../src/telcodec.js';
import { drawCard } from './card.js';

const escAttr = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const lapTime = (ms) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}`;
const secs = (ms) => `${(Math.abs(ms) / 1000).toFixed(3)} s`;
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')).toString();
const lapId = (v) => (/^[1-9]\d{0,9}$/.test(v ?? '') ? Number(v) : null);
const TEL_BYTES = 524288; // the largest unpacked telemetry the server takes (worker.js LIMIT.telRaw)
const PARTS = 24;         // pieces of the track coloured by the faster lap
const who = (name) => name || 'A driver';

/** A shown lap by its id, or null (none, or hidden). */
const lapRow = (env, id) => (id ? env.DB.prepare(`SELECT l.id, l.track, l.layout, l.car, l.lap_ms, l.has_tel, l.player_id, COALESCE(p.name, l.player_name) AS name
  FROM laps l LEFT JOIN players p ON p.steam_id = l.player_id WHERE l.id = ? AND l.hidden = 0`).bind(id).first() : null);
/** A lap's telemetry unpacked, or null. */
async function telOf(env, src, id) {
  const r = id && await env.DB.prepare('SELECT t.data FROM telemetry t JOIN laps l ON l.id = t.lap_id WHERE t.lap_id = ? AND l.hidden = 0').bind(id).first();
  try { return r ? decodeTel(await src.gunzip(fromBase64(r.data), TEL_BYTES)) : null; } catch { return null; }
}
const withLine = async (env, src, rows) => telOf(env, src, rows.find((r) => r.tel)?.lapId);

/** What each kind of page says. Gives {title, text, v (changes when the picture does), draw()} or null. */
const KINDS = {
  async board(p, env, now, src) {
    const track = p.get('track')?.trim(), car = p.get('car')?.trim(), cls = p.get('class')?.trim().toUpperCase();
    if (!track || (!car && !cls)) return null;
    const rows = await src.bestPerDriver(env.DB, { track, layout: p.get('layout')?.trim() ?? '', car, cls: car ? null : cls, game: p.get('game') === 'all' ? null : 'latest' }, 500), top = rows[0];
    if (!top) return null;
    const place = `${top.track} ${top.layout}`.trim(), what = car ? top.car : `${top.carClass} class`, drivers = count(rows.length, 'driver');
    return {
      title: `${place}, ${what}: ${lapTime(top.lapMs)}`, text: `Fastest lap: ${lapTime(top.lapMs)} by ${who(top.name)}${car ? '' : ` in the ${top.car}`}. ${drivers} so far. Can you beat it?`, v: `${top.lapId}-${rows.length}`,
      draw: async () => ({ label: 'Leaderboard', title: place, sub: what, big: lapTime(top.lapMs), by: `by ${who(top.name)}`, foot: `${drivers} so far. Can you beat it?`, line: await withLine(env, src, rows) }),
    };
  },
  async driver(p, env, now, src) {
    const id = p.get('id') ?? '', d = /^\d{17}$/.test(id) && await src.driverBoards(env, id);
    if (!d || !d.boards.length) return null;
    const boards = `On ${count(d.boards.length, 'leaderboard')}`, wins = d.boards.filter((b) => b.rank === 1 && b.of > 1).length, best = [...d.boards].sort((a, b) => (b.of - b.rank) - (a.of - a.rank) || a.rank - b.rank)[0];
    const top = `Place ${best.rank} of ${best.of} at ${best.track} ${best.layout}`.trim();
    return { title: who(d.name), text: `${boards}${wins ? `, ${count(wins, 'first place')} against others` : ''}. ${top} in the ${best.car}.`, v: `${d.boards.length}-${best.rank}-${best.of}-${best.lapMs}`,
      draw: async () => ({ label: 'Driver', title: who(d.name), sub: `${boards}${wins ? `, ${count(wins, 'first place')} against others` : ''}`, big: lapTime(best.lapMs), by: top, foot: best.car }) };
  },
  async race(p, env, now, src) {
    const [a, b] = await Promise.all([lapRow(env, lapId(p.get('a'))), lapRow(env, lapId(p.get('b')))]);
    if (!a) return null;
    const place = `${a.track} ${a.layout}`.trim();
    if (!b || b.id === a.id || b.track !== a.track || b.layout !== a.layout) {
      return { title: `${who(a.name)} at ${place}: ${lapTime(a.lap_ms)}`, text: `Watch the lap in the ${a.car}.`, v: a.id,
        draw: async () => ({ label: 'Watch the lap', title: place, sub: a.car, big: lapTime(a.lap_ms), by: `by ${who(a.name)}`, line: await telOf(env, src, a.id) }) };
    }
    const gap = a.lap_ms === b.lap_ms ? 'The same lap time' : `${secs(a.lap_ms - b.lap_ms)} between them`;
    return { title: `${who(a.name)} against ${who(b.name)} at ${place}`, text: `${lapTime(a.lap_ms)} against ${lapTime(b.lap_ms)}. Watch the two laps race.`, v: `${a.id}-${b.id}`,
      draw: async () => {
        const [ta, tb] = await Promise.all([telOf(env, src, a.id), telOf(env, src, b.id)]), parts = ta && tb && fasterParts(ta, tb);
        return { label: 'Lap against lap', title: place, sub: a.car === b.car ? a.car : `${a.car} against ${b.car}`, duel: [{ name: a.name, time: lapTime(a.lap_ms) }, { name: b.name, time: lapTime(b.lap_ms) }],
          gap, foot: parts ? 'The colours show who was faster where' : null, line: tb || ta, parts };
      } };
  },
  async challenge(p, env, now, src) {
    const week = p.get('week'), c = (!week || /^\d{4}-W\d{2}$/.test(week)) && await src.challengeOf(env.DB, now, week);
    if (!c || c.starts_at > now) return null;
    const rows = await src.challengeRows(env.DB, c), top = rows[0], place = `${c.track} ${c.layout}`.trim(), open = now < c.ends_at, drivers = count(rows.length, 'driver');
    const until = open ? 'Open until Sunday, midnight UTC' : 'This week is over';
    return { title: `Weekly challenge: ${place}, ${c.car}`, text: top ? `${open ? 'To beat' : 'Won with'}: ${lapTime(top.lapMs)} by ${who(top.name)}. ${drivers}. ${until}.` : `Nobody has set a time yet. ${until}.`, v: `${c.week}-${top?.lapId ?? 0}-${rows.length}-${open ? 1 : 0}`,
      draw: async () => ({ label: 'Weekly challenge', title: place, sub: c.car, ...(top ? { big: lapTime(top.lapMs), by: `by ${who(top.name)}` } : { by: open ? 'Set the first time' : 'Nobody drove' }), foot: `${rows.length ? `${drivers}. ` : ''}${until}`,
        line: await withLine(env, src, rows.length ? rows : await src.bestPerDriver(env.DB, { track: c.track, layout: c.layout, car: c.car }, 20)) }) };
  },
};
/** The track in pieces, each in the colour of the lap that was faster there (cyan: the first); null when the laps do not match. */
export function fasterParts(a, b) {
  if (a.step !== b.step || Math.abs(a.n - b.n) > 0.01 * b.n) return null;
  const last = Math.min(a.n, b.n) - 1;
  return Array.from({ length: PARTS }, (_, i) => {
    const from = Math.round((i * last) / PARTS), to = Math.round(((i + 1) * last) / PARTS);
    return { from, to, colour: a.t[to] - a.t[from] <= b.t[to] - b.t[from] ? 'cyan' : 'ink' };
  });
}

/** The parameters each kind of page is about. */
const PARAMS = { board: ['track', 'layout', 'car', 'class', 'game'], driver: ['id'], race: ['a', 'b'], challenge: ['week'] };
/** The address of the picture for a page: kind and its parameters; v changes with the picture, so chats fetch it again. */
export const cardUrl = (origin, kind, params, v) => `${origin}/card.png?${q({ kind, ...params, v })}`;

// As in site/_headers: Cloudflare adds those to files it serves itself, not to pages that pass through here.
export const PAGE_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
};
/** One of the pages above with its own title and preview; null = not such a page. Any trouble: the plain page. */
export async function sharedPage(url, env, now, src) {
  const kind = url.pathname.slice(1);
  if (!Object.hasOwn(KINDS, kind)) return null;
  const r = await env.ASSETS.fetch(new Request(`${url.origin}${url.pathname}`));
  let html = await r.text(), info = null;
  if (r.ok) { try { info = await KINDS[kind](url.searchParams, env, now, src); } catch (e) { console.error(`preview: ${e.message}`); } }
  if (info) {
    const title = escAttr(`${info.title} · Curb & Apex`), text = escAttr(info.text), params = Object.fromEntries(PARAMS[kind].map((k) => [k, url.searchParams.get(k)]));
    const set = (re, v) => { html = html.replace(re, (_, a, b) => `${a}${v}${b}`); };
    set(/(<title>)[^<]*(<\/title>)/, title);
    set(/(<meta name="description" content=")[^"]*(")/, text); set(/(<meta property="og:description" content=")[^"]*(")/, text);
    set(/(<meta property="og:title" content=")[^"]*(")/, title); set(/(<meta property="og:image" content=")[^"]*(")/, escAttr(cardUrl(url.origin.replace(/^http:(?!\/\/(127\.|localhost))/, 'https:'), kind, params, info.v)));
  }
  const headers = new Headers({ ...PAGE_HEADERS, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate' });
  return new Response(html, { status: r.status, headers });
}

/** GET /card.png: the picture. Kept an hour (Cloudflare's cache works on curbandapex.com, not on workers.dev). */
export async function card(url, env, now, src) {
  const kind = url.searchParams.get('kind'), cache = globalThis.caches?.default, key = new Request(url.toString());
  const hit = await cache?.match(key);
  if (hit) return hit;
  const info = Object.hasOwn(KINDS, kind ?? '') ? await KINDS[kind](url.searchParams, env, now, src) : null;
  if (!info) return new Response('No such picture', { status: 404, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
  const r = new Response(await drawCard(await info.draw()), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' } });
  await cache?.put(key, r.clone());
  return r;
}
