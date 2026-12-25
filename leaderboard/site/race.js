// /race?a=<lap>&b=<lap>: two laps race each other, drawn from their shared telemetry (time, position, speed and pedals
// every 2 m). Without b: against the fastest other lap of the same car there; when there is none the lap drives alone.
import { api, telOf, fill, note, esc, lapTime, boardUrl, raceUrl, driverLink, q, $ } from './site.js';
import { compareLaps } from './shared/boardparts.js';

const ROAD_M = 12, CAR = { l: 4.6, w: 2 }, COLOURS = ['#00e5ff', '#eceeea'], RED = '#ff5257';
const TOP = 84; // kept free for the gap when the whole track is shown
const SPEEDS = [0.5, 1, 2, 4], NEAR = { min: 120, max: 420 }; // metres across the picture when following the cars
const LEAD_IN_MS = 2500; // a corner is shown from this long before it

const smooth = (a, w) => a.map((_, i) => { const k = Math.min(w, i, a.length - 1 - i); let s = 0; for (let j = i - k; j <= i + k; j++) s += a[j]; return s / (2 * k + 1); });
/** A lap ready to play: its clock smoothed (the game moves cars in steps) and never running back. */
export function playable(tel) {
  const t = smooth(tel.t, 4);
  for (let i = 1; i < t.length; i++) if (t[i] < t[i - 1]) t[i] = t[i - 1];
  return { ...tel, t, x: smooth(tel.x, 2), z: smooth(tel.z, 2), end: t[t.length - 1] };
}
/** Where a lap is at a time, as a sample number with a fraction. */
export function sampleAt(lap, ms) {
  const { t } = lap; let lo = 0, hi = t.length - 1;
  if (ms <= t[0]) return 0;
  if (ms >= t[hi]) return hi;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= ms) lo = m; else hi = m; }
  return lo + (ms - t[lo]) / Math.max(1e-9, t[hi] - t[lo]);
}
const mix = (a, i) => { const k = Math.min(a.length - 1, Math.floor(i)), n = Math.min(a.length - 1, k + 1); return a[k] + (a[n] - a[k]) * (i - k); };
/** How far a is behind b (seconds, minus: ahead) where the one behind is now: both have been there. */
export function gapAt(a, b, ms) {
  const i = Math.min(sampleAt(a, ms), sampleAt(b, ms));
  return (mix(a.t, i) - mix(b.t, i)) / 1000;
}

export function start() {
  const p = new URLSearchParams(location.search), id = (k) => (/^[1-9]\d{0,9}$/.test(p.get(k) ?? '') ? Number(p.get(k)) : null);
  let a = id('a'), b = id('b'), stop = () => {};
  if (!a) { location.replace('/leaderboards'); return; }
  const load = () => fill($('list'), async () => {
    stop(); $('race').hidden = true;
    let one;
    try { one = await api(`telemetry?lap=${a}`); } catch (e) { if (e.status !== 404) throw e; $('pick').hidden = true; return note('This lap is not here, or its driver did not share its telemetry. <a href="/leaderboards">All leaderboards</a>'); }
    const on = { track: one.track, layout: one.layout, car: one.car }, { rows } = await api(`board?${q(on)}`), laps = rows.filter((r) => r.tel);
    const known = (l) => { if (!laps.some((r) => r.lapId === l.lapId)) laps.push({ lapId: l.lapId, driver: l.driver, name: l.name, lapMs: l.lapMs, car: l.car }); };
    known(one);
    if (!b) b = laps.find((r) => r.lapId !== a && r.driver !== one.driver)?.lapId ?? null;
    let two = b && b !== a ? await api(`telemetry?lap=${b}`).catch((e) => { if (e.status !== 404) throw e; return null; }) : null;
    if (two && (two.track !== one.track || two.layout !== one.layout)) two = null;
    if (two) known(two); else b = null;
    const tels = await Promise.all([one, two].filter(Boolean).map((l) => telOf(l.lapId)));
    if (tels.some((t) => !t)) throw new Error('unreadable telemetry');
    laps.sort((x, y) => x.lapMs - y.lapMs);
    const option = (r, sel) => `<option value="${r.lapId}"${r.lapId === sel ? ' selected' : ''}>${esc(lapTime(r.lapMs))} ${esc(r.name || 'Unnamed driver')}${r.car && r.car !== one.car ? `, ${esc(r.car)}` : ''}</option>`;
    $('a').innerHTML = laps.map((r) => option(r, a)).join(''); $('b').innerHTML = laps.filter((r) => r.lapId !== a).map((r) => option(r, b)).join('') || '<option>No other lap yet</option>';
    $('b').disabled = laps.length < 2; $('pick').hidden = false;
    $('title').textContent = `${one.track} ${one.layout}`; $('sub').textContent = !two || one.car === two.car ? one.car : `${one.car} against ${two.car}`;
    document.title = `${two ? `${one.name} against ${two.name}` : one.name}, ${one.track} ${one.layout} · Curb & Apex`;
    $('board').href = boardUrl({ ...on, all: true });
    history.replaceState(null, '', raceUrl(one, two));
    $('race').hidden = false;
    stop = play([one, two].filter(Boolean).map((l, i) => ({ name: l.name || 'Unnamed driver', driver: l.driver, lapMs: l.lapMs, tel: tels[i], run: playable(tels[i]) })));
    return '';
  });
  $('a').onchange = (e) => { a = Number(e.target.value); if (a === b) b = null; load(); };
  $('b').onchange = (e) => { b = Number(e.target.value); load(); };
  $('share').onclick = async (e) => {
    const btn = e.currentTarget;
    try { await navigator.clipboard.writeText(location.href); btn.textContent = 'Link copied'; } catch { btn.textContent = 'Copy it from the address bar'; }
    setTimeout(() => { btn.textContent = 'Copy link'; }, 2500);
  };
  load();
}

/** Plays one or two laps in the page; gives back what ends it. */
function play(laps) {
  const [A, B] = laps, runs = laps.map((l) => l.run), end = Math.max(...runs.map((r) => r.end)), life = new AbortController(), on = (el, ev, fn) => el.addEventListener(ev, fn, { signal: life.signal });
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, m = B && compareLaps(A.tel, B.tel);
  const st = { at: 0, speed: 1, near: true, playing: false, last: 0, raf: 0, across: 0 };
  // the road: halfway between the two laps
  const same = B && A.run.n === B.run.n, road = { x: smooth(same ? A.run.x.map((v, i) => (v + B.run.x[i]) / 2) : A.run.x, 6), z: smooth(same ? A.run.z.map((v, i) => (v + B.run.z[i]) / 2) : A.run.z, 6) };
  const box = { x0: Math.min(...road.x), x1: Math.max(...road.x), z0: Math.min(...road.z), z1: Math.max(...road.z) };
  const path = (l, every = 1) => { const p = new Path2D(); for (let i = 0; i < l.x.length; i += every) p.lineTo(l.x[i], l.z[i]); return p; };
  const roadPath = path(road); roadPath.closePath();
  const lines = runs.map((r) => path(r)), small = path(road, 6); small.closePath();
  const gaps = B ? Array.from({ length: 400 }, (_, i) => gapAt(A.run, B.run, (i / 399) * end)) : null;

  $('at').max = Math.ceil(end); $('gap').hidden = !B;
  $('cars').innerHTML = laps.map((l, i) => `<div class="car-card ${i ? 'b' : 'a'}"><div><h3>${driverLink(l.driver, l.name)}</h3><span class="lap">${lapTime(l.lapMs)}</span></div>
    <p><b class="v"></b> km/h <span class="muted">gear <b class="g"></b></span></p><label>Throttle<i><u class="thr"></u></i></label><label>Brake<i><u class="brk"></u></i></label></div>`).join('');
  const cards = [...$('cars').children].map((c) => Object.fromEntries(['v', 'g', 'thr', 'brk'].map((k) => [k, c.querySelector(`.${k}`)])));
  const ahead = m && m.endS < 0;
  $('where').innerHTML = !m ? '' : `<h2>Where it was decided</h2>${m.top.length ? `<ol class="spots">${m.top.map((c, i) => `<li><button type="button" class="cmp" data-i="${i}">Show</button><b>${Math.abs(c.lossS).toFixed(2)} s</b><span>${esc(ahead ? A.name : B.name)} is faster here. Slowest point: ${Math.round(c.a)} km/h for ${esc(A.name)}, ${Math.round(c.b)} for ${esc(B.name)}.</span></li>`).join('')}</ol>` : '<p class="muted">No single corner stands out.</p>'}`;
  const seg = (el, items, get, set) => { el.innerHTML = items.map(([, l]) => `<button type="button">${l}</button>`).join(''); const show = () => [...el.children].forEach((b, i) => b.setAttribute('aria-pressed', items[i][0] === get())); [...el.children].forEach((b, i) => { b.onclick = () => { set(items[i][0]); show(); draw(); }; }); show(); };

  /** Sizes a canvas to its place on the page; gives its drawing surface in page pixels. */
  const surface = (cv) => {
    const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), w = Math.round(r.width * d), h = Math.round(r.height * d);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, r.width, r.height); c.lineJoin = c.lineCap = 'round';
    return { c, w: r.width, h: r.height };
  };
  const place = (r) => { const i = sampleAt(r, st.at), j = Math.min(r.n - 1, i + 2), k = Math.max(0, i - 2); return { i, x: mix(r.x, i), z: mix(r.z, i), turn: Math.atan2(mix(r.z, j) - mix(r.z, k), mix(r.x, j) - mix(r.x, k)), brk: mix(r.brk, i), thr: mix(r.thr, i), spd: mix(r.spd, i), gear: r.gear[Math.round(i)] }; };

  function draw() {
    const { c, w, h } = surface($('view')), cars = runs.map(place), far = Math.min((w - 60) / (box.x1 - box.x0 || 1), (h - TOP - 30) / (box.z1 - box.z0 || 1));
    let k = far, cx = (box.x0 + box.x1) / 2, cz = (box.z0 + box.z1) / 2 - (TOP - 30) / 2 / k;
    if (st.near) {
      const apart = cars[1] ? Math.max(Math.abs(cars[0].x - cars[1].x), Math.abs(cars[0].z - cars[1].z) * (w / h)) : 0, both = apart * 1.6 < NEAR.max;
      const want = Math.max(NEAR.min, Math.min(NEAR.max, both ? apart * 1.6 : NEAR.min));
      st.across = st.across && st.playing ? st.across + (want - st.across) * 0.06 : want;
      k = w / st.across;
      [cx, cz] = both && cars[1] ? [(cars[0].x + cars[1].x) / 2, (cars[0].z + cars[1].z) / 2] : [cars[0].x, cars[0].z];
    }
    c.save(); c.translate(w / 2, h / 2); c.scale(k, k); c.translate(-cx, -cz);
    const wide = Math.max(ROAD_M, 9 / k);
    c.strokeStyle = '#4a5461'; c.lineWidth = wide + 1.2 / Math.max(k, 1) + 0.5; c.stroke(roadPath); c.strokeStyle = '#262c35'; c.lineWidth = wide; c.stroke(roadPath);
    { // the start line, across the road
      const t = Math.atan2(road.z[3] - road.z[0], road.x[3] - road.x[0]) + Math.PI / 2, r = wide / 2;
      c.strokeStyle = '#eceeea'; c.lineWidth = Math.max(0.8, 2 / k); c.lineCap = 'butt'; c.beginPath(); c.moveTo(road.x[0] - Math.cos(t) * r, road.z[0] - Math.sin(t) * r); c.lineTo(road.x[0] + Math.cos(t) * r, road.z[0] + Math.sin(t) * r); c.stroke(); c.lineCap = 'round';
    }
    if (st.near) lines.forEach((l, i) => { c.globalAlpha = 0.45; c.strokeStyle = COLOURS[i]; c.lineWidth = 1.5 / k; c.stroke(l); c.globalAlpha = 1; });
    for (let i = cars.length - 1; i >= 0; i--) {
      const s = cars[i], big = Math.max(1, (st.near ? 26 : 15) / (CAR.l * k));
      c.save(); c.translate(s.x, s.z); c.rotate(s.turn); c.scale(big, big);
      c.fillStyle = COLOURS[i]; c.strokeStyle = '#0c0f14'; c.lineWidth = 0.35; c.beginPath(); c.roundRect(-CAR.l / 2, -CAR.w / 2, CAR.l, CAR.w, [0.5, 0.9, 0.9, 0.5]); c.stroke(); c.fill();
      c.fillStyle = '#0c0f14'; c.beginPath(); c.roundRect(-0.9, -0.72, 1.7, 1.44, 0.4); c.fill();
      if (s.brk > 0.05) { c.fillStyle = RED; c.fillRect(-CAR.l / 2 - 0.1, -CAR.w / 2, 0.55, 0.6); c.fillRect(-CAR.l / 2 - 0.1, CAR.w / 2 - 0.6, 0.55, 0.6); }
      c.restore();
    }
    c.restore();
    c.font = '600 15px Barlow, sans-serif'; c.textBaseline = 'middle';
    cars.forEach((s, i) => { // names next to the cars, the one further down the picture below its car
      const x = w / 2 + (s.x - cx) * k, y = h / 2 + (s.z - cz) * k, low = cars[1] && s.z > cars[1 - i].z, name = laps[i].name, tw = c.measureText(name).width, X = Math.max(6, Math.min(w - tw - 6, x - tw / 2)), Y = y + (low ? 30 : -30);
      c.lineWidth = 4; c.strokeStyle = '#0c0f14'; c.strokeText(name, X, Y); c.fillStyle = COLOURS[i]; c.fillText(name, X, Y);
    });
    if (st.near && w > 560) { // where on the track this is
      const s = 130 / Math.max(box.x1 - box.x0, box.z1 - box.z0, 1), X = (v) => w - 95 + (v - (box.x0 + box.x1) / 2) * s, Z = (v) => h - 85 + (v - (box.z0 + box.z1) / 2) * s;
      c.save(); c.translate(X(0), Z(0)); c.scale(s, s); c.strokeStyle = '#6a7583'; c.lineWidth = 3 / s; c.stroke(small); c.restore();
      cars.forEach((o, i) => { c.fillStyle = COLOURS[i]; c.beginPath(); c.arc(X(o.x), Z(o.z), 4.5, 0, 7); c.fill(); });
    }
    cards.forEach((el, i) => { const s = cars[i]; el.v.textContent = Math.round(s.spd); el.g.textContent = s.gear > 0 ? s.gear : s.gear < 0 ? 'R' : 'N'; el.thr.style.width = `${Math.round(s.thr * 100)}%`; el.brk.style.width = `${Math.round(s.brk * 100)}%`; });
    if (B) {
      const g = st.at >= end ? (A.lapMs - B.lapMs) / 1000 : gapAt(A.run, B.run, st.at), box2 = $('gap');
      box2.className = `gap ${Math.abs(g) < 0.005 ? '' : g < 0 ? 'a' : 'b'}`; box2.firstChild.textContent = Math.abs(g).toFixed(st.at >= end ? 3 : 2); box2.lastChild.textContent = Math.abs(g) < 0.005 ? 'level' : `s, ${(g < 0 ? A : B).name} ahead`;
    }
    $('time').textContent = lapTime(Math.min(st.at, end)); $('at').value = st.at;
    const done = st.at >= end, over = $('over'); over.hidden = !done;
    if (done) over.innerHTML = B ? (A.lapMs === B.lapMs ? '<b>The same time</b>' : `<b>${esc((A.lapMs < B.lapMs ? A : B).name)} wins</b><span>by ${(Math.abs(A.lapMs - B.lapMs) / 1000).toFixed(3)} s</span>`) : `<b>${lapTime(A.lapMs)}</b>`;
    strip();
  }
  /** The gap over the lap, above the slider: up = cyan ahead. */
  function strip() {
    const { c, w, h } = surface($('strip'));
    if (!gaps) return;
    const top = Math.max(0.1, ...gaps.map(Math.abs)), X = (i) => 8 + (i / (gaps.length - 1)) * (w - 16), Y = (g) => h / 2 + (g / top) * (h / 2 - 3);
    c.strokeStyle = '#3a424d'; c.lineWidth = 1; c.beginPath(); c.moveTo(8, h / 2); c.lineTo(w - 8, h / 2); c.stroke();
    for (const [i, clip] of [[0, [0, 0, w, h / 2]], [1, [0, h / 2, w, h / 2]]]) { c.save(); c.beginPath(); c.rect(...clip); c.clip(); c.strokeStyle = COLOURS[i]; c.lineWidth = 2; c.beginPath(); gaps.forEach((g, n) => c.lineTo(X(n), Y(g))); c.stroke(); c.restore(); }
    const x = 8 + (Math.min(st.at, end) / end) * (w - 16); c.strokeStyle = '#eceeea'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke();
  }
  const label = () => { $('play').textContent = st.playing ? 'Pause' : st.at >= end ? 'Again' : 'Play'; };
  const step = (now) => {
    if (!st.playing) return;
    st.at = Math.min(end, st.at + Math.min(100, now - st.last) * st.speed); st.last = now;
    if (st.at >= end) st.playing = false;
    draw(); label();
    if (st.playing) st.raf = requestAnimationFrame(step);
  };
  const run = (yes) => { cancelAnimationFrame(st.raf); st.playing = yes; if (yes) { if (st.at >= end) st.at = 0; st.last = performance.now(); st.raf = requestAnimationFrame(step); } label(); draw(); };
  const seek = (ms) => { st.at = Math.max(0, Math.min(end, ms)); st.across = 0; label(); draw(); };

  seg($('speeds'), SPEEDS.map((s) => [s, `${s}×`]), () => st.speed, (v) => { st.speed = v; });
  seg($('views'), [[true, 'Follow the cars'], [false, 'Whole track']], () => st.near, (v) => { st.near = v; });
  on($('play'), 'click', () => run(!st.playing));
  on($('at'), 'input', (e) => seek(Number(e.target.value)));
  on($('stage'), 'click', () => run(!st.playing));
  on($('stage'), 'keydown', (e) => { if (e.key === ' ') run(!st.playing); else if (e.key === 'ArrowLeft') seek(st.at - 1000); else if (e.key === 'ArrowRight') seek(st.at + 1000); else return; e.preventDefault(); });
  on($('where'), 'click', (e) => { const i = e.target.closest('.cmp')?.dataset.i; if (i == null) return; seek(Math.min(...runs.map((r) => r.t[Math.min(r.n - 1, m.top[i].at)])) - LEAD_IN_MS); run(true); $('stage').scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' }); });
  const size = new ResizeObserver(() => draw()); size.observe($('view'));
  document.fonts?.ready.then(() => { if (!life.signal.aborted) draw(); });
  run(!still);
  return () => { st.playing = false; cancelAnimationFrame(st.raf); life.abort(); size.disconnect(); };
}
