// In-game tests (#/tests): the driver's own record of which Paddock features work in AC EVO, checked by hand on the
// Tests page. The list of tests lives in the page (public/tests.js); this keeps only the answers, in
// data\ingame-tests.json: {results: {<test id>: {state, note, game, paddock, hud, at}}}. Each answer remembers the game,
// Paddock and HUD version it was given on, so the page can ask for a check again after an update. Nothing is sent
// anywhere. A backup part (src/backup.js).
import path from 'node:path';
import * as db from './db.js';
import { loadJson, writeJsonAtomic } from './jsonfile.js';

export const FILE = path.join(db.DATA_DIR, 'ingame-tests.json');
export const STATES = ['works', 'broken', 'skipped'];
export const MAX_NOTE = 500;
const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const err = (msg, code = 400) => Object.assign(new Error(msg), { code });

let data = null, canSave = true;
function load() {
  if (data) return data;
  const r = loadJson(FILE, { results: {} });
  canSave = r.canSave;
  const results = r.value.results && typeof r.value.results === 'object' && !Array.isArray(r.value.results) ? r.value.results : {};
  const drive = r.value.drive && typeof r.value.drive === 'object' && !Array.isArray(r.value.drive) ? r.value.drive : null;
  data = { results: Object.fromEntries(Object.entries(results).filter(([id, x]) => ID.test(id) && x && STATES.includes(x.state))), drive };
  return data;
}
const ver = (v) => (typeof v === 'string' && v ? v.slice(0, 64) : null);

/** -> {results} (a copy) */
export function view() {
  return { results: structuredClone(load().results) };
}

/**
 * Records an answer. state: 'works' | 'broken' | 'skipped', or null to forget it. note: optional text.
 * ctx: {game, paddock, hud} versions now (any may be null).
 */
export function set(id, state, note = '', ctx = {}) {
  if (typeof id !== 'string' || !ID.test(id)) throw err('Unknown test');
  if (state !== null && !STATES.includes(state)) throw err('state must be works, broken, skipped or null');
  if (note != null && typeof note !== 'string') throw err('note must be text');
  const d = load();
  if (!canSave) throw err('ingame-tests.json could not be read, so it is not saved over. Close what holds it and restart Paddock.', 503);
  if (state === null) delete d.results[id];
  else d.results[id] = { state, note: (note || '').trim().slice(0, MAX_NOTE), game: ver(ctx.game), paddock: ver(ctx.paddock), hud: ver(ctx.hud), at: Date.now() };
  writeJsonAtomic(FILE, d);
  return view();
}

/**
 * Paddock checked a test by itself and it works (src/server.js autoTests): recorded as 'works' with by: 'paddock'.
 * An answer given on this game version is kept. One from another game version is renewed, unless it is the
 * driver's "does not work" (that stays until the driver changes it). -> true when written.
 */
export function autoSet(id, note, ctx = {}) {
  if (typeof id !== 'string' || !ID.test(id)) throw err('Unknown test');
  const d = load();
  if (!canSave || !ver(ctx.game)) return false; // tied to a game version, like the driver's answers
  const old = d.results[id];
  if (old && (!old.game || old.game === ver(ctx.game))) return false;
  if (old && old.by !== 'paddock' && old.state === 'broken') return false;
  d.results[id] = { state: 'works', by: 'paddock', note: String(note || '').trim().slice(0, MAX_NOTE), game: ver(ctx.game), paddock: ver(ctx.paddock), hud: ver(ctx.hud), at: Date.now() };
  writeJsonAtomic(FILE, d);
  return true;
}

/** Changes only the note of an answer (it keeps its state, versions and time). */
export function setNote(id, note) {
  if (typeof id !== 'string' || !ID.test(id)) throw err('Unknown test');
  if (typeof note !== 'string') throw err('note must be text');
  const d = load();
  if (!d.results[id]) throw err('Answer the test first', 404);
  if (!canSave) throw err('ingame-tests.json could not be read, so it is not saved over.', 503);
  d.results[id].note = note.trim().slice(0, MAX_NOTE);
  writeJsonAtomic(FILE, d);
  return view();
}

/** The test drive's prepared car and track (Tests → Test drive, src/testdrive.js), or null. */
export const getDrive = () => structuredClone(load().drive ?? null);
export function setDrive(drive) {
  const d = load();
  if (!canSave) throw err('ingame-tests.json could not be read, so it is not saved over.', 503);
  d.drive = drive && typeof drive === 'object' ? drive : null;
  writeJsonAtomic(FILE, d);
  return getDrive();
}

/** Forgets every answer. */
export function clear() {
  const d = load();
  if (!canSave) throw err('ingame-tests.json could not be read, so it is not saved over.', 503);
  d.results = {};
  writeJsonAtomic(FILE, d);
  return view();
}
