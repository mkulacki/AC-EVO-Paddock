// Corner names (TL2): "Druids" instead of "T2". Corners are found from the track's shape (src/track.js), numbered
// T1..Tn: that number stays the key everywhere (drills, bookmarks, reports, AI answers). A name is a label next to it.
//
// Names are stored per track layout (the game's catalogue ids, as brake marks) against the corner's apex as a share of
// the lap, so a game update that renumbers the corners does not move a name to another corner: each name goes to the
// nearest corner within MATCH of its position, and a name with no corner there is listed on the track page to fix
// (never applied silently). Default names (decision TD0) ship only where they were checked against the game's own
// corner list: they apply until the driver saves names for that layout.
import * as db from './db.js';

export const MATCH = 0.02;      // a name follows a corner whose apex is within 2 % of the lap
export const MAX_NAME = 32;
export const HUD_MAX = 14;      // longer names are too wide for the HUD's corner line: it keeps "T2" there

// TD0: checked 2026-11-10 against the game's corner list for Brands Hatch Indy (5 corners; T5 runs from McLaren
// through Clearways and Clark Curve). [apex share of the lap, name]
export const DEFAULTS = {
  'brands_hatch|indy': [[0.142, 'Paddock Hill Bend'], [0.3185, 'Druids'], [0.4486, 'Graham Hill Bend'], [0.6376, 'Surtees'], [0.7274, 'Clearways']],
};

// eslint-disable-next-line no-control-regex
export const cleanName = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '');

let cache = new Map(); // track|layout -> {list, source}
const changeFns = [];
export const onChange = (fn) => { changeFns.push(fn); };

/** The names of a layout: {list: [{pos, name}], source: 'mine' | 'default' | 'none'}. */
export function namesOf(track, layout) {
  const key = `${track}|${layout}`;
  if (cache.has(key)) return cache.get(key);
  let out;
  const mine = db.cornerNames(track, layout);
  if (mine.length) out = { list: mine, source: 'mine' };
  else if (DEFAULTS[key]) out = { list: DEFAULTS[key].map(([pos, name]) => ({ pos, name })), source: 'default' };
  else out = { list: [], source: 'none' };
  cache.set(key, out);
  return out;
}

/** Corner apex as a share of the lap, for a model corner {apexD} on a model of length L. */
export const posOf = (c, L) => (L > 0 ? (((c.apexD / L) % 1) + 1) % 1 : null);
const lapDist = (a, b) => { const d = Math.abs(a - b); return Math.min(d, 1 - d); };

/**
 * Matches stored names to a model's corners: {labels: Map(corner name 'T2' -> label), orphans: [{pos, name}]}.
 * Each name goes to the nearest free corner within MATCH; nearest pairs first.
 */
export function match(model, list) {
  const labels = new Map(), orphans = [];
  if (!model?.corners?.length) return { labels, orphans: [...list] };
  const pairs = [];
  list.forEach((n, i) => model.corners.forEach((c, j) => { const d = lapDist(n.pos, posOf(c, model.L)); if (d <= MATCH) pairs.push({ i, j, d }); }));
  pairs.sort((a, b) => a.d - b.d);
  const usedN = new Set(), usedC = new Set();
  for (const p of pairs) {
    if (usedN.has(p.i) || usedC.has(p.j)) continue;
    usedN.add(p.i); usedC.add(p.j);
    labels.set(model.corners[p.j].name, list[p.i].name);
  }
  list.forEach((n, i) => { if (!usedN.has(i)) orphans.push(n); });
  return { labels, orphans };
}

/** A model's layout key (the catalogue's layout key: its name, lower case, words only). */
export const layoutKeyOf = (model) => String(model?.layout || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Labels for a track model: Map('T2' -> 'Druids'); empty without names or without a model. */
export function labelsFor(model) {
  if (!model?.trackId) return new Map();
  try { return match(model, namesOf(model.trackId, layoutKeyOf(model)).list).labels; } catch { return new Map(); }
}

/** Puts label (and hud, the HUD's short form) on corner objects that have a name 'T<n>', in place; returns them. */
export function label(corners, labels) {
  if (!corners || !labels?.size) return corners;
  for (const c of corners) {
    const l = labels.get(c.name);
    if (l) { c.label = l; c.hud = l.length <= HUD_MAX ? l : c.name; }
  }
  return corners;
}

/** A corner's display name in text: the label when there is one, else T<n>. */
export { cn } from './cornerlabel.js';

/** The track page's view: every corner with its number, position and name, the names that found no corner, defaults. */
export function view(model) {
  const key = { track: model.trackId, layout: layoutKeyOf(model) };
  const { list, source } = namesOf(key.track, key.layout);
  const { labels, orphans } = match(model, list);
  return { ...key, source, hasDefaults: !!DEFAULTS[`${key.track}|${key.layout}`],
    corners: model.corners.map((c) => ({ name: c.name, pos: Math.round(posOf(c, model.L) * 10000) / 10000, dir: c.dir ?? null, label: labels.get(c.name) ?? null })),
    orphans };
}

/**
 * Saves a layout's names from the track page: names = [{pos, name}] (empty names are dropped). reset = back to the
 * defaults (or none). Names further than MATCH from every corner are refused (they would never show).
 */
export function save(model, names, { reset = false } = {}) {
  const key = { track: model.trackId, layout: layoutKeyOf(model) };
  if (!key.track) throw Object.assign(new Error('This track has no track model'), { code: 400 });
  let list = [];
  if (!reset) {
    if (!Array.isArray(names) || names.length > 200) throw Object.assign(new Error('names must be a list'), { code: 400 });
    for (const n of names) {
      const name = cleanName(n?.name), pos = Number(n?.pos);
      if (!name) continue;
      if (!(pos >= 0 && pos < 1)) throw Object.assign(new Error('a corner position is out of range'), { code: 400 });
      if (!model.corners.some((c) => lapDist(pos, posOf(c, model.L)) <= MATCH)) throw Object.assign(new Error(`"${name}" is not at a corner of this layout`), { code: 400 });
      list.push({ pos: Math.round(pos * 10000) / 10000, name });
    }
  }
  db.setCornerNames(key.track, key.layout, list);
  cache = new Map();
  for (const fn of changeFns) { try { fn(key); } catch { /* a listener */ } }
  return view(model);
}

/** Forget what was read (tests, a restore). */
export const reset = () => { cache = new Map(); };
