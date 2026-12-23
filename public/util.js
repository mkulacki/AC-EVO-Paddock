// Shared browser helpers
export const $ = (s, el = document) => el.querySelector(s);
export const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function api(url, opts = {}) {
  const res = await fetch(url, { headers: { 'content-type': 'application/json' }, ...opts });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}
export const post = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body) });

/** "Beat it": this car and track as a practice session in the game now (90 minutes, clear weather, optimum grip);
 *  progress shows on the Race tab. A running session is ended only after asking. */
export async function beatIt(c, btn, ask = 'End it and start a practice session?') {
  btn.disabled = true;
  try {
    let g = null; try { g = await api('/api/race/status'); } catch { /* unknown: just try */ }
    if (g?.inSession && !confirm(`A session is running in the game.\n\n${ask}`)) { btn.disabled = false; return; }
    await post('/api/race/hotlap', { track: c.track, layout: c.layout, car: c.car, endSession: !!g?.inSession });
    location.hash = '#/race';
  } catch (e) { btn.disabled = false; alert(`Could not start the session: ${e.message}`); }
}

// Text input dialog: replaces window.prompt(), which the desktop app (Electron) does not support.
// Resolves to the trimmed text, or null when cancelled.
export function askText(title, value = '') {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-back ask-back';
    back.innerHTML = `<form class="ask"><label>${esc(title)}</label><input type="text" value="${esc(value)}">
      <div class="row"><span class="spacer"></span><button type="button" data-cancel>Cancel</button><button type="submit" class="primary">OK</button></div></form>`;
    const input = back.querySelector('input');
    const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    back.querySelector('form').onsubmit = (e) => { e.preventDefault(); done(input.value.trim() || null); };
    back.querySelector('[data-cancel]').onclick = () => done(null);
    back.onmousedown = (e) => { if (e.target === back) done(null); };
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(back);
    input.focus(); input.select();
  });
}

export const fmt = (ms) => {
  if (ms == null || !isFinite(ms)) return '–';
  const neg = ms < 0; ms = Math.round(Math.abs(ms)); // rounded first: 119999.75 ms is 2:00.000, not 1:60.000
  const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000;
  return `${neg ? '−' : ''}${m}:${s.toFixed(3).padStart(6, '0')}`;
};
export const fmtGap = (ms, digits = 3) => (ms == null || !isFinite(ms) ? '–' : `${ms > 0 ? '+' : ms < 0 ? '−' : '±'}${(Math.abs(ms) / 1000).toFixed(digits)}`);
export const gapClass = (ms) => (ms > 0.5 ? 'pos' : ms < -0.5 ? 'neg' : '');
export const prettyName = (s) => String(s || '?').replace(/_/g, ' ');
export const SESSION_TYPES = { 0: 'Time attack', 1: 'Race', 2: 'Hot stint', 3: 'Cruise' };
export const SERIES = ['--series-1', '--series-2', '--series-3', '--series-4'];
export const idxAt = (d, dist) => { let lo = 0, hi = d.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (d[m] < dist) lo = m + 1; else hi = m; } return lo; };
// TL2: a corner's name for the page: its name ("Druids") with its number small, or just the number ("T2")
export const cName = (c) => (c?.label ? `${esc(c.label)} <span class="cn-t">${esc(c.name)}</span>` : esc(c?.name ?? ''));
export const gearTxt = (g) => (g < 0 ? 'R' : g === 0 ? 'N' : String(Math.round(g)));

// AC uses a left-handed world, so drawing x→right / z→up gives a mirror image: mirroring is the default.
// "Flip map" (per-viewer preference) undoes it in case a track ever looks wrong.
export function getMirror() { try { return localStorage.getItem('mapFlip') !== '1'; } catch { return true; } }
export function setMirror(v) { try { localStorage.setItem('mapFlip', v ? '0' : '1'); } catch { /* ignore */ } }
// lateral offset (+ = left in game x/z) -> text as seen on the (possibly mirrored) map
export const sideTxt = (off, mirror) => {
  if (off == null || !isFinite(off)) return '–';
  const v = mirror ? -off : off;
  return Math.abs(v) < 0.05 ? 'on line' : `${Math.abs(v).toFixed(1)} m ${v > 0 ? 'L' : 'R'}`;
};
// + = wider (outside of the corner), − = tighter
export const wideTxt = (v) => (v == null ? '–' : Math.abs(v) < 0.1 ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`);

export const stats = (vals) => {
  const v = vals.filter((x) => x != null && isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
  const q = (p) => v[Math.min(v.length - 1, Math.max(0, Math.round(p * (v.length - 1))))];
  return { n: v.length, mean, sd, min: v[0], max: v[v.length - 1], median: q(0.5), q1: q(0.25), q3: q(0.75) };
};

// ---------------------------------------------------------------- page states: loading, empty, error (the same on every page)
/** A card with a spinner, for a part of a page that is still loading. */
export const loadingHtml = (text = 'Loading…') => `<div class="card state-loading" role="status"><span class="spinner"></span> ${esc(text)}</div>`;
/** "Nothing here yet": title, a sentence (HTML, from the page itself) and an optional action (HTML). */
export const emptyHtml = (title, body = '', action = '') => `<div class="card empty"><h2>${esc(title)}</h2>${body ? `<p class="muted">${body}</p>` : ''}${action ? `<div class="row">${action}</div>` : ''}</div>`;
/** Something failed: what, a retry button (data-retry) and where to get help. */
export const errorHtml = (err, { retry = true } = {}) => `<div class="card state-error" role="alert"><h2>This page could not be shown</h2>
  <p>${esc(err?.message || String(err))}</p>
  <div class="row">${retry ? '<button data-retry>Try again</button>' : ''}<a href="#/home">Home</a><span class="muted" style="font-size:12px">If it keeps happening, <a href="#/game">Game → Integration health</a> says what is not working; for a bug report, copy <a href="#/settings">Settings → Diagnostics</a>.</span></div></div>`;

// ---------------------------------------------------------------- provenance (src/channels.js, docs/DECISIONS.md)
// Where a value comes from and whether it was checked against the game. Kinds: a channel status (verified,
// unverified, mismatch, missing) or calculated / ai.
const PROV = {
  verified: ['Measured', 'Read from the game, and checked against what the game shows.'],
  unverified: ['Unconfirmed', 'Read from the game\'s shared memory, but not checked against the game yet. Check it in Setups → Setup recognition.'],
  mismatch: ['Wrong reading', 'You found that these readings do not match the game. Treat them as wrong.'],
  missing: ['Not available', 'The game did not provide this reading in this session.'],
  calculated: ['Calculated', 'Worked out by Curb & Apex from readings checked against the game.'],
  ai: ['AI', 'Written by an AI model (Gemini) from the data shown. It can be wrong.'],
};
/** A small badge: prov('unverified'), prov('calculated', 'From your valid laps.') */
export function prov(kind, more = '') {
  const [label, tip] = PROV[kind] || PROV.unverified;
  return `<span class="prov prov-${PROV[kind] ? kind : 'unverified'}" title="${esc(`${tip}${more ? ` ${more}` : ''}`)}">${label}</span>`;
}
/** What varies between the laps of a trend or a consistency view (src/compat.js mix, PL4.2): a closed list, or nothing. */
export function mixHtml(c, what = 'these laps') {
  if (!c?.items?.length) return '';
  return `<details class="card compat compat-warn compat-mix"><summary><span class="compat-tag warn">Mixed laps</span>
    <span class="hint">${esc(what)} differ in ways that can move lap times: ${esc(c.items.map((i) => i.title).join(' · '))}</span></summary>
    <ul class="compat-list">${c.items.map((it) => `<li class="compat-item"><b>${esc(it.title)}</b> <span>${esc(it.detail)}</span><div class="compat-effect"><span class="muted">What it changes:</span> ${esc(it.effect)}</div></li>`).join('')}</ul></details>`;
}
/** The line under an AI answer: AI badge, confidence and what it rests on. c = {level, basis} or null. */
export function aiConfidence(c) {
  if (!c) return `<div class="ai-conf">${prov('ai')}<span class="conf conf-none" title="The answer does not rate its own confidence: it was saved before Curb & Apex asked for a rating, or the model left it out. Judge it by the data it quotes.">Confidence not rated</span></div>`;
  return `<div class="ai-conf">${prov('ai')}<span class="conf conf-${esc(c.level)}">Confidence: ${esc(c.level)}</span>${c.basis ? `<span class="hint">${esc(c.basis)}</span>` : ''}</div>`;
}

// minimal markdown -> HTML
export function md(src) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const out = []; let list = null;
  for (const raw of src.split('\n')) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,4})\s+(.*)/), li = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
    if (li) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(li[1])}</li>`); continue; }
    if (list) { out.push('</ul>'); list = null; }
    if (h) out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}

// Draw a static track map (used by compare tab). Returns projection for hover dots.
export function fitProjection(xs, zs, W, H, pad, mirror) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < xs.length; i++) { minX = Math.min(minX, xs[i]); maxX = Math.max(maxX, xs[i]); minZ = Math.min(minZ, zs[i]); maxZ = Math.max(maxZ, zs[i]); }
  const s = Math.min((W - 2 * pad) / (maxX - minX || 1), (H - 2 * pad) / (maxZ - minZ || 1));
  const ox = (W - (maxX - minX) * s) / 2, oy = (H - (maxZ - minZ) * s) / 2;
  return (x, z) => [mirror ? W - (ox + (x - minX) * s) : ox + (x - minX) * s, H - (oy + (z - minZ) * s)];
}

/**
 * The road from the game's own track data (band of /api/compare), or null when the game has none for this track.
 * It is the same whatever laps are shown. at(share) = the middle of the road at a share (0..1) of the lap,
 * width = its usual width in metres.
 */
export function roadOf(band) {
  if (band?.source?.left !== 'track' || !band.left.x.length) return null;
  const { left, right } = band, n = left.x.length;
  const mid = { x: left.x.map((v, i) => (v + right.x[i]) / 2), z: left.z.map((v, i) => (v + right.z[i]) / 2) };
  const idx = (share) => Math.max(0, Math.min(n - 1, Math.round(share * (n - 1))));
  const width = left.x.map((v, i) => Math.hypot(v - right.x[i], left.z[i] - right.z[i])).sort((a, b) => a - b)[n >> 1];
  return { left, right, mid, idx, at: (share) => { const i = idx(share); return [mid.x[i], mid.z[i]]; }, width };
}

/** Red and white kerbs (track model's kerbs). P: world -> canvas; line > 0 also outlines them, to show from far away. */
export function drawKerbs(ctx, P, kerbs, W, H, line = 0) {
  ctx.save(); ctx.lineWidth = line;
  for (const k of kerbs || []) for (let i = 1; i < k.in.x.length; i++) {
    const a = P(k.in.x[i - 1], k.in.z[i - 1]);
    if (a[0] < -50 || a[1] < -50 || a[0] > W + 50 || a[1] > H + 50) continue;
    ctx.fillStyle = ctx.strokeStyle = i % 2 ? '#d8343c' : '#e9ecef';
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...P(k.in.x[i], k.in.z[i])); ctx.lineTo(...P(k.out.x[i], k.out.z[i])); ctx.lineTo(...P(k.out.x[i - 1], k.out.z[i - 1]));
    ctx.closePath(); ctx.fill(); if (line) ctx.stroke();
  }
  ctx.restore();
}

// An (i) next to a short line: the full explanation shows on hover or keyboard focus (one shared tooltip, placed by
// bindInfoTips in app.js so it never leaves the window). Screen readers get the text as the icon's label.
export const info = (text, label = 'More about this') =>
  `<span class="info" tabindex="0" role="img" aria-label="${esc(label)}: ${esc(text)}" data-tip="${esc(text)}">i</span>`;
export function bindInfoTips() {
  const tip = document.createElement('div');
  tip.className = 'info-tip'; tip.hidden = true; tip.setAttribute('aria-hidden', 'true');
  document.body.appendChild(tip);
  let on = null;
  const show = (el) => {
    on = el; tip.textContent = el.dataset.tip; tip.hidden = false;
    const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2));
    const below = r.bottom + 8 + t.height < window.innerHeight;
    tip.style.left = `${left}px`; tip.style.top = `${below ? r.bottom + 8 : r.top - t.height - 8}px`;
  };
  const hide = () => { on = null; tip.hidden = true; };
  const find = (e) => e.target.closest?.('.info[data-tip]');
  document.addEventListener('pointerover', (e) => { const el = find(e); if (el && el !== on) show(el); else if (!el && on) hide(); });
  document.addEventListener('focusin', (e) => { const el = find(e); if (el) show(el); });
  document.addEventListener('focusout', (e) => { if (find(e)) hide(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && on) hide(); });
  window.addEventListener('scroll', hide, true);
  window.addEventListener('hashchange', hide);
}
