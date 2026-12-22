// Key presses for the game, from the tablet dash's buttons (src/dash.js): Windows SendInput with hardware scan codes,
// so games that read the keyboard directly (DirectInput / raw input) see them like a real key, not just a typed letter.
//
// Keys are Windows virtual-key codes (VK), the same numbers AC EVO stores its keyboard bindings with
// (src/evoinput.js). The scan code to send for a VK comes from Windows (MapVirtualKey, so the keyboard layout is
// respected: VK 'A' is a different physical key on AZERTY), with a table for US keyboards as the fallback.
//
// Safety:
//   - by default a key is only sent while AC EVO is the window in front (a tap meant for the game must never type into
//     a chat window or the desktop); the tablet is told why when it is refused
//   - every key held down is released when its device goes away (tablet closed, Wi-Fi lost), when Curb & Apex quits, and
//     after HOLD_MAX_MS at the latest, so a key can never stay stuck down
//   - only keys from the table below; a spec is parsed and checked before anything is sent
// A game running as administrator does not accept input from a program that is not (Windows UIPI): SendInput then
// reports 0 keys sent, which is passed on as an error.
import koffi from 'koffi';

export const GAME_EXE = 'AssettoCorsaEVO.exe';
export const TAP_MS = 60; // a tap is held this long: games read the keyboard once per frame, a 0 ms tap can fall between two
export const HOLD_MAX_MS = 20000;

// name -> [vk, US scan code, extended]
const KEYS = {};
const add = (name, vk, sc, ext = false) => { KEYS[name] = [vk, sc, ext]; };
'QWERTYUIOP'.split('').forEach((c, i) => add(c, c.charCodeAt(0), 0x10 + i));
'ASDFGHJKL'.split('').forEach((c, i) => add(c, c.charCodeAt(0), 0x1e + i));
'ZXCVBNM'.split('').forEach((c, i) => add(c, c.charCodeAt(0), 0x2c + i));
'1234567890'.split('').forEach((c, i) => add(c, c.charCodeAt(0), 0x02 + i));
for (let i = 1; i <= 10; i++) add(`F${i}`, 0x6f + i, 0x3a + i);
add('F11', 0x7a, 0x57); add('F12', 0x7b, 0x58);
[0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x6b, 0x6c, 0x6d, 0x6e, 0x76].forEach((sc, i) => add(`F${13 + i}`, 0x7c + i, sc));
[[7, 0x47], [8, 0x48], [9, 0x49], [4, 0x4b], [5, 0x4c], [6, 0x4d], [1, 0x4f], [2, 0x50], [3, 0x51], [0, 0x52]].forEach(([n, sc]) => add(`Numpad${n}`, 0x60 + n, sc));
add('NumpadMultiply', 0x6a, 0x37); add('NumpadAdd', 0x6b, 0x4e); add('NumpadSubtract', 0x6d, 0x4a); add('NumpadDecimal', 0x6e, 0x53);
add('NumpadDivide', 0x6f, 0x35, true); add('Clear', 0x0c, 0x4c);
add('Esc', 0x1b, 0x01); add('Tab', 0x09, 0x0f); add('Backspace', 0x08, 0x0e); add('Enter', 0x0d, 0x1c); add('Space', 0x20, 0x39);
add('CapsLock', 0x14, 0x3a); add('NumLock', 0x90, 0x45, true); add('ScrollLock', 0x91, 0x46); add('Pause', 0x13, 0x45);
add('PageUp', 0x21, 0x49, true); add('PageDown', 0x22, 0x51, true); add('End', 0x23, 0x4f, true); add('Home', 0x24, 0x47, true);
add('Left', 0x25, 0x4b, true); add('Up', 0x26, 0x48, true); add('Right', 0x27, 0x4d, true); add('Down', 0x28, 0x50, true);
add('Insert', 0x2d, 0x52, true); add('Delete', 0x2e, 0x53, true);
add('Semicolon', 0xba, 0x27); add('Equal', 0xbb, 0x0d); add('Comma', 0xbc, 0x33); add('Minus', 0xbd, 0x0c); add('Period', 0xbe, 0x34);
add('Slash', 0xbf, 0x35); add('Backquote', 0xc0, 0x29); add('BracketLeft', 0xdb, 0x1a); add('Backslash', 0xdc, 0x2b); add('BracketRight', 0xdd, 0x1b);
add('Quote', 0xde, 0x28);
export const MODIFIERS = { Ctrl: [0x11, 0x1d], Shift: [0x10, 0x2a], Alt: [0x12, 0x38] };
const MOD_ORDER = ['Ctrl', 'Shift', 'Alt'];
const BY_VK = new Map();
for (const [n, [vk]] of Object.entries(KEYS)) if (!BY_VK.has(vk)) BY_VK.set(vk, n);
for (const [n, [vk]] of Object.entries(MODIFIERS)) BY_VK.set(vk, n);

// other spellings people type (and Electron accelerator names, as the brake-mark shortcut uses)
const ALIAS = { control: 'Ctrl', escape: 'Esc', return: 'Enter', spacebar: 'Space', arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left',
  arrowright: 'Right', pgup: 'PageUp', pgdn: 'PageDown', del: 'Delete', ins: 'Insert', '-': 'Minus', '=': 'Equal', '[': 'BracketLeft',
  ']': 'BracketRight', ';': 'Semicolon', "'": 'Quote', '`': 'Backquote', '\\': 'Backslash', ',': 'Comma', '.': 'Period', '/': 'Slash',
  plus: 'NumpadAdd', 'num-': 'NumpadSubtract', 'num*': 'NumpadMultiply', 'num/': 'NumpadDivide' };
const lower = new Map([...Object.keys(KEYS), ...Object.keys(MODIFIERS)].map((k) => [k.toLowerCase(), k]));
const canon = (t) => { const l = t.toLowerCase(); return ALIAS[l] ?? lower.get(l) ?? (/^num\d$/i.test(t) ? `Numpad${t.slice(3)}` : null); };

/** Every key name a button may use (for the page's list). */
export const KEY_NAMES = Object.keys(KEYS);
/** The name of a VK ('PageUp'), or null when Curb & Apex has no name for it. */
export const vkName = (vk) => BY_VK.get(vk) ?? null;
/** 'Ctrl+PageUp' for {vk, mods: [vk...]}; null when a key has no name. */
export function specOf(vk, mods = []) {
  const k = vkName(vk);
  if (!k) return null;
  const ms = [...new Set(mods.map((m) => vkName(m)))].filter((m) => MODIFIERS[m]).sort((a, b) => MOD_ORDER.indexOf(a) - MOD_ORDER.indexOf(b));
  return [...ms, k].join('+');
}

/**
 * 'Ctrl+Shift+P' -> {spec: 'Ctrl+Shift+P', vk, mods: [vk...]}; throws on anything unknown.
 * Modifiers first, one main key, case-insensitive; the returned spec is the tidy spelling.
 */
export function parse(spec) {
  const s = String(spec ?? '');
  const parts = s.split('+').map((x) => x.trim()).filter(Boolean);
  if (/\+\s*\+$/.test(s)) parts.push('plus'); // "Ctrl++": the numpad plus
  if (!parts.length) throw new Error('No key given');
  if (parts.length > 4) throw new Error('Too many keys at once (a combination is up to three modifiers and one key)');
  const names = parts.map((p) => { const c = canon(p); if (!c) throw new Error(`Unknown key "${p}"`); return c; });
  const main = names.pop();
  if (MODIFIERS[main]) throw new Error('A combination needs a key besides Ctrl, Shift and Alt');
  for (const n of names) if (!MODIFIERS[n]) throw new Error(`"${n}" can only be the last key of a combination`);
  const mods = [...new Set(names)].sort((a, b) => MOD_ORDER.indexOf(a) - MOD_ORDER.indexOf(b));
  return { spec: [...mods, main].join('+'), vk: KEYS[main][0], mods: mods.map((m) => MODIFIERS[m][0]) };
}

// ---------------------------------------------------------------- Windows
const INPUT_SIZE = 40; // sizeof(INPUT) on x64: type (4) + padding (4) + the union (32, MOUSEINPUT being the largest)
const KEYEVENTF_EXTENDEDKEY = 0x1, KEYEVENTF_KEYUP = 0x2, KEYEVENTF_SCANCODE = 0x8;
/** The INPUT records for these scan codes ({sc, ext}) going down or up (INPUT_SIZE bytes each). Exported for the tests. */
export function inputs(list, up) {
  const buf = Buffer.alloc(INPUT_SIZE * list.length);
  list.forEach((k, i) => {
    const o = i * INPUT_SIZE;
    buf.writeUInt32LE(1, o); // INPUT_KEYBOARD
    buf.writeUInt16LE(0, o + 8); // wVk: 0, the scan code says it
    buf.writeUInt16LE(k.sc, o + 10);
    buf.writeUInt32LE(KEYEVENTF_SCANCODE | (k.ext ? KEYEVENTF_EXTENDEDKEY : 0) | (up ? KEYEVENTF_KEYUP : 0), o + 12);
  });
  return buf;
}

let win = null;
function api() {
  if (win) return win;
  const u = koffi.load('user32.dll'), k = koffi.load('kernel32.dll');
  win = {
    send: u.func('uint32_t __stdcall SendInput(uint32_t n, uint8_t *inputs, int size)'),
    map: u.func('uint32_t __stdcall MapVirtualKeyW(uint32_t code, uint32_t type)'),
    fg: u.func('void* __stdcall GetForegroundWindow()'),
    pid: u.func('uint32_t __stdcall GetWindowThreadProcessId(void *hwnd, _Out_ uint32_t *pid)'),
    open: k.func('void* __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)'),
    image: k.func('int __stdcall QueryFullProcessImageNameW(void *h, uint32_t flags, _Out_ char16_t *name, _Inout_ uint32_t *size)'),
    close: k.func('int __stdcall CloseHandle(void *h)'),
  };
  return win;
}

const EXT_VK = new Set([0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2d, 0x2e, 0x6f, 0x90]);
/** The scan code for a VK: Windows' own mapping (keyboard layout) on Windows, else the US table. -> {sc, ext} */
export function scanOf(vk, { useWindows = process.platform === 'win32' } = {}) {
  if (useWindows) {
    try {
      const r = api().map(vk, 4); // MAPVK_VK_TO_VSC_EX: 0xE0xx for extended keys
      if (r) return { sc: r & 0xff, ext: (r & 0xff00) === 0xe000 || EXT_VK.has(vk) };
    } catch { /* table below */ }
  }
  const name = vkName(vk);
  const row = name && (KEYS[name] ?? MODIFIERS[name]);
  if (!row) throw new Error(`No scan code for key ${vk}`);
  return { sc: row[1], ext: !!row[2] };
}

/** The program whose window is in front ('AssettoCorsaEVO.exe'), or null when it cannot be told. */
export function foregroundExe() {
  if (process.platform !== 'win32') return null;
  try {
    const w = api(), h = w.fg();
    if (!h) return null;
    const pid = [0];
    w.pid(h, pid);
    if (!pid[0]) return null;
    const ph = w.open(0x1000, 0, pid[0]); // PROCESS_QUERY_LIMITED_INFORMATION
    if (!ph) return null;
    try {
      const buf = Buffer.alloc(1040), size = [520];
      if (!w.image(ph, 0, buf, size)) return null;
      return buf.toString('utf16le', 0, size[0] * 2).split('\\').pop();
    } finally { w.close(ph); }
  } catch { return null; }
}

function sendInputs(list, up) {
  if (process.platform !== 'win32') throw new Error('Key presses work on Windows only');
  const n = api().send(list.length, inputs(list, up), INPUT_SIZE);
  if (n !== list.length) throw new Error('Windows did not accept the key press. If AC EVO runs as administrator, run Curb & Apex as administrator too.');
}

/**
 * The key sender. send(list, up) and foreground() can be replaced (tests); onlyGame() says whether keys go to AC EVO
 * only. A key is {vk, mods: [vk...]} or a spec string ('Ctrl+F5'). Keys held are counted per owner (a device id), so a
 * device going away releases only its own.
 */
export function createKeys({ send = sendInputs, foreground = foregroundExe, onlyGame = () => true, scan = scanOf, log = console.log } = {}) {
  const held = new Map(); // `${owner}|${spec}` -> {k, timer}
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (key) => {
    if (typeof key === 'string') return parse(key);
    const spec = key && Number.isInteger(key.vk) ? specOf(key.vk, key.mods || []) : null;
    if (!spec) throw new Error('Unknown key');
    return parse(spec);
  };

  function gate() {
    if (!onlyGame()) return;
    const fg = foreground();
    if (!fg || fg.toLowerCase() !== GAME_EXE.toLowerCase()) {
      throw Object.assign(new Error(fg ? `AC EVO is not the window in front (${fg} is), so the key was not sent` : 'AC EVO is not the window in front, so the key was not sent'), { code: 409 });
    }
  }
  const downList = (k) => [...k.mods, k.vk].map((vk) => scan(vk));
  const upList = (k) => [k.vk, ...[...k.mods].reverse()].map((vk) => scan(vk));

  /** A short press: down, TAP_MS, up. */
  async function tap(key) {
    const k = norm(key);
    gate();
    const dn = downList(k), upl = upList(k);
    send(dn, false);
    try { await sleep(TAP_MS); } finally { send(upl, true); }
    return k.spec;
  }
  /** Down until up(owner, key), releaseAll(owner) or HOLD_MAX_MS. A second down of the same key is ignored. */
  function down(owner, key) {
    const k = norm(key), id = `${owner}|${k.spec}`;
    if (held.has(id)) return k.spec;
    gate();
    send(downList(k), false);
    held.set(id, { k, timer: setTimeout(() => { log(`[keys] ${k.spec} held longer than ${HOLD_MAX_MS / 1000} s: released`); up(owner, k.spec); }, HOLD_MAX_MS) });
    return k.spec;
  }
  function up(owner, key) {
    const k = norm(key), id = `${owner}|${k.spec}`;
    const h = held.get(id);
    if (!h) return false;
    held.delete(id);
    clearTimeout(h.timer);
    try { send(upList(h.k), true); } catch (e) { log(`[keys] ${k.spec} not released: ${e.message}`); }
    return true;
  }
  function releaseAll(owner = null) {
    let n = 0;
    for (const id of [...held.keys()]) {
      const i = id.indexOf('|');
      if (owner == null || id.slice(0, i) === String(owner)) { up(id.slice(0, i), id.slice(i + 1)); n++; }
    }
    return n;
  }
  return { tap, down, up, releaseAll, heldCount: () => held.size };
}
