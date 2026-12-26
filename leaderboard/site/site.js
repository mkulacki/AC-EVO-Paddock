// curbandapex.com: fills the leaderboard parts of each page from the public API of the same server (leaderboard/worker.js).
// Everything a driver or the game typed (names, cars, tracks) goes in through esc().
import { compareLaps, duelHtml, bestSectors, recordsGrid, aidsText, AID_BOARDS } from './shared/boardparts.js';
import { decodeTel, fromBase64 } from './shared/telcodec.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const lapTime = (ms) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}`;
export const daysLeft = (end, now = Date.now()) => { const d = Math.ceil((end - now) / 864e5); return d > 1 ? `${d} days left` : d === 1 ? 'Last day' : 'Ended'; };
export const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== ''));
export const boardUrl = (b) => `/board?${q({ track: b.track, layout: b.layout, car: b.class ? null : b.car, class: b.class, game: b.all ? 'all' : null })}`; // all: every game version, else the newest
export const raceUrl = (a, b) => `/race?${q({ a: a.lapId, b: b?.lapId })}`;
export const driverLink = (id, name) => (/^\d{17}$/.test(id) ? `<a href="/driver?id=${id}">${esc(name || 'Unnamed driver')}</a>` : esc(name || 'Unnamed driver'));
const where = (b) => `<b>${esc(b.track)}</b> ${esc(b.layout)}`;

export async function api(path) {
  const r = await fetch(`/v1/${path}`);
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw Object.assign(new Error(d.error || 'The server did not answer'), { status: r.status });
  return d;
}
/** Loads into el; when that fails, says so with a way to try again. */
export async function fill(el, load) {
  el.innerHTML = '<p class="note" role="status">Loading…</p>';
  try { el.innerHTML = await load(); } catch (e) {
    console.error(e);
    el.innerHTML = '<p class="note" role="alert">The leaderboards could not be loaded. <button type="button">Try again</button></p>';
    el.querySelector('button').onclick = () => fill(el, load);
  }
}
export const $ = (id) => document.getElementById(id);
/** The game version filter: the newest version until "All versions" is picked or ?game=all asks for it. */
const newestName = (v) => { if (v) $('game').options[0].textContent = `AC EVO ${v} (newest)`; };
const wantsAll = () => new URLSearchParams(location.search).get('game') === 'all';
export const note = (t) => `<p class="note">${t}</p>`;

export const boardsTable = (list) => (!list.length ? note('No leaderboard matches. Clear the filters to see them all.') : `<div class="scroll"><table>
  <thead><tr><th>Track and car</th><th class="num">Drivers</th><th class="num">Fastest lap</th></tr></thead><tbody>${list.map((b) => `<tr>
    <td><a href="${esc(boardUrl(b))}">${where(b)}</a><small>${b.class ? `${esc(b.class)} class, ${b.cars} cars` : esc(b.car)}</small></td>
    <td class="num">${b.drivers}</td><td class="num lap">${lapTime(b.best)}</td></tr>`).join('')}</tbody></table></div>`);

export const gap = (ms) => `+${(ms / 1000).toFixed(3)}`;
const secs = (ms) => (ms / 1000).toFixed(3);
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const dayTime = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); // the visitor's own time zone
/** Sector times: columns on a wide screen, one line under the row's name on a phone. */
const sectorCount = (rows) => Math.max(...rows.map((r) => r.sectors.length));
const sectorHeads = (n) => Array.from({ length: n }, (_, k) => `<th class="num opt">S${k + 1}</th>`).join('');
const sectorCells = (r, n, best) => Array.from({ length: n }, (_, k) => `<td class="num opt${best && r.sectors[k] === best.best[k].ms ? ' best' : ''}">${r.sectors[k] == null ? '–' : secs(r.sectors[k])}</td>`).join('');
const sectorLine = (r, best) => (r.sectors.length ? `<small class="phone">${r.sectors.map((ms, k) => (best && ms === best.best[k].ms ? `<span class="best">${secs(ms)}</span>` : secs(ms))).join(' · ')}</small>` : '');
/** A board: gaps to the first and to the driver ahead, sectors (the best of each marked), Compare where telemetry was shared and Setup where a setup was. */
const rowButton = (what, i) => `<button type="button" class="cmp" data-do="${what}" data-i="${i}" aria-expanded="false">${what}</button> `;
export const lapsTable = (rows, { cls = false } = {}) => {
  if (!rows.length) return note('No laps here yet. The first one takes first place.');
  const best = bestSectors(rows), n = sectorCount(rows), withTel = rows.filter((r) => r.tel), canCompare = withTel.length > 1, last = rows.some((r) => r.tel || r.setup);
  return `<div class="scroll"><table class="laps">
  <thead><tr><th class="pos">Place</th><th>Driver</th>${cls ? '<th class="opt">Car</th>' : ''}<th class="num">Lap</th><th class="num">To first</th><th class="num opt">To next</th>${sectorHeads(n)}<th class="opt">Aids</th><th class="num opt">Track</th><th class="opt">Game</th><th class="opt">Date</th>${last ? '<th><span class="sr">Setup, compare and watch</span></th>' : ''}</tr></thead>
  <tbody>${rows.map((r, i) => `<tr${i ? '' : ' class="first"'}><td class="pos">${i + 1}</td><td>${driverLink(r.driver, r.name)}${sectorLine(r, best)}</td>${cls ? `<td class="opt">${esc(r.car)}</td>` : ''}
    <td class="num lap">${lapTime(r.lapMs)}</td><td class="num">${i ? gap(r.lapMs - rows[0].lapMs) : '–'}</td><td class="num opt muted">${i ? gap(r.lapMs - rows[i - 1].lapMs) : '–'}</td>
    ${sectorCells(r, n, best)}
    <td class="opt muted">${aidsText(r.aids)}</td><td class="num opt muted">${r.roadC == null ? '–' : `${Math.round(r.roadC)} °C`}</td><td class="opt muted">${esc((r.game || '–').split('+')[0])}</td><td class="opt muted">${day(r.drivenAt)}</td>
    ${last ? `<td class="num">${r.setup ? rowButton('Setup', i) : ''}${r.tel ? `${canCompare ? rowButton('Compare', i) : ''}<a class="watch" href="${raceUrl(r, withTel.find((x) => x !== r))}">Watch</a>` : ''}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
};
export const bestStrip = (rows) => {
  const b = rows.length > 1 && bestSectors(rows);
  if (!b) return '';
  const d = rows[0].lapMs - b.ms;
  return `<div class="best-strip"><div><small>Theoretical best lap</small><b>${lapTime(b.ms)}</b><small>${d ? `${secs(d)} s faster than first place` : 'First place has every best sector'}</small></div>${b.best.map((s, k) => `
    <div><small>Best sector ${k + 1}</small><b>${secs(s.ms)}</b><small>${esc(s.name)}</small></div>`).join('')}</div>`;
};
export const recordsTable = (list) => (!list.length ? note('No records match.') : recordsGrid(list, (r) => `<a class="lap" href="${esc(boardUrl(r))}">${lapTime(r.lapMs)}</a><small>${esc(r.name)}</small>`));
export const latestTable = (laps) => {
  if (!laps.length) return note('No laps yet.');
  const n = sectorCount(laps);
  return `<div class="scroll"><table>
  <thead><tr><th>Driver</th><th>Track and car</th><th class="num">Place</th><th class="num">Lap</th>${sectorHeads(n)}<th class="num opt">Sent</th></tr></thead><tbody>${laps.map((r) => `<tr>
    <td>${driverLink(r.driver, r.name)}</td><td><a href="${esc(boardUrl({ ...r, all: r.older }))}">${where(r)}</a><small>${esc(r.car)}</small>${sectorLine(r)}<small class="phone">${dayTime(r.receivedAt)}</small></td><td class="num">${r.rank ?? '–'}</td>
    <td class="num lap">${lapTime(r.lapMs)}</td>${sectorCells(r, n)}<td class="num opt muted">${dayTime(r.receivedAt)}</td></tr>`).join('')}</tbody></table></div>`;
};

/** The time left, in parts that read as a clock. */
export const clockHtml = (ms) => {
  if (ms <= 0) return '<span><b>Over</b></span>';
  const s = Math.floor(ms / 1000), two = (v) => String(v).padStart(2, '0');
  return [[Math.floor(s / 86400), 'days'], [two(Math.floor(s / 3600) % 24), 'hours'], [two(Math.floor(s / 60) % 60), 'min'], [two(s % 60), 's']].map(([v, l]) => `<span><b>${v}</b><small>${l}</small></span>`).join('');
};
/** The week's board; first: the fastest lap with telemetry, which the others race against. */
export const challengeTable = (rows, first) => (!rows.length ? note('Nobody has set a time yet. The first lap leads.') : `<div class="scroll"><table class="laps">
  <thead><tr><th class="pos">Place</th><th>Driver</th><th class="num">Lap</th><th class="num">To first</th><th class="num">Points</th><th><span class="sr">Setup and watch</span></th></tr></thead><tbody>${rows.map((r, i) => `<tr${i ? '' : ' class="first"'}>
    <td class="pos">${i + 1}</td><td>${driverLink(r.driver, r.name)}</td><td class="num lap">${lapTime(r.lapMs)}</td><td class="num">${i ? gap(r.lapMs - rows[0].lapMs) : '–'}</td><td class="num">${r.points}</td>
    <td class="num">${r.setup ? rowButton('Setup', i) : ''}${r.tel ? `<a class="watch" href="${raceUrl(r, r === first ? rows.find((x) => x.tel && x !== r) : first)}">Watch</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`);
export const standingsTable = (list) => (!list.length ? note('No points yet.') : `<table><thead><tr><th class="pos">Place</th><th>Driver</th><th class="num">Weeks</th><th class="num">Won</th><th class="num">Points</th></tr></thead>
  <tbody>${list.map((d, i) => `<tr${i ? '' : ' class="first"'}><td class="pos">${i + 1}</td><td>${driverLink(d.driver, d.name)}</td><td class="num">${d.weeks}</td><td class="num">${d.wins}</td><td class="num lap">${d.points}</td></tr>`).join('')}</tbody></table>`);
export const weeksTable = (weeks) => (!weeks.length ? '' : `<table><thead><tr><th>Week</th><th class="num">Fastest</th></tr></thead><tbody>${[...weeks].reverse().map((w) => `<tr><td><a href="/challenge?${q({ week: w.week })}">${where(w)}</a><small>${esc(w.car)}</small></td>
  <td class="num">${w.winner ? `<span class="lap">${lapTime(w.winner.lapMs)}</span><small>${esc(w.winner.name || 'Unnamed driver')}${w.current ? ', leading' : ''}</small>` : '<small>Nobody drove</small>'}</td></tr>`).join('')}</tbody></table>`);

const unzip = async (b64) => new Response(new Blob([fromBase64(b64)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
/** A lap's telemetry, unpacked (each one is read once per visit). */
const tels = new Map();
export const telOf = (id) => {
  if (!tels.has(id)) {
    tels.set(id, api(`telemetry?lap=${id}`).then(async ({ tel }) => decodeTel(new Uint8Array(await unzip(tel))))
      .catch((e) => { tels.delete(id); throw e; }));
  }
  return tels.get(id);
};
/** Copies an address, and says so on the button. */
export async function copyLink(btn, url) {
  try { await navigator.clipboard.writeText(url); btn.textContent = 'Link copied'; } catch { btn.textContent = 'Could not copy'; }
  setTimeout(() => { btn.textContent = 'Copy link'; }, 2500);
}
/** Compare and Setup open under their row, one at a time. */
function openRows(list, rows) {
  list.onclick = (e) => {
    const btn = e.target.closest('.cmp[data-do]'); if (!btn) return;
    const tr = btn.closest('tr'), open = btn.getAttribute('aria-expanded') === 'true';
    for (const x of list.querySelectorAll('.duel-row')) x.remove();
    for (const x of list.querySelectorAll('.cmp[aria-expanded=true]')) { x.setAttribute('aria-expanded', 'false'); x.textContent = x.dataset.do; x.closest('tr').classList.remove('open'); }
    if (open) return;
    btn.setAttribute('aria-expanded', 'true'); btn.textContent = 'Close'; tr.classList.add('open');
    const row = document.createElement('tr'), td = row.insertCell(), all = rows();
    row.className = 'duel-row'; td.colSpan = tr.cells.length; tr.after(row);
    (btn.dataset.do === 'Setup' ? showSetup : showDuel)(td, all[btn.dataset.i], all);
  };
}
/** A lap against any other of the board: the first place, until another one is picked. */
function showDuel(td, a, rows) {
  const others = rows.filter((r) => r.tel && r !== a);
  td.innerHTML = `<div class="duel-bar"><label>${esc(a.name || 'Unnamed driver')} against<select>${others.map((r, i) => `<option value="${i}">${rows.indexOf(r) + 1}. ${esc(r.name || 'Unnamed driver')}, ${lapTime(r.lapMs)}</option>`).join('')}</select></label>
    <a class="btn">Watch them race</a><button type="button" class="btn">Copy link</button></div><div></div>`;
  const pick = td.querySelector('select'), link = td.querySelector('a'), out = td.lastElementChild;
  const load = async () => {
    const b = others[pick.value];
    link.href = raceUrl(a, b);
    out.innerHTML = '<p class="note" role="status">Loading…</p>';
    let html;
    try {
      const m = compareLaps(...await Promise.all([telOf(a.lapId), telOf(b.lapId)]));
      html = m ? duelHtml(m, a.name, b.name) : note('These two laps were recorded differently and cannot be compared.');
    } catch (e) { console.error(e); html = note('The telemetry of these laps could not be loaded.'); }
    if (b === others[pick.value]) out.innerHTML = html; // another one may have been picked meanwhile
  };
  pick.onchange = load;
  td.querySelector('button').onclick = (e) => copyLink(e.currentTarget, link.href);
  load();
}
/** The name Curb & Apex reads the track from when the file is imported: "<car> - <track> - <name>". */
export const setupFile = (s) => `${[s.car, s.track, `${s.name || 'Shared'} (${s.driver || 'leaderboard'})`].map((x) => String(x).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+-\s+/g, ' ').trim().slice(0, 80)).join(' - ')}.carsetup`;
export const setupHtml = (s) => `<div class="setup"><h3>${esc(s.name ? `Setup “${s.name}”` : s.stock ? 'The game\'s own setup' : 'Shared setup')}</h3>${s.stock || !s.data
  ? '<p>This lap was driven on a setup that comes with the game. Pick it in the game\'s setup screen.</p>'
  : `<p>Setup of ${esc(s.driver || 'this driver')} for ${esc(s.car)} at ${esc(s.track)} ${esc(s.layout)}.</p><p><button type="button" class="btn main">Download setup</button></p>
    <p>Open Setups in the Curb &amp; Apex app and import the file. Then load it in the game's setup screen.</p>`}</div>`;
async function showSetup(td, r) {
  td.innerHTML = '<p class="note" role="status">Loading…</p>';
  try {
    const s = await api(`setup?lap=${r.lapId}`);
    td.innerHTML = setupHtml(s);
    const btn = td.querySelector('button');
    if (btn) btn.onclick = async () => {
      try {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([await unzip(s.data)])); a.download = setupFile(s); a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      } catch (e) { console.error(e); btn.textContent = 'This setup cannot be read'; btn.disabled = true; }
    };
  } catch (e) { console.error(e); td.innerHTML = note(e.status === 404 ? 'This setup is no longer shared.' : 'The setup could not be loaded.'); }
}

const pages = {
  home() {
    fill($('boards'), async () => { const { combos } = await api('combos?game=latest'); $('allBoards').textContent = `All ${combos.length} leaderboards`; return boardsTable([...combos].sort((a, b) => b.drivers - a.drivers).slice(0, 6)); });
    fill($('challenge'), async () => {
      const { challenge: c, rows } = await api('challenge');
      if (!c) return note('No challenge this week.');
      return `<p class="muted">This week's challenge</p><h3>${esc(c.track)} ${esc(c.layout)}</h3><p>${esc(c.car)}</p>
        ${rows.length ? `<p class="big">${lapTime(rows[0].lapMs)}</p><p class="muted">by ${driverLink(rows[0].driver, rows[0].name)}. ${daysLeft(c.endsAt)}.</p>` : `<p class="muted">Nobody has set a time yet. ${daysLeft(c.endsAt)}.</p>`}
        <a class="btn main" href="/challenge">Take part</a>`;
    });
  },
  challenge() {
    const p = new URLSearchParams(location.search), week = /^\d{4}-W\d{2}$/.test(p.get('week')) ? p.get('week') : null;
    fill($('list'), async () => {
      const { challenge: c, rows } = await api(`challenge?${q({ week })}`);
      if (!c || c.startsAt > Date.now()) return note('There is no challenge for this week. <a href="/challenge">This week\'s challenge</a>');
      const open = Date.now() < c.endsAt, first = rows.find((r) => r.tel);
      $('label').textContent = c.current ? "This week's challenge" : `Week ${c.week.slice(6)}, ${c.week.slice(0, 4)}`;
      openRows($('list'), () => rows);
      $('title').textContent = `${c.track} ${c.layout}`; $('sub').textContent = c.car; $('join').hidden = !open;
      if (!week) document.title = `Weekly challenge: ${c.track} ${c.layout} · Curb & Apex`;
      const clock = $('clock'), tick = () => { clock.innerHTML = clockHtml(c.endsAt - Date.now()); };
      clock.hidden = false; tick(); if (open) setInterval(tick, 1000);
      return `${challengeTable(rows, first)}<p class="muted fine">${open ? `Open until ${esc(new Date(c.endsAt).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' }))} your time.` : c.final ? 'Final result.' : 'The week is over. Laps driven in time may still arrive for three hours.'}
        ${c.current ? '' : '<a href="/challenge">This week\'s challenge</a> · '}<a href="${esc(boardUrl(c))}">Leaderboard of all laps</a></p>`;
    });
    const n = /^\d+$/.test(p.get('season') ?? '') ? p.get('season') : null;
    fill($('standings'), async () => {
      const { season: s, points, latest } = await api(`season?${q({ n })}`), date = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
      $('seasonTitle').textContent = `Season ${s.n}`;
      $('seasonSub').textContent = `${s.length} weeks, ${date(s.startsAt)} to ${date(s.endsAt - 1)}. ${points.slice(0, 5).join(', ')} points and so on for the first ${points.length}, 1 for everyone else.${s.current ? ' This week counts as it stands now.' : ''}`;
      $('seasons').innerHTML = latest > 1 ? Array.from({ length: latest }, (_, i) => `<a href="/challenge?season=${i + 1}"${i + 1 === s.n ? ' aria-current="page"' : ''}>Season ${i + 1}</a>`).join('') : '';
      $('weeks').innerHTML = weeksTable(s.weeks);
      return standingsTable(s.standings);
    });
  },
  race() { import('./race.js').then((m) => m.start()); },
  async leaderboards() {
    const list = $('list'), text = $('text'), track = $('track'), kind = $('kind'), game = $('game'), url = new URLSearchParams(location.search);
    if (wantsAll()) game.value = '';
    const load = () => fill(list, async () => {
      const d = await api(`combos?${q({ game: game.value })}`), boards = [...d.combos, ...d.classes.map((c) => ({ ...c, class: c.car_class }))].sort((a, b) => b.drivers - a.drivers || a.track.localeCompare(b.track));
      newestName(d.latest);
      const names = [...new Set(d.combos.map((c) => c.track))].sort(), was = track.value || url.get('track');
      track.innerHTML = `<option value="">All tracks</option>${names.map((n) => `<option>${esc(n)}</option>`).join('')}`;
      if (names.includes(was)) track.value = was;
      const show = () => {
        const words = text.value.toLowerCase().split(/\s+/).filter(Boolean);
        const hit = boards.filter((b) => (kind.value === 'class') === !!b.class && (!track.value || b.track === track.value)
          && words.every((w) => `${b.track} ${b.layout} ${b.class || b.car}`.toLowerCase().includes(w)));
        history.replaceState(null, '', `?${q({ q: text.value, track: track.value, kind: kind.value === 'class' ? 'class' : '', game: game.value ? '' : 'all' })}`);
        return boardsTable(hit.map((b) => ({ ...b, all: !game.value })));
      };
      for (const e of [text, track, kind]) e.oninput = () => { list.innerHTML = show(); };
      return show();
    });
    kind.value = url.get('kind') === 'class' ? 'class' : 'car';
    text.value = url.get('q') || '';
    game.oninput = load;
    await load();
  },
  board() {
    const p = new URLSearchParams(location.search), b = { track: p.get('track'), layout: p.get('layout') || '', car: p.get('car'), class: p.get('class') };
    if (!b.track || (!b.car && !b.class)) { location.replace('/leaderboards'); return; }
    $('title').textContent = `${b.track} ${b.layout}`; $('sub').textContent = b.class ? `${b.class} class: any car of the class` : b.car;
    document.title = `${b.track} ${b.layout}, ${b.class || b.car} · Curb & Apex`;
    let rows = [];
    const aids = $('aids'), game = $('game');
    if (wantsAll()) game.value = '';
    const load = () => fill($('list'), async () => {
      rows = (await api(`board?${q({ ...b, game: game.value, aids: aids.value })}`)).rows;
      $('best').innerHTML = bestStrip(rows);
      const cls = b.class || rows[0]?.carClass, car = b.car || p.get('from');
      const kind = (on, href, text) => `<a href="${esc(href)}"${on ? ' aria-current="page"' : ''}>${esc(text)}</a>`;
      if (cls) $('kinds').innerHTML = (car ? kind(!b.class, boardUrl({ ...b, class: null, car, all: !game.value }), car) : '') + kind(!!b.class, `${boardUrl({ ...b, class: cls, all: !game.value })}${car ? `&from=${encodeURIComponent(car)}` : ''}`, `All ${cls} cars`);
      if (!rows.length && game.value === 'latest' && !aids.value) return note('No laps in the newest game version yet. Pick "All versions" to see the older ones.');
      return lapsTable(rows, { cls: !!b.class });
    });
    openRows($('list'), () => rows);
    api(`versions?${q(b)}`).then(({ versions, latest }) => { newestName(latest); game.insertAdjacentHTML('beforeend', versions.filter((v) => v.game).map((v) => `<option value="${esc(v.game)}">${esc(v.game.split('+')[0])}</option>`).join('')); }).catch(() => { /* the filter keeps its two choices */ });
    aids.innerHTML = AID_BOARDS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
    game.oninput = aids.oninput = load;
    load();
  },
  records() {
    const list = $('list'), track = $('track'), cls = $('cls'), game = $('game'), url = new URLSearchParams(location.search);
    if (wantsAll()) game.value = '';
    const load = () => fill(list, async () => {
      const { records, latest } = await api(`records?${q({ game: game.value })}`), options = (el, all, vals, v) => { el.innerHTML = `<option value="">${all}</option>${vals.map((n) => `<option>${esc(n)}</option>`).join('')}`; if (vals.includes(v)) el.value = v; };
      newestName(latest);
      options(track, 'All tracks', [...new Set(records.map((r) => r.track))].sort(), track.value || url.get('track'));
      options(cls, 'All cars', [...new Set(records.map((r) => r.carClass).filter(Boolean))].sort(), cls.value || url.get('class'));
      const show = () => { history.replaceState(null, '', `?${q({ track: track.value, class: cls.value, game: game.value ? '' : 'all' })}`); return recordsTable(records.filter((r) => (!track.value || r.track === track.value) && (!cls.value || r.carClass === cls.value)).map((r) => ({ ...r, all: !game.value }))); };
      for (const e of [track, cls]) e.oninput = () => { list.innerHTML = show(); };
      return show();
    });
    game.oninput = load;
    load();
  },
  latest() { fill($('list'), async () => latestTable((await api('recent?limit=50')).laps)); },
  drivers() {
    fill($('list'), async () => {
      const { drivers } = await api('drivers');
      return !drivers.length ? note('No drivers yet.') : `<div class="scroll"><table><thead><tr><th>Driver</th><th class="num">Leaderboards</th><th class="num">First places</th><th class="num">Drivers beaten</th></tr></thead>
        <tbody>${drivers.map((d) => `<tr><td>${driverLink(d.driver, d.name)}</td><td class="num">${d.boards}</td><td class="num">${d.wins}</td><td class="num lap">${d.beaten}</td></tr>`).join('')}</tbody></table></div>`;
    });
  },
  driver() {
    const id = new URLSearchParams(location.search).get('id') || '';
    fill($('list'), async () => {
      let d;
      try { d = await api(`driver?${q({ id })}`); } catch (e) { if (e.status !== 404 && e.status !== 400) throw e; $('title').textContent = 'Driver not found'; return note('There is no driver at this address. <a href="/drivers">See all drivers</a>'); }
      $('title').textContent = d.name; document.title = `${d.name} · Curb & Apex`;
      $('sub').textContent = `On ${d.boards.length} leaderboard${d.boards.length === 1 ? '' : 's'}, places among all game versions`;
      const boards = [...d.boards].sort((a, b) => b.of - a.of || a.rank - b.rank);
      return `<div class="scroll"><table><thead><tr><th>Track and car</th><th class="num">Place</th><th class="opt">Driver ahead</th><th class="num">Lap</th></tr></thead><tbody>${boards.map((b) => `<tr>
        <td><a href="${esc(boardUrl({ ...b, all: true }))}">${where(b)}</a><small>${esc(b.car)}</small></td><td class="num">${b.rank} of ${b.of}</td>
        <td class="opt">${b.ahead ? `${driverLink(b.ahead.driver, b.ahead.name)}<small>${((b.lapMs - b.ahead.lapMs) / 1000).toFixed(3)} s faster</small>` : '–'}</td><td class="num lap">${lapTime(b.lapMs)}</td></tr>`).join('')}</tbody></table></div>`;
    });
  },
};
if (typeof document !== 'undefined') pages[document.body.dataset.page]?.();
