// Simple / Full (2026-12-14). Simple, the default, shows the pages most drivers need (Home, Race, Sessions, Setups,
// Leaderboards, Settings) and hides the rest: CSS on html.simple (public/style.css), the switch in the sidebar
// (public/app.js). Nothing is removed: Full shows everything again, and every page still opens from a link or Ctrl+K.
// Also the "one thing to work on" card that Home and the session page show in Simple: the top finding of the lap
// analysis for one track + car (src/opportunities.js, the same as the first card on #/analysis).
import { esc, api } from './util.js';

const KEY = 'ui.mode';
export const isSimple = () => document.documentElement.classList.contains('simple');
/** 'simple' | 'full' */
export function setMode(mode) {
  const simple = mode !== 'full';
  document.documentElement.classList.toggle('simple', simple);
  try { localStorage.setItem(KEY, simple ? 'simple' : 'full'); } catch { /* private mode: for this page only */ }
}

// the headline without the corner's name in front (the card shows the name already)
const headOf = (t) => (t.headline.startsWith(`${t.name}: `) ? t.headline.slice(t.name.length + 2) : t.headline);

/**
 * Fills el with the biggest repeatable gain for a track + car. combo: {track, layout, car}. Only in Simple (the
 * analysis takes a moment; Full has the Analysis page for it).
 */
export async function mountOneThing(el, combo, { title = 'One thing to work on' } = {}) {
  if (!el || !combo?.track || !combo?.car || !isSimple()) return;
  el.innerHTML = `<h2>${esc(title)}</h2><p class="muted" style="margin:0"><span class="spinner"></span> Looking at your laps…</p>`;
  let d;
  try { d = await api(`/api/analysis?${new URLSearchParams({ track: combo.track, layout: combo.layout || '', car: combo.car })}`); }
  catch { d = null; }
  if (!el.isConnected) return;
  const t = d?.top?.[0];
  if (!t) {
    el.innerHTML = `<h2>${esc(title)}</h2><p class="muted" style="margin:0">${d ? 'No corner stands out: your laps here are even. Keep driving, and Curb & Apex tells you when one does.'
      : 'Drive a few more valid laps here: Curb & Apex needs 5 passes of a corner to tell where the time is.'}</p>`;
    return;
  }
  const why = t.findings?.[0]?.interpretation;
  el.innerHTML = `<h2>${esc(title)}</h2>
    <p class="ot-corner">${esc(t.name)}</p>
    <p class="ot-head">${esc(headOf(t))}</p>
    ${why ? `<p class="ot-why">${esc(why)}</p>` : ''}
    <div class="simple-actions"><a href="#/compare?laps=${t.links.typicalLapId}&ref=${t.links.fastLapId}&c=${encodeURIComponent(t.name)}"><button class="small">See it on your laps</button></a></div>`;
}
