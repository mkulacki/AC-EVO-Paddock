// curbandapex.com: fills the leaderboard parts of each page from the public API of the same server (leaderboard/worker.js).
// Everything a driver or the game typed (names, cars, tracks) goes in through esc().
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const lapTime = (ms) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}`;
export const daysLeft = (end, now = Date.now()) => { const d = Math.ceil((end - now) / 864e5); return d > 1 ? `${d} days left` : d === 1 ? 'Last day' : 'Ended'; };
const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== ''));
export const boardUrl = (b) => `/board?${q({ track: b.track, layout: b.layout, car: b.class ? null : b.car, class: b.class })}`;
const driverLink = (id, name) => (/^\d{17}$/.test(id) ? `<a href="/driver?id=${id}">${esc(name || 'Unnamed driver')}</a>` : esc(name || 'Unnamed driver'));
const where = (b) => `<b>${esc(b.track)}</b> ${esc(b.layout)}`;

async function api(path) {
  const r = await fetch(`/v1/${path}`);
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw Object.assign(new Error(d.error || 'The server did not answer'), { status: r.status });
  return d;
}
/** Loads into el; when that fails, says so with a way to try again. */
async function fill(el, load) {
  el.innerHTML = '<p class="note" role="status">Loading…</p>';
  try { el.innerHTML = await load(); } catch (e) {
    console.error(e);
    el.innerHTML = '<p class="note" role="alert">The leaderboards could not be loaded. <button type="button">Try again</button></p>';
    el.querySelector('button').onclick = () => fill(el, load);
  }
}
const $ = (id) => document.getElementById(id);
const note = (t) => `<p class="note">${t}</p>`;

export const boardsTable = (list) => (!list.length ? note('No leaderboard matches. Clear the filters to see them all.') : `<div class="scroll"><table>
  <thead><tr><th>Track and car</th><th class="num">Drivers</th><th class="num">Fastest lap</th></tr></thead><tbody>${list.map((b) => `<tr>
    <td><a href="${esc(boardUrl(b))}">${where(b)}</a><small>${b.class ? `${esc(b.class)} class, ${b.cars} cars` : esc(b.car)}</small></td>
    <td class="num">${b.drivers}</td><td class="num lap">${lapTime(b.best)}</td></tr>`).join('')}</tbody></table></div>`);

export const lapsTable = (rows, { cls = false } = {}) => (!rows.length ? note('No laps here yet. The first one takes first place.') : `<div class="scroll"><table>
  <thead><tr><th class="pos">Place</th><th>Driver</th>${cls ? '<th>Car</th>' : ''}<th class="num opt">Sectors</th><th class="num opt">Track temp.</th><th class="opt">Game version</th><th class="opt">Date</th><th class="num">Gap</th><th class="num">Lap</th></tr></thead>
  <tbody>${rows.map((r, i) => `<tr${i ? '' : ' class="first"'}><td class="pos">${i + 1}</td><td>${driverLink(r.driver, r.name)}</td>${cls ? `<td>${esc(r.car)}</td>` : ''}
    <td class="num opt">${(r.sectors || []).map((s) => (s / 1000).toFixed(3)).join(' &nbsp; ')}</td><td class="num opt">${r.roadC == null ? '–' : `${Math.round(r.roadC)} °C`}</td>
    <td class="opt">${esc((r.game || '–').split('+')[0])}</td><td class="opt">${new Date(r.drivenAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
    <td class="num">${i ? `+${((r.lapMs - rows[0].lapMs) / 1000).toFixed(3)}` : '–'}</td><td class="num lap">${lapTime(r.lapMs)}</td></tr>`).join('')}</tbody></table></div>`);

const pages = {
  home() {
    fill($('boards'), async () => { const { combos } = await api('combos'); $('allBoards').textContent = `All ${combos.length} leaderboards`; return boardsTable([...combos].sort((a, b) => b.drivers - a.drivers).slice(0, 6)); });
    fill($('challenge'), async () => {
      const { challenge: c, rows } = await api('challenge');
      if (!c) return note('No challenge this week.');
      return `<p class="muted">This week's challenge</p><h3>${esc(c.track)} ${esc(c.layout)}</h3><p>${esc(c.car)}</p>
        ${rows.length ? `<p class="big">${lapTime(rows[0].lapMs)}</p><p class="muted">by ${driverLink(rows[0].driver, rows[0].name)}. ${daysLeft(c.endsAt)}.</p>` : `<p class="muted">Nobody has set a time yet. ${daysLeft(c.endsAt)}.</p>`}
        <a class="btn main" href="${esc(boardUrl(c))}">See the leaderboard</a>`;
    });
  },
  async leaderboards() {
    const list = $('list'), text = $('text'), track = $('track'), kind = $('kind'), url = new URLSearchParams(location.search);
    await fill(list, async () => {
      const d = await api('combos'), boards = [...d.combos, ...d.classes.map((c) => ({ ...c, class: c.car_class }))].sort((a, b) => b.drivers - a.drivers || a.track.localeCompare(b.track));
      const names = [...new Set(d.combos.map((c) => c.track))].sort();
      track.innerHTML = `<option value="">All tracks</option>${names.map((n) => `<option>${esc(n)}</option>`).join('')}`;
      if (names.includes(url.get('track'))) track.value = url.get('track');
      kind.value = url.get('kind') === 'class' ? 'class' : 'car';
      text.value = url.get('q') || '';
      const show = () => {
        const words = text.value.toLowerCase().split(/\s+/).filter(Boolean);
        const hit = boards.filter((b) => (kind.value === 'class') === !!b.class && (!track.value || b.track === track.value)
          && words.every((w) => `${b.track} ${b.layout} ${b.class || b.car}`.toLowerCase().includes(w)));
        history.replaceState(null, '', `?${q({ q: text.value, track: track.value, kind: kind.value === 'class' ? 'class' : '' })}`);
        return boardsTable(hit);
      };
      for (const e of [text, track, kind]) e.oninput = () => { list.innerHTML = show(); };
      return show();
    });
  },
  board() {
    const p = new URLSearchParams(location.search), b = { track: p.get('track'), layout: p.get('layout') || '', car: p.get('car'), class: p.get('class') };
    if (!b.track || (!b.car && !b.class)) { location.replace('/leaderboards'); return; }
    $('title').textContent = `${b.track} ${b.layout}`; $('sub').textContent = b.class ? `${b.class} class: any car of the class` : b.car;
    document.title = `${b.track} ${b.layout}, ${b.class || b.car} · Curb & Apex`;
    const game = $('game'), load = () => fill($('list'), async () => lapsTable((await api(`board?${q({ ...b, game: game.value })}`)).rows, { cls: !!b.class }));
    api(`versions?${q(b)}`).then(({ versions }) => { game.innerHTML = `<option value="">All versions</option>${versions.filter((v) => v.game).map((v) => `<option value="${esc(v.game)}">${esc(v.game.split('+')[0])}</option>`).join('')}`; }).catch(() => { /* the filter keeps "All versions" */ });
    game.oninput = load;
    load();
  },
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
      $('sub').textContent = `On ${d.boards.length} leaderboard${d.boards.length === 1 ? '' : 's'}`;
      const boards = [...d.boards].sort((a, b) => b.of - a.of || a.rank - b.rank);
      return `<div class="scroll"><table><thead><tr><th>Track and car</th><th class="num">Place</th><th class="opt">Driver ahead</th><th class="num">Lap</th></tr></thead><tbody>${boards.map((b) => `<tr>
        <td><a href="${esc(boardUrl(b))}">${where(b)}</a><small>${esc(b.car)}</small></td><td class="num">${b.rank} of ${b.of}</td>
        <td class="opt">${b.ahead ? `${driverLink(b.ahead.driver, b.ahead.name)}<small>${((b.lapMs - b.ahead.lapMs) / 1000).toFixed(3)} s faster</small>` : '–'}</td><td class="num lap">${lapTime(b.lapMs)}</td></tr>`).join('')}</tbody></table></div>`;
    });
  },
};
if (typeof document !== 'undefined') pages[document.body.dataset.page]?.();
