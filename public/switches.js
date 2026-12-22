// Sidebar "Live" switches (src/switches.js): in-game HUD, desktop overlay, brake spotter (and what it counts down to),
// marking brake points, recording laps, sharing laps online, the HUD's leaderboard target and its layout.
// Every change, wherever it was made (Settings, the game, the tray, another tab), arrives as a "switches" event.
// Folded (the default, 2026-12 UI cleanup): one row of icon switches, lit = on, dim = off, each still one click;
// "All" unfolds the labelled list with the choices (spotter points, HUD target, layout). The collapsed sidebar always
// shows the icon row, upright.
import { esc, api, post } from './util.js';

const ICON = {
  hud: '<rect x="2.5" y="5.5" width="15" height="9" rx="2"/><path d="M6 10h8"/>',
  overlay: '<rect x="2.5" y="3.5" width="15" height="10" rx="1.5"/><path d="M7 17h6M10 13.5V17"/>',
  spotter: '<path d="M3 8v4h3l4 3.5v-11L6 8z"/><path d="M13 7.5a3.5 3.5 0 0 1 0 5M15.2 5.5a6.5 6.5 0 0 1 0 9"/>',
  mark: '<path d="M10 17.5s-5-4.6-5-8.5a5 5 0 0 1 10 0c0 3.9-5 8.5-5 8.5z"/><circle cx="10" cy="9" r="1.8"/>',
  record: '<circle cx="10" cy="10" r="7"/><circle cx="10" cy="10" r="3"/>',
  share: '<path d="M6 15.5H5a3.5 3.5 0 0 1-.4-7A5 5 0 0 1 14.3 7 3.8 3.8 0 0 1 15 15.5h-1"/><path d="M10 16.5v-6M7.8 12.5 10 10.3l2.2 2.2"/>',
  target: '<circle cx="10" cy="10" r="6.5"/><circle cx="10" cy="10" r="2"/><path d="M10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3"/>',
  layout: '<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="11" y="3" width="6" height="6" rx="1"/><rect x="3" y="11" width="14" height="6" rx="1"/>',
};
const svg = (k) => `<svg viewBox="0 0 20 20" aria-hidden="true">${ICON[k]}</svg>`;
const OPEN = 'side.liveOpen'; // the labelled list unfolded (per browser); folded by default

let v = null; // the server's view (src/switches.js)
const box = () => document.getElementById('liveSw');
const listOpen = () => { try { return localStorage.getItem(OPEN) === '1'; } catch { return false; } };
/** One icon switch of the folded row: same key, state and tooltip as its row in the list. */
const icon = (key, ic, label, on, tip, cls = '') => `<button type="button" class="lsw-ico ${on ? 'on' : ''} ${cls}" aria-pressed="${on}" data-sw="${key}" aria-label="${esc(label)}" title="${esc(`${label}: ${on ? 'on' : 'off'}. ${tip}`)}">${svg(ic)}</button>`;

/** One on/off row. key: the server's switch; on: shown state; tip: the tooltip; cls: extra classes (held, warn). */
const toggle = (key, icon, label, on, tip, cls = '') => `<button type="button" class="lsw ${on ? 'on' : ''} ${cls}" role="switch" aria-checked="${on}" data-sw="${key}" title="${esc(tip)}">
  ${svg(icon)}<span class="lbl">${esc(label)}</span><span class="tog" aria-hidden="true"></span></button>`;

function draw() {
  const el = box();
  if (!el || !v) return;
  const held = v.assistOff ? ' held' : '';
  const heldTip = v.assistOff ? ' Held off by “All off” (Alt+Q) for now.' : '';
  // the on/off switches: [key, icon, label, on, tooltip, classes]; each shows as a row (list) and as an icon (folded row)
  const sw = [
    ['hud', 'hud', 'In-game HUD', v.hud, `${v.hud ? 'The Curb & Apex HUD shows in the game. Click to hide it there.' : 'The Curb & Apex HUD is hidden in the game. Click to show it.'}${heldTip}`, held],
    v.overlay === null ? null : ['overlay', 'overlay', 'Desktop overlay', v.overlay, `${v.overlay ? 'The HUD shows over the game window (borderless or windowed only). Click to close it.' : 'Show the HUD in a window over the game (borderless or windowed only; not in exclusive full screen or VR). Ctrl+Shift+H hides it for a moment.'}${heldTip}`, held],
    ['spotter', 'spotter', 'Brake spotter', v.spotter, `${v.spotter ? `The spotter counts down to each braking point of ${v.spotterPoints === 'mine' ? 'your own marks' : 'your best lap'}. Click to silence it.` : 'Switch on the voice or beeps that count down to each braking point.'} Sound and timing: Settings → Brake spotter.${heldTip}`, held],
    ['mark', 'mark', 'Mark brake points', v.mark, v.mark ? 'Each press of your mark button or key marks a brake point where the car is. Click to stop.'
      : `Arm your wheel button or keyboard shortcut to mark brake points while driving.${v.markBound ? '' : ' No button or key is set yet: Settings → Brake spotter.'}`, v.markBound ? '' : 'hint'],
    ['paused', 'record', 'Record laps', !v.paused, v.paused ? 'Paused: laps you finish are NOT saved. Click to record again. Every start of Curb & Apex records again.'
      : 'Every lap you finish is saved. Click to pause, e.g. while someone else drives or for a warm-up.', v.paused ? 'warn' : ''],
    ['share', 'share', 'Share laps online', v.share, v.share ? (v.signedIn ? 'Your best laps go to the online leaderboards. Click to stop sharing.' : 'Sharing is on, but nothing is sent until you sign in with Steam (Leaderboards → Settings).')
      : 'Send your best lap per track and car to the online leaderboards.', v.share && !v.signedIn ? 'warn' : ''],
  ].filter(Boolean);
  const spotterPick = v.spotter ? `<div class="lsw-sub"><span class="seg lsw-seg" role="group" aria-label="The spotter counts down to">
      <button type="button" class="${v.spotterPoints === 'best' ? 'on' : ''}" data-pick="spotterPoints" data-v="best" title="Your best lap's braking points (the HUD's reference lap)">Best lap</button>
      <button type="button" class="${v.spotterPoints === 'mine' ? 'on' : ''}" data-pick="spotterPoints" data-v="mine" title="Only the brake points you marked yourself (per track and car)">My marks</button></span></div>` : '';
  const list = sw.map((x) => toggle(...x) + (x[0] === 'spotter' ? spotterPick : '')).join('') + [
    `<label class="lsw lsw-choice" title="Whose lap the HUD shows you as a target, from the online leaderboard">${svg('target')}<span class="lbl">HUD target</span>
      <select data-pick="target" aria-label="HUD leaderboard target"><option value="next">Next</option><option value="p1">P1</option><option value="off">Off</option></select></label>`,
    `<label class="lsw lsw-choice" title="The HUD mode (Push, Learn, Race, Focus) or one of your saved layouts (Settings → Curb & Apex HUD)">${svg('layout')}<span class="lbl">HUD mode</span>
      <select data-pick="layout" aria-label="HUD mode">${v.layout.current === 'custom' ? '<option value="custom" disabled>Custom</option>' : ''}${v.layout.names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select></label>`,
  ].join('');
  const open = listOpen();
  el.classList.toggle('open', open);
  el.innerHTML = `<div class="lsw-head"><span class="lbl">Live</span><span class="spacer"></span>
      <button type="button" class="lsw-more-btn" aria-expanded="${open}" aria-controls="liveSwList" title="${open ? 'Fold the switches into one row of icons' : 'Show every switch with its name, the spotter points, HUD target and layout'}"><span class="lbl">${open ? 'Fold' : 'All'}</span></button></div>
    <div class="lsw-strip" role="group" aria-label="Live switches">${sw.map((x) => icon(...x)).join('')}</div>
    <div id="liveSwList" class="lsw-list">${list}</div>`;
  el.hidden = false;
  el.querySelector('select[data-pick=target]').value = v.target;
  el.querySelector('select[data-pick=layout]').value = v.layout.current;
}

async function send(key, value, ctl) {
  if (ctl) ctl.disabled = true;
  try { v = await post('/api/switches', { key, value }); }
  catch (e) { alert(`Not switched: ${e.message}`); }
  draw();
}

export function initSwitches(events) {
  const el = box();
  if (!el) return;
  // pages that show the same settings (Settings) listen for 'paddock:switches'
  const got = (x) => { v = x; draw(); window.dispatchEvent(new CustomEvent('paddock:switches', { detail: x })); };
  api('/api/switches').then(got).catch(() => {});
  events.addEventListener('switches', (e) => got(JSON.parse(e.data)));
  // the Steam sign-in changes "Share laps online"
  events.addEventListener('board', () => api('/api/switches').then(got).catch(() => {}));
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !v) return;
    if (b.classList.contains('lsw-more-btn')) {
      try { localStorage.setItem(OPEN, listOpen() ? '0' : '1'); } catch { /* private mode */ }
      draw(); return;
    }
    if (b.dataset.sw) {
      const k = b.dataset.sw;
      send(k, k === 'paused' ? !v.paused : !v[k], b);
    } else if (b.dataset.pick) send(b.dataset.pick, b.dataset.v, b);
  });
  el.addEventListener('change', (e) => { const s = e.target.closest('select[data-pick]'); if (s && s.value !== 'custom') send(s.dataset.pick, s.value, s); });
}
