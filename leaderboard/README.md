# Curb & Apex leaderboard server

A Cloudflare Worker (`worker.js`) with a D1 database (`schema.sql`). Live at
https://acevo-paddock-leaderboard.acevo-paddock.workers.dev (Curb & Apex's default, `src/leaderboard.js` `DEFAULT_URL`).

All commands run from the repo root. Wrangler is pinned in `package.json`; the first run needs `npm run wrangler -- login`.

| What | Command |
|---|---|
| Run it locally (http://127.0.0.1:8787, data in `leaderboard/.local/`) | `npm run board` |
| Publish `worker.js` **and the website** (`site/`), always together | `npm run board:deploy` |
| Create the tables (new database; `schema.sql` only uses `IF NOT EXISTS`) | `npm run board:schema` |
| Query the live database | `npm run wrangler -- d1 execute acevo-paddock-leaderboard --remote --command "SELECT COUNT(*) FROM laps"` |
| Live logs | `npm run wrangler -- tail` |
| Take it offline | `npm run wrangler -- delete` |

## Website (curbandapex.com)

`site/` is the public website: plain HTML, one CSS file and `site.js`, no build step. `site/shared/` holds copies of `public/boardparts.js`
and `src/telcodec.js`: after changing those run `npm run site:shared` (a test checks it). The same Worker serves it: files first, then
`/v1/...`. `npm run board` shows it locally. Live since 2026-12-22 on https://curbandapex.com
(`[[routes]]` in `wrangler.toml`) and on the workers.dev address. Keep `workers_dev = true`: installed apps use that address.

**Weekly challenge.** `/challenge` (`/v1/challenge`, `/v1/season`): a lap counts when it was driven in the week and arrived at most 3 hours after it.
Six weeks make a season; season 1 started with 2026-W49 (`SEASON_1`, `POINTS` in `worker.js`). The rotation does not repeat the last five weeks' boards.

**Race.** `/race?a=<lap>&b=<lap>` plays two shared laps (`site/race.js`). The road is drawn from the laps: the game's own track data must not be published.

**Link previews.** `/board`, `/driver`, `/race` and `/challenge` get their own title and picture on the server (`share.js`; the picture is `/card.png`, drawn by `card.js`
with the outlines in `cardart.js`, made by `make-card-art.mjs`). A picture costs about 10 ms of processor time, near the free plan's limit, and is kept an hour.

**Which addresses reach the Worker** is `run_worker_first` in `wrangler.toml`. `/v1/*` must stay in it: without it a browser that *opens* `/v1/auth/steam`
gets the 404 page and nobody can sign in (seen live 2026-12-25; a plain `curl` does not show it, add `-H "Sec-Fetch-Mode: navigate"`).

**Discord.** Every 10 minutes the Worker posts first places taken from somebody else, and on Mondays last week's result and the new challenge (`discord.js`). To switch it on:
migration 0008, then in Discord *Channel settings → Integrations → Webhooks → New webhook → Copy URL* and `npm run wrangler -- secret put DISCORD_WEBHOOK`.
The first run only remembers where it starts. To switch it off: `secret delete DISCORD_WEBHOOK`. The address is a secret: anyone who has it can post.

**Laps that were never finished.** Until 0.13 the app saved a session restarted in the last 10 % of a lap as a finished lap. The new Worker
refuses them, but the ones already stored stay until a moderator hides them. All 339 laps on the live server were checked 2026-12-22; twelve are hidden (in the moderation trail): ids 72, 97, 98, 105, 128, 136, 137, 143, 144, 153, 178, 187.

**Newest game version.** `game=latest` on `/v1/board`, `/v1/combos` and `/v1/records` keeps to the newest AC EVO version (major.minor, patches together) that at least 3 drivers have laps on; nothing has to be changed when the game updates. The website and the app ask for it by default. Without it every version is returned, as apps up to 0.13 expect.

## Server

Steam sign-in needs no secret (OpenID and the public profile). The one secret is `ADMINS`: the SteamIDs (comma separated) that may see
reports and hide laps: `npm run wrangler -- secret put ADMINS`. It is not in this repo.

Schema changes: `schema.sql` is the first version; every later change is a file in `migrations/`, run once against the live
database in order (`npm run wrangler -- d1 execute acevo-paddock-leaderboard --remote --file migrations/<file>.sql`).
The local runner applies them by itself.

| Migration | What |
|---|---|
| 0002_classes_telemetry_reports | car class boards, light telemetry per lap, reports, hidden laps |
| 0003_integrity | canonical keys, evidence tiers (existing laps: legacy), anomaly flags, moderation trail, suspensions, rate limits. Applied live 2026-12-05. Run **once** (its ALTER TABLE lines fail a second time on D1), before deploying the worker.js that needs it |
| 0004_backfill_keys | fills keys and the legacy tier of laps an older worker stored after 0003; updates only, safe to run any number of times. Applied live 2026-12-05 |
| 0005_challenges_setups | weekly challenges and setups shared with laps (two new tables, nothing existing changes). Applied live 2026-12-05 |
| 0006_car_key_index | each lap's own class vote (sent_class, filled from car_class for the laps already stored) and an index on car_key. Run **once**, **before** deploying the worker.js that writes sent_class (2026-12-16 audit fixes). Applied live 2026-12-16 |
| 0007_aids | driving aids per lap, for the TC off and PRO boards. Run **once**, **before** deploying the worker.js that writes them. Applied live 2026-12-22 |
| 0008_discord | what was posted to Discord already (one new table). Before setting DISCORD_WEBHOOK; safe to run again. Not applied live yet |

PL10 deploy (done 2026-12-05, with 0005 applied before the deploy; kept for a new database): 1. back up (`npm run wrangler -- d1 export acevo-paddock-leaderboard --remote --output backup.sql`),
2. `migrations/0003_integrity.sql` once, 3. `npm run wrangler -- secret put RATE_SALT` (**required**: without it sign-in is refused),
4. `npm run board:deploy` (check `/v1/health`: version 3, `configured.rateSalt: true`), 5. `migrations/0004_backfill_keys.sql`.

Trust model, evidence tiers, moderation and abuse handling: `docs/platform/LEADERBOARD_TRUST.md`. Required secret `RATE_SALT`
(any long random text) salts the IP hashes of the rate limits (local runner: random per start, or `BOARD_RATE_SALT`).
