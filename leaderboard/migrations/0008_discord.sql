-- 2026-12-25: what the Discord messages (discord.js) have posted already: 'upTo' = laps received until this time,
-- 'week' = the last weekly challenge posted. One new table, nothing existing changes; safe to run more than once.
-- Run it before setting the DISCORD_WEBHOOK secret (without the table nothing is posted, everything else works):
--   npm run wrangler -- d1 execute acevo-paddock-leaderboard --remote --file migrations/0008_discord.sql
CREATE TABLE IF NOT EXISTS announced (k TEXT PRIMARY KEY, v TEXT NOT NULL);
