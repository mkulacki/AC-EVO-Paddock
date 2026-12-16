-- 2026-12-16 (audit): a car's class is decided by what most drivers sent, not by the first lap stored (worker.js
-- settleClass). sent_class keeps each lap's own vote; laps stored before keep the class they have as their vote.
-- The index serves that vote and the class update, which ask by car alone (no index started with car_key).
-- Run ONCE (the ALTER TABLE fails a second time on D1), and BEFORE deploying the worker.js that writes sent_class:
--   npm run wrangler -- d1 execute acevo-paddock-leaderboard --remote --file migrations/0006_car_key_index.sql
ALTER TABLE laps ADD COLUMN sent_class TEXT;
UPDATE laps SET sent_class = car_class WHERE sent_class IS NULL AND car_class IS NOT NULL;
CREATE INDEX IF NOT EXISTS laps_car_key ON laps (car_key);
