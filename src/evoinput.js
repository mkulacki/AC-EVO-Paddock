// AC EVO's keyboard bindings: read them, find keys nothing uses, and add bindings for the tablet dash's buttons
// (src/dash.js), so the driver does not have to bind each one in the game's Controls screen.
//
// Files (all protobuf, read with src/pb.js; worked out 2026-12-09 on the user's own files, game 0.x):
//   Saved Games\ACE\input_keyboard.keyboardinputconfiguration   the keyboard bindings the game uses
//     1: packed varints     the modifier keys (VK 16, 17, 18)
//     2: repeated binding   {1: action key, 2: VK code, 3: packed varints = modifier VKs held with it}
//        action key         {1: action id, 2: 1 on bindings made in the game's Controls screen, 3: slot (1, 2 for the
//                            two directions of an _X_2 action), 4: context (-1 = everywhere, 200 = menus), 5: action id}
//     3: (empty)
//   content.kspkg system\input_action_sorting.table               action ids and names (InputAction_Car_Pit_Limiter_Toggle)
//   content.kspkg uiresources\localization\en.loc                 the Controls screen's labels: binding-pit-limiter-toggle=…
//     an _X_2 action's slots: binding-<name>1 = Decrease (brake bias: Rear), binding-<name>2 = Increase (Front)
//
// Rules: a binding is never removed. A tablet button's action whose key also does another action moves to a free key
// of its own (one press, one thing); the other action keeps the key. Nothing else changes. The file is only written
// while AC EVO is closed (the game keeps its own copy in memory and writes it back), after a copy into
// data\evo-input-backups, and is read back to check every other binding is unchanged. A new binding copies what the
// game itself writes for one made in its Controls screen: field 2 = 1, context -1.
import fs from 'node:fs';
import path from 'node:path';
import { fields, sub, one, all, str } from './pb.js';
import { writeFileAtomic } from './jsonfile.js';
import { specOf } from './keys.js';

export const KEYBOARD_FILE = 'input_keyboard.keyboardinputconfiguration';
const BACKUPS = 'evo-input-backups';
const KEEP_BACKUPS = 10;

// ---------------------------------------------------------------- protobuf writing (only what a binding needs)
function varint(n) {
  let v = BigInt.asUintN(64, BigInt(n)); // -1 -> 0xffff_ffff_ffff_ffff (10 bytes), as the game writes it
  const out = [];
  do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b); } while (v);
  return out;
}
const lenField = (f, bytes) => [(f << 3) | 2, ...varint(bytes.length), ...bytes];
const intField = (f, n) => [(f << 3), ...varint(n)];
/** The bytes of one top-level binding entry (field 2), as the game writes one made in its Controls screen. */
export function encodeBinding({ id, slot = 0, vk, mods = [] }) {
  const key = [...intField(1, id), ...intField(2, 1), ...(slot ? intField(3, slot) : []), ...intField(4, -1), ...intField(5, id)];
  const body = [...lenField(1, key), ...intField(2, vk), ...(mods.length ? lenField(3, mods.flatMap((m) => varint(m))) : [])];
  return Buffer.from(lenField(2, body));
}

function packed(b, it) {
  const out = []; let p = it.s;
  while (p < it.e) { let v = 0, s = 0, x; do { x = b[p++]; v += (x & 0x7f) * 2 ** s; s += 7; } while (x & 0x80); out.push(v); }
  return out;
}
const signed = (v) => (v == null ? null : v >= 2 ** 63 ? -1 : v); // a 10-byte -1 reads as ~1.8e19

/** The bindings in a keyboard file. -> {bindings: [{id, slot, ui, ctx, vk, mods, at, actionAt}], insertAt} ; throws when not recognised. */
export function parseKeyboard(buf) {
  const top = fields(buf);
  if (!top.length || top.some((x) => ![1, 2, 3].includes(x.f) || x.wt !== 2)) throw new Error('AC EVO\'s keyboard file is not in the format Curb & Apex knows (a game update?)');
  const bindings = [];
  let insertAt = null;
  for (const x of top) {
    if (x.f !== 2) continue;
    const e = sub(buf, x), k = one(e, 1);
    if (!k || k.wt !== 2) throw new Error('A keyboard binding without an action (format not recognised)');
    const a = sub(buf, k), m = one(e, 3);
    bindings.push({ id: one(a, 1)?.v ?? 0, slot: one(a, 3)?.v ?? 0, ui: one(a, 2)?.v ?? 0, ctx: signed(one(a, 4)?.v ?? 0), vk: one(e, 2)?.v ?? 0, mods: m && m.wt === 2 ? packed(buf, m) : [],
      at: [x.s, x.e], actionAt: [k.s, k.e] }); // byte ranges in buf: the entry's payload, its action key
    insertAt = x.e;
  }
  if (insertAt == null) insertAt = (top.find((x) => x.f === 1)?.e) ?? 0;
  return { bindings, insertAt };
}

// ---------------------------------------------------------------- the game's actions and their labels
const kebab = (base) => base.split('_').map((p) => p.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])(?=[A-Z])/g, '$1-').toLowerCase()).join('-');
const baseOf = (name) => name.replace(/^InputAction_/, '').replace(/^(Car|UI|Camera|Game)_/, '').replace(/_X_\d+$/, '');
const human = (base) => base.split('_').map((p) => p.replace(/([a-z0-9])([A-Z])/g, '$1 $2')).join(' ');

// which actions a button can press, and how (hold = down while the finger is on the button)
const OFFER = [
  [/^InputAction_Car_(Pit_Limiter|Ignition|Starter|Horn|Handbrake|Paddle_Gear|DRS|Ers_Overtake|Ers_Heat)/, 'Car'],
  [/^InputAction_Car_(TractionControl|ABS|ESC|Engine_Map|Brake_Bias|Ebb|Diff|Turbo|Ers_|PerformanceMode|FFB).*Cycle|^InputAction_Car_FFB_Gain/, 'Electronics'],
  [/^InputAction_Car_(Front|Rear)_(Bump|Rebound)_Damper_Cycle/, 'Electronics'],
  [/^InputAction_Car_(Light|Flashing|Rain_Lights|Direction|Warning|Retractable|Wipers).*/, 'Lights and wipers'],
  [/^InputAction_Car_(Display|Mirrors_Cycle)|^InputAction_UI_(ToggleHud|Toggle_Virtual_Mirror|Cycle_Mfd|CycleNameplate)/, 'Displays'],
  [/^InputAction_Camera_(Look(Left|Right|Behind)|Drivable|Onboard$|Track|Helicopter|ResetView)|^InputAction_Game_Replay_Save/, 'Camera and replay'],
];
const NOT_OFFERED = /_Direct_X_|Steer|_Gas$|_Brake$|_Clutch$|Shifter|Optional_Animation|Mirrors_(Pitch|Yaw|Fov)/;
const HOLD = /_(Starter|Horn|Handbrake|Flashing_Lights|Ers_Overtake)$|_Look(Left|Right|Behind)$/;

/** Labels from en.loc: Map('binding-pit-limiter-toggle' -> 'Pit Limiter Toggle'). */
export function parseLabels(text) {
  const out = new Map();
  for (const line of String(text).split(/\r?\n/)) { const m = /^(binding-[a-z0-9-]+)=(.*)$/.exec(line); if (m) out.set(m[1], m[2].trim()); }
  return out;
}
/** Action ids and names from input_action_sorting.table: Map(id -> name). */
export function parseActionTable(buf) {
  const out = new Map();
  const walk = (s, e, depth) => {
    let fs_; try { fs_ = fields(buf, s, e); } catch { return; }
    for (const x of fs_) {
      if (x.wt !== 2) continue;
      if (x.f === 26) {
        try { const inner = fields(buf, x.s, x.e), n = one(inner, 2); if (n && n.wt === 2) out.set(one(inner, 1)?.v ?? 0, str(buf, n)); } catch { /* not an action */ }
      } else if (depth < 6) walk(x.s, x.e, depth + 1);
    }
  };
  walk(0, buf.length, 0);
  return out;
}

/** The actions a button can press, one per direction: [{key: '140:2', id, slot, name, label, group, mode}]. */
export function offeredActions(names, labels) {
  const out = [];
  for (const [id, name] of [...names].sort((a, b) => a[0] - b[0])) {
    if (!name.startsWith('InputAction_') || NOT_OFFERED.test(name)) continue;
    const group = OFFER.find(([re]) => re.test(name))?.[1];
    if (!group) continue;
    const base = baseOf(name), k = kebab(base), n = Number(/_X_(\d+)$/.exec(name)?.[1] ?? 0);
    const mode = HOLD.test(name) ? 'hold' : 'tap';
    if (n === 2) {
      for (const slot of [1, 2]) {
        const label = labels.get(`binding-${k}${slot}`) ?? `${labels.get(`binding-${k}`) ?? human(base)} ${slot === 1 ? '−' : '+'}`;
        out.push({ key: `${id}:${slot}`, id, slot, name, label, group, mode });
      }
    } else if (n === 0) out.push({ key: `${id}:0`, id, slot: 0, name, label: labels.get(`binding-${k}`) ?? human(base), group, mode });
  }
  return out;
}

// ---------------------------------------------------------------- free keys
// Keys Curb & Apex gives to a button, in this order: F13–F24 first (no physical key has them, so nothing else uses them),
// then function keys and letters no binding uses. Never the numpad: with Num Lock off its keys turn into Home, End,
// PgUp…, which drivers often have bound. Never Esc, Enter, Space, Tab or the arrows (menus use them).
const POOL = [...Array.from({ length: 12 }, (_, i) => 0x7c + i), ...Array.from({ length: 12 }, (_, i) => 0x70 + i),
  ...'JKLUIOBNMYHGTVCXZQ'.split('').map((c) => c.charCodeAt(0))];
export const PADDOCK_KEYS = [0x77]; // F8: the in-game Curb & Apex HUD cycles its reference with it

/** The first key from the pool no binding uses, with or without modifiers; null when none is left. */
export function freeKey(bindings, taken = []) {
  const used = new Set([...bindings.map((b) => b.vk), ...PADDOCK_KEYS, ...taken]);
  return POOL.find((vk) => !used.has(vk)) ?? null;
}

const MENUS = 200; // a binding in this context acts only in the menus, so it never clashes with one used while driving
/** The other bindings on b's key (same modifiers) that act at the same time as b. */
export function sharing(bindings, b) {
  const mods = b.mods.join();
  return bindings.filter((x) => x !== b && x.vk === b.vk && x.mods.join() === mods && !(x.id === b.id && x.slot === b.slot) && x.ctx !== MENUS && b.ctx !== MENUS);
}

// ---------------------------------------------------------------- the module
/**
 * aceDir: AC EVO's user folder; archive(): the game's content.kspkg (src/trackdata.js archive) or null;
 * dataDir: Curb & Apex's data folder (backups); isRunning(): AC EVO is running (cached, cheap: the page's status);
 * isRunningNow(): a fresh answer (before writing the file)
 */
export function createEvoInput({ aceDir, archive, dataDir, isRunning, isRunningNow = isRunning, log = console.log }) {
  const file = path.join(aceDir, KEYBOARD_FILE);
  let catalogue = null, cache = null;

  function actions() {
    if (catalogue) return catalogue;
    const a = archive();
    if (!a) return { list: [], error: 'AC EVO\'s game files were not found (set the game folder in Settings)' };
    const table = a.read('system\\input_action_sorting.table'), loc = a.read('uiresources\\localization\\en.loc');
    if (!table) return { list: [], error: 'The game\'s list of controls was not found (a game update?)' };
    const names = parseActionTable(table);
    catalogue = { list: offeredActions(names, parseLabels(loc ? loc.toString('utf8') : '')), names };
    return catalogue;
  }

  /** The driver's keyboard bindings now (read again when the file changed). */
  function bindings() {
    let st;
    try { st = fs.statSync(file); } catch { cache = null; return { exists: false, bindings: [] }; }
    if (cache && cache.mtimeMs === st.mtimeMs && cache.size === st.size) return cache.value;
    const buf = fs.readFileSync(file);
    let value;
    try { value = { exists: true, ...parseKeyboard(buf) }; } catch (e) { value = { exists: true, bindings: [], error: e.message }; }
    cache = { mtimeMs: st.mtimeMs, size: st.size, value };
    return value;
  }

  /** The keyboard key the game has for an action key ('140:2'), or null. */
  function keyFor(actionKey) {
    const [id, slot] = String(actionKey).split(':').map(Number);
    const b = bindings().bindings.find((x) => x.id === id && x.slot === slot);
    return b ? { vk: b.vk, mods: b.mods, spec: specOf(b.vk, b.mods) } : null;
  }

  /** What the Curb & Apex page shows: the actions with the key each has (or null), and whether bindings can be written. */
  function status() {
    const c = actions(), b = bindings();
    const running = isRunning();
    return {
      file, exists: b.exists, error: c.error || b.error || null, gameRunning: running,
      canWrite: b.exists && !b.error && !running,
      actions: c.list.map((a) => ({ ...a, keyNow: keyFor(a.key)?.spec ?? null })),
    };
  }

  /** What bind() has to do for these action keys: [{key, a}] for each that has no key or one that also does another action. */
  function plan(parsed, actionKeys) {
    const list = actions().list, out = [];
    for (const key of [...new Set(actionKeys)]) {
      const a = list.find((x) => x.key === key);
      if (!a) continue;
      const have = parsed.bindings.find((x) => x.id === a.id && x.slot === a.slot);
      if (!have || sharing(parsed.bindings, have).length) out.push({ key, a });
    }
    return out;
  }

  /** Whether bind(actionKeys) has anything to do (cheap: the file is read again only when it changed). */
  function needsBind(actionKeys) {
    const b = bindings();
    return !!(b.exists && !b.error && plan(b, actionKeys).length);
  }

  /**
   * Gives every action key in the list a key of its own, written into the game's file: a free one when it has none, or
   * when its key also does another action (that action keeps the key).
   * -> {added: [{key, label, spec}], moved: [{key, label, from, spec}], backup}; throws (code 409) while the game runs.
   */
  function bind(actionKeys) {
    if (isRunningNow()) throw Object.assign(new Error('Close AC EVO first: the game writes its controls back when it closes, so a change made now would be lost.'), { code: 409 });
    let buf;
    try { buf = fs.readFileSync(file); } catch { throw Object.assign(new Error('AC EVO has not saved a keyboard file yet. Start the game once, open Controls, then try again.'), { code: 409 }); }
    const parsed = parseKeyboard(buf);
    const added = [], moved = [], taken = [], entries = [], swap = new Map(); // binding index -> its new VK
    // one at a time against the bindings as they become: once one of two clashing buttons has moved, the other is alone
    const now = parsed.bindings.map((b) => ({ ...b }));
    for (const { key, a } of plan(parsed, actionKeys)) {
      const i = now.findIndex((x) => x.id === a.id && x.slot === a.slot);
      if (i >= 0 && !sharing(now, now[i]).length) continue;
      const vk = freeKey(parsed.bindings, taken);
      if (vk == null) throw Object.assign(new Error('No free key left to give this button.'), { code: 409 });
      taken.push(vk);
      if (i < 0) { entries.push(encodeBinding({ id: a.id, slot: a.slot, vk })); added.push({ key, label: a.label, spec: specOf(vk) }); continue; }
      moved.push({ key, label: a.label, from: specOf(now[i].vk, now[i].mods), spec: specOf(vk) });
      Object.assign(now[i], { vk, mods: [] });
      swap.set(i, vk);
    }
    if (!entries.length && !swap.size) return { added, moved, backup: null };
    // a moved binding keeps its action key bytes (context and all) and gets the new VK, without modifiers
    const parts = [];
    let p = 0;
    for (const [i, vk] of [...swap].sort((x, y) => x[0] - y[0])) {
      const { at, actionAt } = parsed.bindings[i];
      parts.push(buf.subarray(p, at[0] - varint(at[1] - at[0]).length - 1)); // up to the entry's tag (1 byte) and length
      parts.push(Buffer.from(lenField(2, [...lenField(1, [...buf.subarray(actionAt[0], actionAt[1])]), ...intField(2, vk)])));
      p = at[1];
    }
    const next = Buffer.concat([...parts, buf.subarray(p, parsed.insertAt), ...entries, buf.subarray(parsed.insertAt)]);
    // read back before writing: every other binding unchanged, the moved ones on their new key, the new ones there
    const check = parseKeyboard(next);
    const same = (x, y) => x.id === y.id && x.slot === y.slot && x.vk === y.vk && x.ctx === y.ctx && x.ui === y.ui && x.mods.join() === y.mods.join();
    if (!now.every((b, i) => same(b, check.bindings[i])) || check.bindings.length !== parsed.bindings.length + entries.length) {
      throw new Error('The new keyboard file did not read back as expected; nothing was changed.');
    }
    const dir = path.join(dataDir, BACKUPS);
    fs.mkdirSync(dir, { recursive: true });
    const backup = path.join(dir, `${KEYBOARD_FILE}.${new Date().toISOString().replace(/[:.]/g, '-')}`);
    fs.writeFileSync(backup, buf);
    for (const old of fs.readdirSync(dir).filter((n) => n.startsWith(KEYBOARD_FILE)).sort().slice(0, -KEEP_BACKUPS)) fs.rmSync(path.join(dir, old), { force: true });
    writeFileAtomic(file, next);
    cache = null;
    log(`[evoinput] ${[...added.map((x) => `bound ${x.label} = ${x.spec}`), ...moved.map((x) => `moved ${x.label} ${x.from} -> ${x.spec}`)].join(', ')} (backup: ${path.basename(backup)})`);
    return { added, moved, backup: path.basename(backup) };
  }

  return { actions: () => actions().list, bindings, keyFor, status, bind, needsBind, file };
}
