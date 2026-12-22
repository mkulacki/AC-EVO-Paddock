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

`site/` is the public website: plain HTML, one CSS file and `site.js`, no build step. The same Worker serves it: files first, then
`/v1/...`. `npm run board` shows it locally. Not published yet. To publish it:

1. Add `curbandapex.com` to the Cloudflare account that holds the Worker, and wait until it is active.
2. Back up the database and run migration 0006 (below).
3. Uncomment the `[[routes]]` block in `wrangler.toml` and run `npm run board:deploy`. Keep `workers_dev = true`: installed apps use that address.

It describes the error map and the track guide, so publish it after the release that has them.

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
| 0006_car_key_index | each lap's own class vote (sent_class, filled from car_class for the laps already stored) and an index on car_key. Run **once**, **before** deploying the worker.js that writes sent_class (2026-12-16 audit fixes). Not applied live yet |

PL10 deploy (done 2026-12-05, with 0005 applied before the deploy; kept for a new database): 1. back up (`npm run wrangler -- d1 export acevo-paddock-leaderboard --remote --output backup.sql`),
2. `migrations/0003_integrity.sql` once, 3. `npm run wrangler -- secret put RATE_SALT` (**required**: without it sign-in is refused),
4. `npm run board:deploy` (check `/v1/health`: version 3, `configured.rateSalt: true`), 5. `migrations/0004_backfill_keys.sql`.

Trust model, evidence tiers, moderation and abuse handling: `docs/platform/LEADERBOARD_TRUST.md`. Required secret `RATE_SALT`
(any long random text) salts the IP hashes of the rate limits (local runner: random per start, or `BOARD_RATE_SALT`).
