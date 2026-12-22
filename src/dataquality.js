// Data quality (TL1): how good the recorded data is, from three checks Curb & Apex makes by itself:
//   rates   how often the game updates its shared memory (src/rateprobe.js), live and as last remembered
//   timing  per lap, the game's official lap time against its running timer, the end of the trace, and speed against
//           distance (src/recorder.js Recorder.timing), from laps.cond.timing
//   g       the game's G readings against G worked out from speed and the driven line (src/gcalc.js), laps.cond.gcheck
// Pure: the server hands it the numbers (no game, network or file access here).
import { verdict as rateVerdict, ENOUGH_S } from './rateprobe.js';
import { summarise as gSummary, AGREE } from './gcalc.js';

const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// a jump of the typical official-vs-running gap this big after a game update is flagged (a format or timing change)
export const TIMING_JUMP_MS = 40;
export const TIMING_OK_MS = 20; // within about a frame

/** conds: [{game, timing, gcheck}] newest first (laps.cond of own laps). */
export function timingSummary(conds) {
  const t = conds.filter((c) => c?.timing);
  if (!t.length) return { laps: 0, state: 'unknown', text: 'No lap with a timing check yet: drive a few laps.' };
  const game = t.filter((c) => c.timing.src === 'game').length;
  const gaps = t.map((c) => c.timing.gapMs).filter(Number.isFinite).map(Math.abs);
  const ends = t.map((c) => c.timing.endMs).filter(Number.isFinite);
  const dist = t.map((c) => c.timing.distPct).filter(Number.isFinite);
  const out = { laps: t.length, official: game, medianGapMs: median(gaps), worstGapMs: gaps.length ? Math.max(...gaps) : null,
    medianEndMs: median(ends), medianDistPct: median(dist) == null ? null : Math.round(median(dist) * 100) / 100, jump: null };
  // per game version: the newest version's typical gap against the one before it
  const byGame = new Map();
  for (const c of t) { const k = c.game ?? '?'; if (!byGame.has(k)) byGame.set(k, []); if (Number.isFinite(c.timing.gapMs)) byGame.get(k).push(Math.abs(c.timing.gapMs)); }
  const versions = [...byGame.keys()];
  if (versions.length >= 2) {
    const [now, before] = versions.map((v) => median(byGame.get(v)));
    if (now != null && before != null && now - before > TIMING_JUMP_MS) out.jump = { game: versions[0], before: versions[1], nowMs: now, beforeMs: before };
  }
  const estimate = t.length - game;
  out.state = out.jump ? 'warn' : (out.medianGapMs ?? 0) > TIMING_OK_MS || estimate > t.length / 4 || Math.abs(out.medianDistPct ?? 0) > 2 ? 'warn' : 'ok';
  out.text = [
    `${game} of ${t.length} laps timed by the game's official lap time${estimate ? ` (${estimate} by its running timer: the official time did not arrive)` : ''}.`,
    out.medianGapMs != null ? `Official time against the running timer at the line: typically ${Math.round(out.medianGapMs)} ms, at most ${Math.round(out.worstGapMs)} ms.` : '',
    out.medianDistPct != null ? `Speed against distance over a lap: ${out.medianDistPct > 0 ? '+' : ''}${out.medianDistPct} % (near 0 = they agree).` : '',
    out.jump ? `Since game ${out.jump.game} the gap grew from ${Math.round(out.jump.beforeMs)} ms to ${Math.round(out.jump.nowMs)} ms: the game update may have changed its timing.` : '',
  ].filter(Boolean).join(' ');
  return out;
}

export function gSummaryText(conds) {
  const s = gSummary(conds.map((c) => c?.gcheck));
  const text = s.verdict === 'none' ? 'No lap checked yet: drive a lap over 40 km/h.'
    : s.verdict === 'agrees' ? `The game's G readings agree with G worked out from speed and the driven line on ${s.agree} of ${s.laps} laps${s.latSign === -1 ? ' (the game counts lateral G the other way round)' : ''}.`
    : s.verdict === 'differs' ? `The game's G readings do not agree with G worked out from speed and the driven line (${s.agree} of ${s.laps} laps agree). Curb & Apex uses the worked-out G.`
    : `The game's G readings agree with the worked-out G on ${s.agree} of ${s.laps} laps only. Curb & Apex uses the worked-out G.`;
  return { ...s, state: s.verdict === 'agrees' ? 'ok' : s.verdict === 'none' ? 'unknown' : 'warn', text, limits: AGREE };
}

/** {rates, timing, g}: rates from the live probe when it has enough, else the remembered measurement. */
export function build({ liveRates = null, savedRates = null, conds = [] } = {}) {
  const useLive = liveRates && liveRates.seconds >= ENOUGH_S;
  const r = useLive ? liveRates : savedRates;
  return {
    rates: { ...(r || {}), live: !!useLive, ...rateVerdict(r) },
    timing: timingSummary(conds),
    g: gSummaryText(conds),
  };
}
