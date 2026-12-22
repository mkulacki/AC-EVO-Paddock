-- 2026-12-22: driving aids per lap, for the TC off and PRO boards. Laps stored before have none ("not known") and are
-- only on the boards for all laps; the app sends its best laps once more, with their aids.
-- Run ONCE (the ALTER TABLE fails a second time on D1), and BEFORE deploying the worker.js that writes these columns:
--   npm run wrangler -- d1 execute acevo-paddock-leaderboard --remote --file migrations/0007_aids.sql
ALTER TABLE laps ADD COLUMN aids TEXT;        -- JSON {tc, abs, esc}: the highest level during the lap; null = the car has no such aid
ALTER TABLE laps ADD COLUMN aid_class TEXT;   -- pro | pro-fixed | assisted (src/aids.js classify), null = not known
ALTER TABLE laps ADD COLUMN tc_off INTEGER;   -- 1 = driven without traction control, null = not known
