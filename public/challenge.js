// Weekly challenge (TL8): one car and track for the week, its own board (laps sent during the week), on Home and on
// the Leaderboards page. Start = the Race tab's practice start (90 minutes, clear weather, optimum grip), as "Beat it".
import { esc, api, post, fmt, fmtGap, prettyName } from './util.js';

const left = (ms) => { const h = Math.max(0, Math.round(ms / 3600e3)); return h >= 48 ? `${Math.round(h / 24)} days left` : `${h} h left`; };

export async function mountChallenge(el, { compact = false } = {}) {
  let d;
  try { d = await api(`/api/board/challenge${compact ? '?auto=1' : ''}`); } catch { el.hidden = true; return; } // offline or an older board: no card
  const c = d.challenge;
  if (!c || !el.isConnected) { el.hidden = true; return; }
  el.hidden = false;
  const rows = d.rows || [], me = rows.findIndex((r) => r.me), lead = rows[0]?.lapMs;
  const shown = compact ? rows.slice(0, 3) : rows.slice(0, 10);
  el.innerHTML = `<div class="row ch-head"><div><span class="ch-tag">Weekly challenge</span> <b>${esc(prettyName(c.track))}${c.layout ? ` ${esc(prettyName(c.layout))}` : ''}</b> · ${esc(prettyName(c.car))}
      <div class="muted s">${esc(c.week)} · ${left(c.endsAt - Date.now())} · ${rows.length} driver${rows.length === 1 ? '' : 's'}${me >= 0 ? ` · you are P${me + 1}` : ''}${c.source === 'admin' ? ' · picked by the moderators' : ''}</div></div>
      <span class="spacer"></span><button class="primary go" id="chStart" title="Start a practice session on this car and track in AC EVO now (90 minutes, clear weather, optimum grip). Your laps count when you share them (Leaderboards → Settings).">Beat it!</button></div>
    ${shown.length ? `<table class="lb ch-table"><tbody>${shown.map((r, i) => `<tr class="${r.me ? 'lb-me' : ''}"><td><span class="lb-pos${i < 3 ? ` p${i + 1}` : ''}">${i + 1}</span></td><td>${esc(r.name || 'Driver')}${r.me ? ' <span class="muted">(you)</span>' : ''}</td><td class="mono"><b>${fmt(r.lapMs)}</b></td><td class="mono muted">${i ? fmtGap(r.lapMs - lead) : ''}</td></tr>`).join('')}
      ${compact && me >= 3 ? `<tr class="lb-me"><td><span class="lb-pos">${me + 1}</span></td><td>${esc(rows[me].name)} <span class="muted">(you)</span></td><td class="mono"><b>${fmt(rows[me].lapMs)}</b></td><td class="mono muted">${fmtGap(rows[me].lapMs - lead)}</td></tr>` : ''}</tbody></table>`
      : '<p class="muted s" style="margin:6px 0 0">No laps yet this week: be the first.</p>'}`;
  el.querySelector('#chStart').onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try {
      let g = null; try { g = await api('/api/race/status'); } catch { /* unknown: just try */ }
      if (g?.inSession && !confirm('A session is running in the game.\n\nEnd it and start the challenge?')) { b.disabled = false; return; }
      await post('/api/race/hotlap', { track: c.track, layout: c.layout, car: c.car, endSession: !!g?.inSession });
      location.hash = '#/race';
    } catch (err) { b.disabled = false; alert(`Could not start the session: ${err.message}`); }
  };
}
