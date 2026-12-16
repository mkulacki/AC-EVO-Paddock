// Paddock tablet dash (served by src/dash.js on the home network). Pairing with the PIN Paddock shows, then four
// screens: Drive (live car data), Buttons (AC EVO controls), Paddock (the sidebar's Live switches) and Tests (the
// checks of Paddock's Tests page that wait for the driver).
// The device key is an HttpOnly cookie: this script never sees it.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SCREEN_KEY = 'paddockDash.screen';
// the Paddock dash Android app (android/) shows this page in a WebView and adds "PaddockDash/<version>" to the user agent
const IN_APP = /\bPaddockDash\//.test(navigator.userAgent);
const ANDROID = /\bAndroid\b/i.test(navigator.userAgent);
const APP_OFFER_KEY = 'paddockDash.appOffer'; // '1' from the first pairing in a browser until the app took over or the driver said no
const APP_PACKAGE = 'io.github.mkulacki.paddockdash';

async function call(url, body) {
  const r = await fetch(url, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'content-type': 'application/json', 'x-paddock-dash': '1' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status, body: j });
  return j;
}
const screenInfo = () => ({ w: Math.round(innerWidth), h: Math.round(innerHeight), dpr: devicePixelRatio || 1 });

// ---------------------------------------------------------------- toast
let toastT = 0;
function toast(text, bad = false) {
  const t = $('#toast');
  t.textContent = text;
  t.className = `toast show${bad ? ' bad' : ''}`;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.className = 'toast'; }, bad ? 4000 : 1800);
}

// ---------------------------------------------------------------- pairing
let pin = '';
function drawPin() { [...$('#pin').children].forEach((s, i) => { s.textContent = pin[i] ?? ''; s.classList.toggle('on', i === pin.length); }); }
function showPair(message) {
  $('#dash').hidden = true;
  $('#app').hidden = true;
  $('#pair').hidden = false;
  stopLive();
  pin = ''; drawPin();
  $('#pairErr').textContent = message || '';
}
$('#pad').addEventListener('click', async (e) => {
  const d = e.target.closest('button')?.dataset.d;
  if (!d) return;
  if (d === 'clear') pin = '';
  else if (d === 'back') pin = pin.slice(0, -1);
  else if (pin.length < 6) pin += d;
  $('#pairErr').textContent = '';
  drawPin();
  if (pin.length === 6) {
    try {
      await call('/api/pair', { pin, name: $('#devName').value, screen: screenInfo() });
      if (ANDROID && !IN_APP) localStorage.setItem(APP_OFFER_KEY, '1'); // the first pairing in a browser: offer the app
      start();
    } catch (err) { pin = ''; drawPin(); $('#pairErr').textContent = err.message; }
  }
});

// ---------------------------------------------------------------- screens
const screens = [...document.querySelectorAll('.screen')];
let cur = Math.min(screens.length - 1, Math.max(0, Number(localStorage.getItem(SCREEN_KEY)) || 0));
function go(i, { save = true } = {}) {
  cur = (i + screens.length) % screens.length;
  screens.forEach((s) => { s.style.transform = `translateX(${-cur * 100}%)`; });
  [...$('#tabs').children].forEach((b, k) => b.classList.toggle('on', k === cur));
  if (save) localStorage.setItem(SCREEN_KEY, String(cur));
  layoutGrids();
}
$('#tabs').innerHTML = screens.map((s, i) => `<button data-i="${i}">${esc(s.dataset.name)}</button>`).join('');
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(Number(b.dataset.i)); });
// swipe: anywhere on the dash, the tab bar and the buttons included. A swipe never presses a button: tap buttons act
// when the finger lifts without having moved, Paddock's tiles on their click. Only a hold button (it acts the moment it
// is touched) can't start a swipe.
const swipe = { id: null, sx: 0, sy: 0, t0: 0, dx: 0, on: false, until: 0 };
{
  const dash = $('#dash'), box = $('#screens');
  dash.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button > 0 || swipe.on || e.target.closest('.tile[data-mode="hold"], input')) return;
    Object.assign(swipe, { id: e.pointerId, sx: e.clientX, sy: e.clientY, t0: performance.now(), dx: 0 });
  });
  dash.addEventListener('pointermove', (e) => {
    if (e.pointerId !== swipe.id) return;
    const dx = e.clientX - swipe.sx, dy = e.clientY - swipe.sy;
    if (!swipe.on) {
      if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) { swipe.id = null; return; } // scrolling, not swiping
      if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      swipe.on = true;
      box.classList.add('dragging');
      dash.dispatchEvent(new Event('swipestart'));
    }
    swipe.dx = dx;
    screens.forEach((s) => { s.style.transform = `translateX(calc(${-cur * 100}% + ${dx}px))`; });
  });
  const end = (e) => {
    if (e.pointerId !== swipe.id) return;
    swipe.id = null;
    if (!swipe.on) return;
    swipe.on = false;
    swipe.until = performance.now() + 350; // the click that ends a swipe is not a tap
    box.classList.remove('dragging');
    const dx = swipe.dx, dt = Math.max(1, performance.now() - swipe.t0);
    // far enough, or a quick flick
    if (Math.abs(dx) > Math.min(100, box.clientWidth * 0.15) || (Math.abs(dx) > 40 && Math.abs(dx) / dt > 0.45)) go(cur + (dx < 0 ? 1 : -1));
    else go(cur, { save: false });
  };
  dash.addEventListener('pointerup', end);
  dash.addEventListener('pointercancel', end);
  dash.addEventListener('click', (e) => { if (performance.now() < swipe.until) { e.stopPropagation(); e.preventDefault(); } }, true);
}
const swiping = (e) => swipe.on && swipe.id === e.pointerId;
// ---------------------------------------------------------------- the Android app
// Offered once, right after the first pairing in a browser on Android: download it, install it, then "Open in app"
// hands the pairing over with a one-time code (src/dash.js handover/claim), so the app needs no new PIN.
function showAppCard(app, message = '') {
  $('#pair').hidden = true;
  $('#dash').hidden = true;
  $('#app').hidden = false;
  stopLive();
  const size = !app?.size ? '' : app.size < 1024 * 1024 ? `${Math.max(1, Math.round(app.size / 1024))} KB` : `${(app.size / 1024 / 1024).toFixed(1)} MB`;
  $('#appSize').textContent = size ? `(${size}${app.version ? `, version ${app.version}` : ''})` : '';
  $('#appErr').textContent = message;
}
$('#appOpen').addEventListener('click', async () => {
  $('#appErr').textContent = '';
  try {
    const { code } = await call('/api/handover', {});
    localStorage.removeItem(APP_OFFER_KEY); // put back by #noapp when the app is not there
    const fallback = `${location.origin}/#noapp`;
    location.href = `intent://pair?host=${encodeURIComponent(location.host)}&code=${encodeURIComponent(code)}#Intent;scheme=paddockdash;package=${APP_PACKAGE};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
  } catch (e) {
    if (e.status === 401) { localStorage.removeItem(APP_OFFER_KEY); showPair('This device is no longer paired.'); } else $('#appErr').textContent = e.message;
  }
});
$('#appSkip').addEventListener('click', () => { localStorage.removeItem(APP_OFFER_KEY); $('#app').hidden = true; start(); });
// Chrome comes back here when the app is not installed (the intent's fallback address)
function noApp() {
  if (location.hash !== '#noapp') return false;
  history.replaceState(null, '', location.pathname);
  localStorage.setItem(APP_OFFER_KEY, '1');
  return true;
}
addEventListener('hashchange', () => { if (noApp()) start('The app is not installed yet: download and install it first (steps 1 and 2).'); });
if (IN_APP) { $('#fs').hidden = true; } // the app is full screen already

$('#fs').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => toast('This browser does not allow full screen here', true));
});

// tiles fill the screen: as many columns as keeps them close to square
function layoutGrids() {
  for (const g of document.querySelectorAll('.grid')) {
    const n = g.children.length;
    if (!n) continue;
    const r = g.getBoundingClientRect();
    if (!r.width || !r.height) continue; // a screen not laid out yet: done when it shows
    // the column count whose tiles are closest to a little wider than tall, with few empty places in the last row
    let best = 1, score = Infinity;
    for (let c = 1; c <= n; c++) {
      const rows = Math.ceil(n / c), s = Math.abs(Math.log((r.width / c) / (r.height / rows) / 1.2)) + 0.25 * (rows * c - n);
      if (s < score) { score = s; best = c; }
    }
    g.style.setProperty('--cols', String(best));
  }
}
let resizeT = 0;
addEventListener('resize', () => {
  layoutGrids();
  clearTimeout(resizeT);
  resizeT = setTimeout(() => call('/api/screen', { screen: screenInfo() }).catch(() => {}), 1000);
});

// ---------------------------------------------------------------- Buttons
let config = null;
function drawButtons() {
  const g = $('#btnGrid');
  const list = config?.buttons || [];
  g.innerHTML = list.length ? list.map((b) => {
    const none = (b.kind === 'game' && !b.key);
    const sub = b.kind === 'paddock' ? 'Paddock' : none ? 'No key in AC EVO' : b.key;
    const tone = /^[a-z]+$/.test(b.tone || '') ? b.tone : 'key';
    return `<button class="tile cap t-${tone}${none ? ' none' : ''}" data-btn="${esc(b.id)}" data-mode="${b.mode}">${b.mode === 'hold' ? '<i class="hold">Hold</i>' : ''}<b>${esc(b.label)}</b><small>${esc(sub)}</small></button>`;
  }).join('') : '<p class="muted">No buttons yet: add them in Paddock (Tablet dash).</p>';
  layoutGrids();
}
// feedback in the hand: a short buzz when a button acts, a double one when it did not. The app vibrates natively
// (Android's WebView has no navigator.vibrate); a tablet with no vibration motor stays silent.
function buzz(bad = false) {
  try { if (window.PaddockApp?.buzz) { window.PaddockApp.buzz(bad ? 1 : 0); return; } } catch { /* the app's bridge went away */ }
  try { navigator.vibrate?.(bad ? [45, 70, 45] : 40); } catch { /* not allowed before the first touch */ }
}
// the buzz comes the moment a finger touches a button (a tap button acts when the finger lifts, but the hand should
// feel the press at once)
$('#dash').addEventListener('pointerdown', (e) => { if (e.target.closest('.tile')) buzz(); });
async function press(id, phase, el) {
  try {
    await call('/api/action', { btn: id, phase });
  } catch (e) {
    if (phase === 'down') buzz(true);
    el?.classList.add('warn');
    setTimeout(() => el?.classList.remove('warn'), 1200);
    toast(e.message, true);
    if (e.status === 401) showPair('This device is no longer paired.');
  }
}
{
  const g = $('#btnGrid');
  const down = new Map(); // pointerId -> tile
  g.addEventListener('pointerdown', (e) => {
    const t = e.target.closest('.tile');
    if (!t) return;
    e.preventDefault();
    t.setPointerCapture?.(e.pointerId);
    down.set(e.pointerId, t);
    t.classList.add('down');
    // a hold button acts at once; a tap button when the finger lifts, so a swipe across the buttons presses none
    if (t.dataset.mode === 'hold') press(t.dataset.btn, 'down', t);
  });
  const up = (e) => {
    const t = down.get(e.pointerId);
    if (!t) return;
    down.delete(e.pointerId);
    t.classList.remove('down');
    if (t.dataset.mode === 'hold') { press(t.dataset.btn, 'up', t); return; }
    const r = t.getBoundingClientRect(), m = 12; // lifted on the button, not dragged off it
    const on = e.clientX > r.left - m && e.clientX < r.right + m && e.clientY > r.top - m && e.clientY < r.bottom + m;
    if (e.type === 'pointerup' && on && !swiping(e)) press(t.dataset.btn, 'down', t);
  };
  $('#dash').addEventListener('swipestart', () => { for (const t of down.values()) if (t.dataset.mode !== 'hold') t.classList.remove('down'); });
  g.addEventListener('pointerup', up);
  g.addEventListener('pointercancel', up);
  g.addEventListener('contextmenu', (e) => e.preventDefault()); // a long press must not open a menu
}

// ---------------------------------------------------------------- Paddock
let sw = null;
const TARGETS = ['next', 'p1', 'off'], TARGET_LBL = { next: 'Next driver', p1: 'P1', off: 'Off' };
function padTiles() {
  if (!sw) return [];
  const t = [];
  t.push({ id: 'assist', label: 'HUD and cues', sub: sw.assistOff ? 'OFF (kill switch)' : 'On', on: !sw.assistOff, act: { paddock: 'assist' } });
  t.push({ id: 'hud', label: 'In-game HUD', sub: sw.hud ? 'Shown' : 'Hidden', on: sw.hud, act: { paddock: 'switch', key: 'hud', value: !sw.hud } });
  if (sw.overlay != null) t.push({ id: 'overlay', label: 'Desktop overlay', sub: sw.overlay ? 'Shown' : 'Hidden', on: sw.overlay, act: { paddock: 'switch', key: 'overlay', value: !sw.overlay } });
  t.push({ id: 'ref', label: 'Cycle reference', sub: 'Best · ideal · session', act: { paddock: 'ref' } });
  t.push({ id: 'spotter', label: 'Spotter', sub: sw.spotter ? 'On' : 'Off', on: sw.spotter, act: { paddock: 'switch', key: 'spotter', value: !sw.spotter } });
  t.push({ id: 'points', label: 'Spotter points', sub: sw.spotterPoints === 'mine' ? 'My marks' : 'Best lap', act: { paddock: 'switch', key: 'spotterPoints', value: sw.spotterPoints === 'mine' ? 'best' : 'mine' } });
  t.push({ id: 'markmode', label: 'Mark with button', sub: sw.mark ? 'On' : 'Off', on: sw.mark, act: { paddock: 'switch', key: 'mark', value: !sw.mark } });
  t.push({ id: 'markone', label: 'Mark brake point', sub: 'Here, now', act: { paddock: 'mark' } });
  t.push({ id: 'paused', label: 'Recording', sub: sw.paused ? 'PAUSED' : 'On', on: !sw.paused, warn: sw.paused, act: { paddock: 'switch', key: 'paused', value: !sw.paused } });
  const ti = TARGETS.indexOf(sw.target);
  t.push({ id: 'target', label: 'HUD target', sub: TARGET_LBL[sw.target] ?? sw.target, act: { paddock: 'switch', key: 'target', value: TARGETS[(ti + 1) % TARGETS.length] } });
  if (sw.layout?.names?.length) {
    const names = sw.layout.names, li = names.indexOf(sw.layout.current);
    t.push({ id: 'layout', label: 'HUD layout', sub: sw.layout.current === 'custom' ? 'Custom' : sw.layout.current, act: { paddock: 'switch', key: 'layout', value: names[(li + 1) % names.length] } });
  }
  return t;
}
let padActs = new Map();
function drawPaddock() {
  const tiles = padTiles();
  padActs = new Map(tiles.map((x) => [x.id, x.act]));
  // switches: dark keys with a status light; one-shot actions: Paddock's lime
  $('#padGrid').innerHTML = tiles.map((x) => {
    const sw = 'on' in x;
    const cls = sw ? `t-key sw${x.on ? ' on' : ''}${x.warn ? ' warn' : ''}` : 't-paddock';
    return `<button class="tile cap ${cls}" data-pad="${x.id}">${sw ? '<i class="led"></i>' : ''}<b>${esc(x.label)}</b><small>${esc(x.sub)}</small></button>`;
  }).join('');
  layoutGrids();
}
$('#padGrid').addEventListener('click', async (e) => {
  const t = e.target.closest('.tile');
  if (!t) return;
  try {
    const r = await call('/api/action', padActs.get(t.dataset.pad));
    if (r.view) { sw = r.view; drawPaddock(); }
    if (t.dataset.pad === 'ref' && r.result) toast(`Reference: ${r.result}`);
    if (t.dataset.pad === 'markone') toast('Brake point marked');
  } catch (err) { buzz(true); toast(err.message, true); }
});
$('#padFoot').textContent = IN_APP || ('wakeLock' in navigator && isSecureContext) ? '' : 'Tip: to keep this screen on, turn on Android Settings → Developer options → Stay awake (while charging).';

// ---------------------------------------------------------------- Tests (Paddock's Tests page, src/testdrive.js)
// The checks still waiting for the driver, one at a time with big answer buttons; read again every 2 s while this
// screen shows (the live values of a telemetry check move).
let tList = [], tIdx = 0, tId = null, tBusy = false;
function drawTests() {
  if (tId) { const i = tList.findIndex((t) => t.id === tId); if (i >= 0) tIdx = i; }
  tIdx = Math.max(0, Math.min(tIdx, tList.length - 1));
  const t = tList[tIdx];
  tId = t?.id ?? null;
  const tele = t?.kind === 'telemetry';
  $('#tCard').innerHTML = !t ? '<div class="t-done"><b>Nothing waiting</b><span class="muted">Every check is answered. Paddock approves the rest by itself.</span></div>' : `
    <div class="t-head"><button class="t-nav" data-tnav="-1" aria-label="Previous">‹</button><span class="lbl">${tIdx + 1} of ${tList.length} · ${tele ? 'Telemetry reading' : 'Feature'}${t.again ? ' · check again' : ''}</span><button class="t-nav" data-tnav="1" aria-label="Next">›</button></div>
    <h2>${esc(t.title)}</h2>
    ${t.needs ? `<p class="muted">Needs: ${esc(t.needs)}</p>` : ''}
    <ol>${(t.do || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
    ${t.why ? `<p class="muted">Paddock found: ${esc(t.why)}</p>` : ''}
    <p class="t-see"><span class="lbl">You should see</span>${esc(t.see)}</p>
    ${tele ? `<div class="t-live mono">${t.live?.length ? t.live.map((l) => `<div>${esc(l)}</div>`).join('') : '<span class="muted">No live values: be on track or in the pit box.</span>'}</div>` : ''}
    <div class="t-btns">
      <button class="tile cap t-good" data-ans="works"><b>${tele ? 'Matches' : 'Works'}</b></button>
      <button class="tile cap t-bad" data-ans="broken"><b>${tele ? "Doesn't match" : "Doesn't work"}</b></button>
      <button class="tile cap t-key" data-ans="skipped"><b>Skip</b></button>
    </div>`;
}
async function loadTests() {
  if (tBusy) return;
  try { tList = (await call('/api/tests')).tests || []; drawTests(); } catch (e) { if (e.status === 401) showPair('This device is no longer paired.'); }
}
$('#tCard').addEventListener('click', async (e) => {
  const nav = e.target.closest('[data-tnav]');
  if (nav) { tIdx = (tIdx + Number(nav.dataset.tnav) + tList.length) % Math.max(1, tList.length); tId = null; drawTests(); return; }
  const b = e.target.closest('[data-ans]');
  if (!b || !tId || tBusy) return;
  tBusy = true;
  try {
    const r = await call('/api/action', { paddock: 'test', id: tId, state: b.dataset.ans });
    tList = r.tests || []; tId = null; // the same place now holds the next check
    toast(b.dataset.ans === 'skipped' ? 'Skipped' : 'Saved');
  } catch (err) { buzz(true); toast(err.message, true); }
  tBusy = false;
  drawTests();
});
setInterval(() => { if (!$('#dash').hidden && screens[cur]?.dataset.name === 'Tests' && document.visibilityState === 'visible') loadTests(); }, 2000);

// ---------------------------------------------------------------- Drive
const fmt = (ms) => {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return '–';
  ms = Math.round(ms); // rounded first: never 1:60.000
  const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
};
const set = (id, v) => { const el = document.getElementById(id); if (el.textContent !== v) el.textContent = v; };
let lastFrameAt = 0;
// why there is no live data (Paddock's telemetry state: src/recorder.js, src/server.js)
const WHY = { pause: 'Paused', replay: 'Replay', menu: 'In the menus', 'game not running': 'AC EVO is not running',
  'waiting for game': 'Waiting for AC EVO', 'recording off': 'Paddock is not reading telemetry: see Paddock' };
function drawFrame(f) {
  lastFrameAt = Date.now();
  const live = f.game === 'live' && f.speed != null;
  $('#stale').hidden = live && f.tel !== 'stale';
  if (!live) set('stale', WHY[f.game] ?? 'Waiting for AC EVO');
  else if (f.tel === 'stale') set('stale', 'Telemetry stopped');
  set('combo', f.combo ? `${f.combo.track} · ${f.combo.car}` : '');
  set('gear', f.gear == null ? '–' : f.gear < 0 ? 'R' : f.gear === 0 ? 'N' : String(f.gear));
  set('speed', String(f.speed ?? 0));
  const pct = Math.max(0, Math.min(1, f.rpmPct ?? 0));
  $('#rpmFill').style.width = `${pct * 100}%`;
  $('#rpm').style.setProperty('--full', `${$('#rpm').clientWidth}px`);
  $('#rpm').classList.toggle('shift', !!f.shift);
  $('#tc').classList.toggle('on', !!f.tc);
  $('#abs').classList.toggle('on', !!f.abs);
  $('#pit').classList.toggle('on', !!f.lap?.pit);
  set('lapN', f.lap ? String(f.lap.n) : '–');
  set('lapTime', fmt(f.lap?.ms));
  $('#lapTime').style.color = f.lap && !f.lap.valid ? 'var(--bad)' : '';
  set('last', fmt(f.times?.last)); set('best', fmt(f.times?.best)); set('sess', fmt(f.times?.session));
  const d = f.delta;
  set('refLbl', d?.ref ? `Delta · ${d.ref}` : f.off ? 'Delta (HUD off)' : 'Delta');
  set('delta', d ? `${d.ms > 0 ? '+' : d.ms < 0 ? '−' : '±'}${(Math.abs(d.ms) / 1000).toFixed(3)}` : '–');
  $('#delta').className = `big mono${d ? (d.ms < 0 ? ' ahead' : d.ms > 0 ? ' behind' : '') : ''}`;
  const bar = $('#dbar'), share = d ? Math.max(-1, Math.min(1, d.ms / 2000)) : 0;
  bar.style.left = share < 0 ? `${50 + share * 50}%` : '50%';
  bar.style.width = `${Math.abs(share) * 50}%`;
  bar.style.background = share < 0 ? 'var(--good)' : 'var(--bad)';
  set('pred', fmt(d?.pred));
  set('bias', f.bias != null ? `${f.bias.toFixed(1)} %` : '–');
  set('fuel', f.fuel != null ? `${f.fuel.toFixed(1)} l` : '–');
  set('fpl', f.fuelPerLap != null ? `${f.fuelPerLap.toFixed(2)} l` : '–');
  set('flaps', f.fuelLaps != null ? f.fuelLaps.toFixed(1) : '–');
  for (const [id, v] of [['thr', f.gas], ['brk', f.brake]]) { const el = document.getElementById(id), p = `${Math.round((v ?? 0) * 100)}%`; el.style.height = p; el.style.setProperty('--w', p); }
  const ty = f.tyres || [];
  [...$('#tyres').children].forEach((el, i) => {
    const t = ty[i];
    el.children[0].textContent = t?.c ? `${Math.round(t.c)}°` : '–';
    el.children[1].textContent = t?.p ? `${t.p.toFixed(1)}` : '–';
  });
}

// ---------------------------------------------------------------- live stream
let es = null, watch = 0, wakeLock = null;
function stopLive() { es?.close(); es = null; clearInterval(watch); }
function startLive() {
  stopLive();
  es = new EventSource('/api/live');
  es.addEventListener('f', (e) => drawFrame(JSON.parse(e.data)));
  es.addEventListener('cfg', (e) => { config = JSON.parse(e.data); sw = config.switches; drawButtons(); drawPaddock(); });
  es.addEventListener('sw', (e) => { sw = JSON.parse(e.data); drawPaddock(); });
  es.addEventListener('screen', (e) => go(cur + (JSON.parse(e.data).dir || 1)));
  es.onerror = async () => {
    $('#conn').className = 'dot';
    // gone for good (device removed) or Paddock closed? EventSource retries by itself either way
    try { await call('/api/me'); } catch (err) { if (err.status === 401) showPair('This device is no longer paired. Pair it again.'); }
  };
  watch = setInterval(() => { $('#conn').className = `dot${es?.readyState === 1 ? (Date.now() - lastFrameAt < 2000 ? ' ok' : ' wait') : ''}`; }, 500);
}
async function keepAwake() {
  try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch { /* not on plain http */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !$('#dash').hidden) { keepAwake(); if (!es || es.readyState === 2) startLive(); } });

async function start(appMessage = '') {
  try {
    const me = await call('/api/me');
    if (!IN_APP && ANDROID && me.app && localStorage.getItem(APP_OFFER_KEY) === '1') return showAppCard(me.app, appMessage);
    config = me; sw = me.switches;
    $('#pair').hidden = true;
    $('#app').hidden = true;
    $('#dash').hidden = false;
    drawButtons(); drawPaddock(); loadTests();
    go(cur, { save: false });
    startLive();
    keepAwake();
    call('/api/screen', { screen: screenInfo() }).catch(() => {});
  } catch (e) {
    if (e.status === 401) showPair();
    else { showPair(`Paddock is not reachable: ${e.message}`); setTimeout(start, 3000); }
  }
}

// The app opened with a one-time code from a paired browser (#handover=<code>): it becomes a device of its own.
// Also when the app already shows this page (then only the address's # changes: no reload, so on hashchange too).
// An app that is paired already keeps its key and leaves the code unused (it expires): no second device.
async function handover() {
  const m = /^#handover=([A-Za-z0-9_-]{16,64})$/.exec(location.hash);
  if (!m) return false;
  history.replaceState(null, '', location.pathname); // the code is used once: not left in the address
  let paired = false;
  try { await call('/api/me'); paired = true; } catch { /* not paired here yet */ }
  if (!paired) {
    try { await call('/api/claim', { code: m[1], screen: screenInfo() }); }
    catch (e) { showPair(e.message); return true; }
  }
  start();
  return true;
}
addEventListener('hashchange', () => { handover(); });
async function boot() {
  if (await handover()) return;
  start(noApp() ? 'The app is not installed yet: download and install it first (steps 1 and 2).' : '');
}
boot();
