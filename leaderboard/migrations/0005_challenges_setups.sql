-- 2026-12-02 (TL8): weekly challenges and setups shared with board laps. Adds two tables; nothing existing changes.
-- NOT applied to the live database (needs approval). Order: PL10 first (backup, 0003 once, RATE_SALT, deploy, 0004),
-- then a backup and this file once:
--   npm run wrangler -- d1 execute acevo-paddock-leaderboard --remote --file migrations/0005_challenges_setups.sql
-- then deploy the TL8 worker.js. Tested on the local board only (npm run board, test/tl8-challenges.test.js).

-- one challenge per ISO week ('2026-W49'): a track, layout and car; 'auto' = picked by the rotation, 'admin' = set by
-- a moderator (recorded in the moderation trail). Its board is the laps received during the week.
CREATE TABLE IF NOT EXISTS challenges (
  id INTEGER PRIMARY KEY, week TEXT NOT NULL UNIQUE, track TEXT NOT NULL, layout TEXT NOT NULL, car TEXT NOT NULL,
  starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, source TEXT NOT NULL DEFAULT 'auto', created_at INTEGER NOT NULL
);

-- a setup shared with a lap (voluntary, per lap): the .carsetup file gzip + base64, at most 64 KB unpacked; stock =
-- the game's own setup (labelled "Stock"). Goes with its lap: hidden with it, deleted with it.
CREATE TABLE IF NOT EXISTS lap_setups (
  lap_id INTEGER PRIMARY KEY, name TEXT, stock INTEGER NOT NULL DEFAULT 0, data TEXT, bytes INTEGER, created_at INTEGER NOT NULL
);
