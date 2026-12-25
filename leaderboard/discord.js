// Posts to a Discord channel (the DISCORD_WEBHOOK secret; without it nothing happens): somebody took a first place from
// somebody else, and every Monday last week's result with the new challenge. Runs on a timer (wrangler.toml), one
// message per run at most. What was posted is remembered in the table `announced` (migration 0008).
// Only laps whose telemetry passed the checks and that raised no flag are announced: a message cannot be taken back by
// hiding the lap later. Names are Steam names, typed by anyone: never markup, never a mention.
import { lapTime, cardUrl } from './share.js';

const SITE = 'https://curbandapex.com', COLOUR = 0x00e5ff;
const HOOK_RE = /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const SETTLE_MS = 60_000;          // laps younger than this wait for the next run (they may still be being stored)
const BACKLOG_MS = 24 * 3600_000;  // after a pause, older laps are not announced any more
const BOARDS = 12, EMBEDS = 10;    // boards looked at per run (D1 allows 50 queries a request); embeds Discord takes

/** Text that Discord shows as typed. */
export const plain = (s) => String(s ?? '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 60).replace(/[\\*_~`|<>[\]#@:]/g, '\\$&') || 'A driver';
const secs = (ms) => `${(ms / 1000).toFixed(3)} s`;
const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')).toString();
const where = (x) => plain(`${x.track} ${x.layout}`.trim());

/** First places that changed hands with a lap received after `from`, up to `to`. */
async function newFirsts(env, src, from, to, now) {
  const only = src.onlyLatest(await src.latestGame(env.DB, now));
  const { results: boards } = await env.DB.prepare(`SELECT track_key, layout_key, car_key, MAX(received_at) AS at FROM laps WHERE hidden = 0 AND received_at > ? AND received_at <= ?${only}
    GROUP BY track_key, layout_key, car_key ORDER BY at DESC LIMIT ?`).bind(from, to, BOARDS).all();
  const out = [], best = `SELECT l.*, COALESCE(p.name, l.player_name) AS name FROM laps l LEFT JOIN players p ON p.steam_id = l.player_id
    WHERE l.hidden = 0 AND l.track_key = ? AND l.layout_key = ? AND l.car_key = ? AND l.received_at <= ?${only.replace('game', 'l.game')} ORDER BY l.lap_ms, l.received_at LIMIT 1`;
  for (const b of boards) {
    const key = [b.track_key, b.layout_key, b.car_key], top = await env.DB.prepare(best).bind(...key, to).first();
    if (!top || top.received_at <= from || top.flags || !['telemetry', 'reviewed'].includes(top.tier)) continue;
    const old = await env.DB.prepare(best).bind(...key, from).first();
    if (old && old.player_id !== top.player_id) out.push({ top, old });
  }
  return out;
}
const firstEmbed = ({ top, old }) => {
  const race = { a: top.id, b: old.id }, duel = !!old.has_tel;
  return { color: COLOUR, title: `${plain(top.name)} takes first place at ${where(top)}`, url: duel ? `${SITE}/race?${q(race)}` : `${SITE}/board?${q({ track: top.track, layout: top.layout, car: top.car })}`,
    description: `${plain(top.car)}: **${lapTime(top.lap_ms)}**, ${secs(old.lap_ms - top.lap_ms)} faster than ${plain(old.name)}.${duel ? ' Open the link to watch the two laps race.' : ''}`,
    image: { url: cardUrl(SITE, 'race', race, `${top.id}-${old.id}`) } };
};

/** Monday's embeds: last week's result (when anyone drove) and the new challenge. */
async function weekEmbeds(env, src, now) {
  const db = env.DB, c = await src.challengeOf(db, now), out = [];
  const last = await src.challengeOf(db, now, src.isoWeek(now - 7 * 86_400_000).week), rows = last ? await src.challengeRows(db, last) : [];
  if (rows.length) {
    const s = await src.seasonOfWeeks(db, last.ends_at - 1, src.seasonOf(last.starts_at).n), lead = s.standings[0]; // the season as it stood when that week ended
    out.push({ color: COLOUR, title: `${plain(rows[0].name)} wins the week at ${where(last)}`, url: `${SITE}/challenge?${q({ week: last.week })}`,
      description: `${rows.slice(0, 3).map((r, i) => `${i + 1}\\. ${plain(r.name)} **${lapTime(r.lapMs)}** (${r.points} points)`).join('\n')}${lead ? `\n\n${plain(lead.name)} ${last.ends_at >= s.endsAt ? 'wins' : 'leads'} season ${s.n} with ${lead.points} points.` : ''}` });
  }
  if (c) {
    out.push({ color: COLOUR, title: `New weekly challenge: ${where(c)}`, url: `${SITE}/challenge?${q({ week: c.week })}`,
      description: `${plain(c.car)}. Your best lap until Sunday, midnight UTC counts, also when it is not your personal best.`, image: { url: cardUrl(SITE, 'challenge', { week: c.week }, c.week) } });
  }
  return out;
}

/** One run: gives back how many embeds were posted. State moves on only after Discord took the message, so a failed run is tried again. */
export async function announce(env, now, src) {
  const hook = String(env.DISCORD_WEBHOOK || '').trim();
  if (!hook) return 0;
  if (!HOOK_RE.test(hook)) throw new Error('DISCORD_WEBHOOK is not a Discord webhook address');
  const { results } = await env.DB.prepare('SELECT k, v FROM announced').all(), was = Object.fromEntries(results.map((r) => [r.k, r.v]));
  const save = (k, v) => env.DB.prepare('INSERT INTO announced (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v').bind(k, String(v)).run();
  const to = now - SETTLE_MS, week = src.isoWeek(now);
  // the first run only remembers where it starts: nothing that happened before is announced
  if (was.upTo == null) { await save('upTo', to); await save('week', week.week); return 0; }
  const monday = was.week !== week.week && now >= week.start + src.lateMs; // the last week's result is final
  const embeds = monday ? await weekEmbeds(env, src, now) : [];
  embeds.push(...(await newFirsts(env, src, Math.max(Number(was.upTo), now - BACKLOG_MS), to, now)).slice(0, EMBEDS - embeds.length).map(firstEmbed));
  if (embeds.length) {
    const r = await (env.FETCH || fetch)(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'Curb & Apex', allowed_mentions: { parse: [] }, embeds }) });
    if (!r.ok) throw new Error(`Discord answered HTTP ${r.status}`); // never the address: it is a secret
  }
  await save('upTo', to);
  if (monday) await save('week', week.week);
  return embeds.length;
}
