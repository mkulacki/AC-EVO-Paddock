// Tablet dash: key presses (src/keys.js), AC EVO's keyboard bindings (src/evoinput.js) and the dash server with PIN
// pairing (src/dash.js). No real key is ever sent and no real game file is touched: the sender and the game files are fakes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { isolate, ROOT } from './helpers.js';

const env = isolate('tabletdash');
const keysMod = await import('../src/keys.js');
const evoMod = await import('../src/evoinput.js');
const dashMod = await import('../src/dash.js');
const quiet = () => {};

// ---------------------------------------------------------------- keys
test('key specs parse to VK codes, tidy and checked', () => {
  const k = keysMod.parse('shift+ctrl+p');
  assert.equal(k.spec, 'Ctrl+Shift+P');
  assert.equal(k.vk, 0x50);
  assert.deepEqual(k.mods, [0x11, 0x10]);
  assert.equal(keysMod.parse('F13').vk, 0x7c);
  assert.equal(keysMod.parse('pgup').spec, 'PageUp');
  assert.equal(keysMod.parse('Ctrl++').spec, 'Ctrl+NumpadAdd');
  assert.equal(keysMod.parse('num5').spec, 'Numpad5');
  assert.throws(() => keysMod.parse(''), /No key/);
  assert.throws(() => keysMod.parse('Ctrl'), /needs a key besides/);
  assert.throws(() => keysMod.parse('P+F5'), /last key/);
  assert.throws(() => keysMod.parse('Hyper+X'), /Unknown key/);
  assert.equal(keysMod.specOf(0x21), 'PageUp');
  assert.equal(keysMod.specOf(0x52, [0x10, 0x11]), 'Ctrl+Shift+R');
  assert.equal(keysMod.specOf(0xff), null);
});

test('INPUT records: keyboard type, scan code, flags at the x64 offsets', () => {
  const b = keysMod.inputs([{ sc: 0x48, ext: true }, { sc: 0x1e, ext: false }], true);
  assert.equal(b.length, 80);
  assert.equal(b.readUInt32LE(0), 1);
  assert.equal(b.readUInt16LE(10), 0x48);
  assert.equal(b.readUInt32LE(12), 0x8 | 0x1 | 0x2);
  assert.equal(b.readUInt16LE(50), 0x1e);
  assert.equal(b.readUInt32LE(52), 0x8 | 0x2);
  assert.deepEqual(keysMod.scanOf(0x26, { useWindows: false }), { sc: 0x48, ext: true });
  assert.deepEqual(keysMod.scanOf(0x7c, { useWindows: false }), { sc: 0x64, ext: false });
});

function fakeKeys(fg = 'AssettoCorsaEVO.exe') {
  const sent = [];
  const k = keysMod.createKeys({ send: (list, up) => sent.push({ up, sc: list.map((x) => x.sc) }), foreground: () => fg.value ?? fg, scan: (vk) => keysMod.scanOf(vk, { useWindows: false }), log: quiet });
  return { k, sent };
}

test('a tap goes down then up, modifiers first and last; refused when the game is not in front', async () => {
  const { k, sent } = fakeKeys();
  assert.equal(await k.tap('Ctrl+P'), 'Ctrl+P');
  assert.deepEqual(sent, [{ up: false, sc: [0x1d, 0x19] }, { up: true, sc: [0x19, 0x1d] }]);
  const other = fakeKeys('Discord.exe');
  await assert.rejects(other.k.tap('P'), /not the window in front \(Discord\.exe is\)/);
  assert.equal(other.sent.length, 0);
  const off = keysMod.createKeys({ send: () => {}, foreground: () => 'Discord.exe', onlyGame: () => false, scan: (vk) => keysMod.scanOf(vk, { useWindows: false }) });
  assert.equal(await off.tap('P'), 'P'); // the driver switched the check off
});

test('held keys go up on release, per device, and once only', () => {
  const { k, sent } = fakeKeys();
  k.down('tab1', 'F13'); k.down('tab1', 'F13'); k.down('tab2', { vk: 0x7d });
  assert.equal(k.heldCount(), 2);
  assert.equal(sent.length, 2); // the second down of the same key is ignored
  assert.equal(k.releaseAll('tab1'), 1);
  assert.equal(k.heldCount(), 1);
  assert.equal(k.up('tab1', 'F13'), false);
  assert.equal(k.releaseAll(), 1);
  assert.deepEqual(sent.filter((s) => s.up).map((s) => s.sc), [[0x64], [0x65]]);
});

// ---------------------------------------------------------------- AC EVO keyboard file
const v = (n) => { const out = []; let x = BigInt.asUintN(64, BigInt(n)); do { let b = Number(x & 0x7fn); x >>= 7n; if (x) b |= 0x80; out.push(b); } while (x); return out; };
const L = (f, bytes) => [...v((f << 3) | 2), ...v(bytes.length), ...bytes];
const I = (f, n) => [...v(f << 3), ...v(n)];
const S = (f, s) => L(f, [...Buffer.from(s)]);
// a keyboard file as the game writes it: modifiers, bindings (pit limiter on PgUp, TC − on End), an empty field 3
const kbFile = () => Buffer.from([...L(1, [16, 17, 18]),
  ...L(2, [...L(1, [...I(1, 138), ...I(2, 1), ...I(4, -1), ...I(5, 138)]), ...I(2, 0x21)]),
  ...L(2, [...L(1, [...I(1, 140), ...I(2, 1), ...I(3, 1), ...I(4, -1), ...I(5, 140)]), ...I(2, 0x23)]),
  ...L(2, [...L(1, [...I(1, 418), ...I(4, -1), ...I(5, 418)]), ...I(2, 0x20), ...L(3, [17])]),
  ...L(3, [])]);
const actionTable = Buffer.from(L(2, [...L(1, L(26, [])),
  ...[[138, 'InputAction_Car_Pit_Limiter_Toggle'], [140, 'InputAction_Car_TractionControl_Cycle_X_2'], [144, 'InputAction_Car_ABS_Cycle_X_2'],
    [427, 'InputAction_Camera_LookBehind'], [100, 'InputAction_Car_Steer_Left'], [141, 'InputAction_Car_TractionControl_Direct_X_15'], [418, 'InputAction_Camera_ResetView']]
    .flatMap(([id, n]) => L(3, L(26, [...I(1, id), ...S(2, n)])))]));
const loc = 'binding-pit-limiter-toggle=Pit Limiter Toggle\r\nbinding-traction-control-cycle1=Traction Control Setting Decrease\r\nbinding-traction-control-cycle2=Traction Control Setting Increase\r\nbinding-a-b-s-cycle=ABS Cycle\r\nbinding-look-behind=Look Behind\r\n';
const archive = () => ({ read: (p) => (p === 'system\\input_action_sorting.table' ? actionTable : p === 'uiresources\\localization\\en.loc' ? Buffer.from(loc) : null) });

test('the keyboard file reads: actions, slots, contexts, modifiers', () => {
  const { bindings } = evoMod.parseKeyboard(kbFile());
  assert.deepEqual(bindings.map((b) => [b.id, b.slot, b.ctx, b.vk, b.mods.join()]), [[138, 0, -1, 0x21, ''], [140, 1, -1, 0x23, ''], [418, 0, -1, 0x20, '17']]);
  assert.throws(() => evoMod.parseKeyboard(Buffer.from([0x08, 0x01])), /not in the format/);
  const enc = evoMod.encodeBinding({ id: 427, vk: 0x7c });
  assert.deepEqual(evoMod.parseKeyboard(enc).bindings[0], { id: 427, slot: 0, ui: 1, ctx: -1, vk: 0x7c, mods: [], at: [2, 25], actionAt: [4, 23] });
});

test('offered actions: the game\'s labels, one per direction, no axes or direct stages', () => {
  const list = evoMod.offeredActions(evoMod.parseActionTable(actionTable), evoMod.parseLabels(loc));
  const by = Object.fromEntries(list.map((a) => [a.key, a]));
  assert.equal(by['138:0'].label, 'Pit Limiter Toggle');
  assert.equal(by['140:1'].label, 'Traction Control Setting Decrease');
  assert.equal(by['144:2'].label, 'ABS Cycle +'); // no label for the slot: the action's own, with a direction
  assert.equal(by['427:0'].mode, 'hold');
  assert.ok(!by['100:0'] && !Object.keys(by).some((k) => k.startsWith('141:')));
});

test('binding: existing keys kept, missing ones get free keys, only while the game is closed, with a backup', () => {
  const ace = path.join(env.dir, 'ace-kb'); fs.mkdirSync(ace, { recursive: true });
  const file = path.join(ace, evoMod.KEYBOARD_FILE);
  fs.writeFileSync(file, kbFile());
  let running = true;
  const evo = evoMod.createEvoInput({ aceDir: ace, archive, dataDir: env.ACEVO_DATA, isRunning: () => running, log: quiet });
  assert.equal(evo.keyFor('138:0').spec, 'PageUp');
  assert.equal(evo.keyFor('140:2'), null);
  assert.equal(evo.status().canWrite, false);
  assert.throws(() => evo.bind(['140:2']), /Close AC EVO first/);
  running = false;
  const r = evo.bind(['138:0', '140:2', '427:0', 'nope']);
  assert.deepEqual(r.moved, []); // PgUp does only the pit limiter: kept
  assert.deepEqual(r.added.map((x) => [x.key, x.spec]), [['140:2', 'F13'], ['427:0', 'F14']]);
  const after = evoMod.parseKeyboard(fs.readFileSync(file)).bindings;
  assert.deepEqual(after.slice(0, 3), evoMod.parseKeyboard(kbFile()).bindings); // the driver's own, unchanged
  assert.equal(evo.keyFor('140:2').spec, 'F13');
  assert.equal(fs.readFileSync(file).subarray(-2).toString('hex'), '1a00'); // the trailing field stays last
  const backups = fs.readdirSync(path.join(env.ACEVO_DATA, 'evo-input-backups'));
  assert.equal(backups.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(env.ACEVO_DATA, 'evo-input-backups', backups[0])), kbFile());
  assert.equal(evo.bind(['140:2', '427:0']).added.length, 0); // nothing twice
});

test('binding: a button whose key also does another action moves to a free key; the other keeps it', () => {
  const ace = path.join(env.dir, 'ace-kb-clash'); fs.mkdirSync(ace, { recursive: true });
  const file = path.join(ace, evoMod.KEYBOARD_FILE);
  // PgUp: pit limiter and TC − (one press does both); Ctrl+Space on reset view, Space in the menus only on TC +
  const clash = Buffer.from([...L(1, [16, 17, 18]),
    ...L(2, [...L(1, [...I(1, 138), ...I(2, 1), ...I(4, -1), ...I(5, 138)]), ...I(2, 0x21)]),
    ...L(2, [...L(1, [...I(1, 140), ...I(2, 1), ...I(3, 1), ...I(4, -1), ...I(5, 140)]), ...I(2, 0x21)]),
    ...L(2, [...L(1, [...I(1, 418), ...I(4, -1), ...I(5, 418)]), ...I(2, 0x20), ...L(3, [17])]),
    ...L(2, [...L(1, [...I(1, 140), ...I(2, 1), ...I(3, 2), ...I(4, 200), ...I(5, 140)]), ...I(2, 0x20), ...L(3, [17])]),
    ...L(3, [])]);
  fs.writeFileSync(file, clash);
  const evo = evoMod.createEvoInput({ aceDir: ace, archive, dataDir: env.ACEVO_DATA, isRunning: () => false, log: quiet });
  assert.equal(evo.needsBind(['138:0', '140:2']), true);
  assert.equal(evo.needsBind(['140:2']), false); // its key is shared only with a menu-only binding
  const r = evo.bind(['138:0', '140:1', '140:2', '427:0']);
  assert.deepEqual(r.moved.map((x) => [x.key, x.from, x.spec]), [['138:0', 'PageUp', 'F13']]); // TC − is then alone on PgUp
  assert.deepEqual(r.added.map((x) => [x.key, x.spec]), [['427:0', 'F14']]);
  const before = evoMod.parseKeyboard(clash).bindings, after = evoMod.parseKeyboard(fs.readFileSync(file)).bindings;
  const pick = (b) => [b.id, b.slot, b.ui, b.ctx, b.vk, b.mods.join()];
  assert.deepEqual(after.map(pick), [[138, 0, 1, -1, 0x7c, ''], ...before.slice(1).map(pick), [427, 0, 1, -1, 0x7d, '']]);
  assert.equal(evo.keyFor('140:1').spec, 'PageUp');
  assert.equal(evo.needsBind(['138:0', '140:1', '140:2', '427:0']), false);
  assert.deepEqual(evo.bind(['138:0', '140:1']).moved, []);
});

test('free keys skip every key in use (with any modifier) and Curb & Apex\'s own', () => {
  const b = [{ vk: 0x7c }, { vk: 0x7d, mods: [17] }];
  assert.equal(evoMod.freeKey(b), 0x7e);
  const all = Array.from({ length: 12 }, (_, i) => ({ vk: 0x7c + i }));
  assert.equal(evoMod.freeKey(all), 0x70); // then F1
  assert.equal(evoMod.freeKey([...all, ...Array.from({ length: 7 }, (_, i) => ({ vk: 0x70 + i }))]), 0x78); // F8 is the HUD's: F9
});

// ---------------------------------------------------------------- the dash server
const liveFrameArgs = () => ({
  snap: { now: 1, game: 'live', q: { tel: 'ok' }, combo: { track: 'Monza', car: 'GT3' }, car: { rpmPct: 0.5, shift: false },
    lap: { lapNumber: 3, timeMs: 61000, valid: true, inPit: false }, times: { lastMs: 100000, bestMs: 99000, sessionBestMs: 99500 },
    delta: { ms: -120, predictedMs: 98880 }, ref: { label: 'Best' }, fuel: { l: 40.2, perLap: 2.5, lapsLeft: 16 } },
  frame: { speed: 201.4, gear: 4, rpm: 7200, gas: 1, brake: 0, tc: 0, abs: 1, fuel: 40.2, probe: { brakeBias: 0.565, airTemp: 21, roadTemp: 30 },
    carData: { tyres: [{ core: 85, p: 27.1, brake: 400 }, { core: 86, p: 27.2, brake: 410 }, { core: 80, p: 26.9, brake: 380 }, { core: 81, p: 27, brake: 390 }] } },
  assistOff: false,
});

test('live frame: car data, timing, and no assistance while the kill switch is on', () => {
  const { snap, frame } = liveFrameArgs();
  const f = dashMod.liveFrame(snap, frame, false);
  assert.equal(f.speed, 201); assert.equal(f.gear, 4); assert.equal(f.bias, 56.5); assert.equal(f.abs, true);
  assert.deepEqual(f.delta, { ms: -120, pred: 98880, ref: 'Best' });
  assert.equal(f.tyres[1].c, 86);
  const off = dashMod.liveFrame(snap, frame, true);
  assert.equal(off.delta, undefined);
  assert.equal(off.speed, 201); // the car's own dash stays
  assert.equal(dashMod.liveFrame({ game: 'pause' }, null).speed, undefined);
});

let dash, base, pressed, sw, fake;
const apkDir = path.join(env.ACEVO_DATA, 'apk'); // the Android app's place in these tests (no APK at first)
fs.mkdirSync(apkDir, { recursive: true });
before(async () => {
  pressed = [];
  sw = { hud: true, share: false };
  fake = fakeKeys();
  const keys = { tap: async (k) => { pressed.push(['tap', k]); return k; }, down: (o, k) => { pressed.push(['down', k]); return k; }, up: (o, k) => { pressed.push(['up', k]); return true; }, releaseAll: (o) => { pressed.push(['release', o ?? 'all']); return 0; } };
  dash = dashMod.createDash({ dataDir: env.ACEVO_DATA, keys, evo: { keyFor: (a) => (a === '138:0' ? { spec: 'PageUp' } : a === '427:0' ? { spec: 'F14' } : null) }, parseKey: keysMod.parse,
    live: liveFrameArgs, switches: { view: () => ({ ...sw }), set: (k, val) => { sw[k] = val; } }, paddock: { ref: () => 'Ideal', mark: () => true, assist: () => ({ off: true }) },
    publicDir: path.join(ROOT, 'public', 'dash'), fontsDir: path.join(ROOT, 'node_modules', '@fontsource'), apkDir, apkUrl: 'https://example.invalid/Paddock-dash.apk', host: '127.0.0.1', listenPort: 0, log: quiet });
  const st = await dash.setOn(true);
  assert.equal(st.listening, true);
  assert.equal(st.port, 8090); // the configured port; the test listens on a free one
  base = `http://127.0.0.1:${st.listeningPort}`;
});
after(async () => { await dash?.stop(); });

const req = (p, { body, cookie, header = true } = {}) => fetch(base + p, body === undefined ? { headers: cookie ? { cookie } : {} }
  : { method: 'POST', headers: { 'content-type': 'application/json', ...(header ? { 'x-paddock-dash': '1' } : {}), ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });

let cookie = null;
test('the dash page loads; nothing else of Curb & Apex is there', async () => {
  const r = await req('/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await r.text(), /Curb & Apex dash/);
  assert.equal((await req('/dash.js')).status, 200);
  assert.equal((await req('/fonts/barlow-condensed-latin-700-normal.woff2')).status, 200);
  for (const p of ['/api/overview', '/api/settings', '/style.css', '/../data/settings.json', '/api/tabletdash']) assert.equal((await req(p)).status, p.startsWith('/api/') ? 401 : 404, p);
});

test('pairing: closed until opened in Curb & Apex, wrong PINs counted, the right one gives a cookie and stores only a hash', async () => {
  assert.equal((await req('/api/me')).status, 401);
  let r = await req('/api/pair', { body: { pin: '000000' } });
  assert.equal(r.status, 403);
  assert.match((await r.json()).error, /not open/);
  const { pin } = dash.startPairing();
  const wrong = pin === '111111' ? '222222' : '111111';
  r = await req('/api/pair', { body: { pin: wrong } });
  assert.match((await r.json()).error, /4 tries left/);
  r = await req('/api/pair', { body: { pin }, header: false });
  assert.equal(r.status, 403); // a write without the dash's header (another site's form) is refused
  r = await req('/api/pair', { body: { pin, name: 'Rig tablet <b>', screen: { w: 1280, h: 800, dpr: 2 } } });
  assert.equal(r.status, 200);
  const set = r.headers.get('set-cookie');
  assert.match(set, /HttpOnly; SameSite=Strict/);
  cookie = set.split(';')[0];
  const token = cookie.split('=')[1];
  const saved = fs.readFileSync(path.join(env.ACEVO_DATA, 'dash.json'), 'utf8');
  assert.ok(!saved.includes(token), 'the key itself is never saved');
  assert.equal(dash.status().devices[0].name, 'Rig tablet b');
  assert.deepEqual(dash.status().devices[0].screen, { w: 1280, h: 800, dpr: 2 });
  assert.equal(dash.status().pairing, null); // used up
  r = await req('/api/pair', { body: { pin } });
  assert.equal(r.status, 403);
});

test('five wrong PINs close the pairing', async () => {
  const { pin } = dash.startPairing();
  const wrong = pin === '999999' ? '888888' : '999999';
  for (let i = 0; i < 5; i++) await req('/api/pair', { body: { pin: wrong } });
  const r = await req('/api/pair', { body: { pin } });
  assert.equal(r.status, 403);
  assert.equal(dash.status().pairing, null);
});

test('a paired tablet: its buttons, presses, holds and Curb & Apex switches (only the allowed ones)', async () => {
  const me = await (await req('/api/me', { cookie })).json();
  assert.equal(me.buttons[0].label, 'Pit limiter');
  assert.equal(me.buttons[0].key, 'PageUp');
  assert.equal(me.buttons.find((b) => b.action === '140:1').key, null);
  let r = await req('/api/action', { cookie, body: { btn: me.buttons[0].id, phase: 'down' } });
  assert.deepEqual(await r.json(), { ok: true, sent: 'PageUp' });
  const look = me.buttons.find((b) => b.action === '427:0');
  await req('/api/action', { cookie, body: { btn: look.id, phase: 'down' } });
  await req('/api/action', { cookie, body: { btn: look.id, phase: 'up' } });
  assert.deepEqual(pressed.slice(0, 3), [['tap', 'PageUp'], ['down', 'F14'], ['up', 'F14']]);
  r = await req('/api/action', { cookie, body: { btn: me.buttons.find((b) => b.action === '140:1').id, phase: 'down' } });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /no key in AC EVO yet/);
  r = await req('/api/action', { cookie, body: { paddock: 'switch', key: 'hud', value: false } });
  assert.equal((await r.json()).view.hud, false);
  r = await req('/api/action', { cookie, body: { paddock: 'switch', key: 'share', value: true } });
  assert.equal(r.status, 403);
  assert.equal(sw.share, false);
  r = await req('/api/action', { cookie, body: { paddock: 'ref' } });
  assert.equal((await r.json()).result, 'Ideal');
  assert.equal((await req('/api/action', { body: { paddock: 'ref' } })).status, 401); // no cookie
});

test('the live stream sends the buttons, then frames; leaving it releases the device\'s keys', async () => {
  const got = await new Promise((resolve, reject) => {
    const rq = http.get(`${base}/api/live`, { headers: { cookie } }, (res) => {
      let text = '';
      res.on('data', (c) => {
        text += c;
        if (text.includes('event: cfg') && text.includes('event: f')) { rq.destroy(); resolve(text); }
      });
    });
    rq.on('error', (e) => (e.code === 'ECONNRESET' ? null : reject(e)));
    setTimeout(() => reject(new Error('no frame within 3 s')), 3000);
  });
  const frame = JSON.parse(/event: f\ndata: (.*)\n/.exec(got)[1]);
  assert.equal(frame.speed, 201);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(pressed.some(([k]) => k === 'release'));
});

test('the Android app: served without a key; a paired browser hands its pairing over once, the app becomes its own device', async () => {
  // no APK built: nothing to download, and /api/me says so
  assert.equal((await req('/paddock-dash.apk')).status, 404);
  assert.equal((await (await req('/api/me', { cookie })).json()).app, null);
  // a release build: only paddock-dash.json (the zip leaves the APK out), so the app is downloaded from apkUrl
  fs.writeFileSync(path.join(apkDir, 'paddock-dash.json'), JSON.stringify({ versionName: '1.2.3', versionCode: 4, size: 25208 }));
  assert.deepEqual((await (await req('/api/me', { cookie })).json()).app, { size: 25208, version: '1.2.3', code: 4, url: 'https://example.invalid/Paddock-dash.apk' });
  assert.equal((await req('/paddock-dash.apk')).status, 404);
  // built here (source, npm run android): served beside the page
  fs.writeFileSync(path.join(apkDir, 'paddock-dash.apk'), 'PK fake apk');
  const dl = await req('/paddock-dash.apk');
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-type'), 'application/vnd.android.package-archive');
  assert.match(dl.headers.get('content-disposition'), /attachment; filename="Paddock-dash\.apk"/);
  assert.deepEqual((await (await req('/api/me', { cookie })).json()).app, { size: 11, version: '1.2.3', code: 4, url: '/paddock-dash.apk' });

  // only a paired device gets a code, and only with the dash's header
  assert.equal((await req('/api/handover', { body: {} })).status, 401);
  assert.equal((await req('/api/handover', { body: {}, cookie, header: false })).status, 403);
  const { code, expiresAt } = await (await req('/api/handover', { body: {}, cookie })).json();
  assert.match(code, /^[A-Za-z0-9_-]{24}$/);
  assert.ok(expiresAt > Date.now() + 60e3);
  const before = dash.status().devices.length;
  assert.equal((await req('/api/claim', { body: { code: 'x'.repeat(24) } })).status, 403);
  assert.equal((await req('/api/claim', { body: { code }, header: false })).status, 403); // another site cannot claim it
  let r = await req('/api/claim', { body: { code, screen: { w: 1920, h: 1200, dpr: 1.5 } } });
  assert.equal(r.status, 200);
  const appCookie = r.headers.get('set-cookie').split(';')[0];
  assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.notEqual(appCookie, cookie);
  const me = await (await req('/api/me', { cookie: appCookie })).json();
  assert.equal(me.device.app, true);
  assert.equal(me.device.name, 'Rig tablet b app');
  const devs = dash.status().devices;
  assert.equal(devs.length, before + 1);
  assert.equal(devs.at(-1).app, true);
  assert.deepEqual(devs.at(-1).screen, { w: 1920, h: 1200, dpr: 1.5 });
  assert.equal((await req('/api/me', { cookie })).status, 200); // the browser stays paired
  r = await req('/api/claim', { body: { code } });
  assert.equal(r.status, 403); // used once
  assert.match((await r.json()).error, /expired or was used already/);

  // a code dies with the device that made it
  const { code: c2 } = await (await req('/api/handover', { body: {}, cookie: appCookie })).json();
  assert.equal(dash.revoke(devs.at(-1).id), true);
  assert.equal((await req('/api/claim', { body: { code: c2 } })).status, 403);
  assert.equal(dash.status().devices.length, before);
});

test('the app finds Curb & Apex: UDP discovery answers home-network addresses only', async () => {
  const { isPrivateV4, DISCOVER_MAGIC } = dashMod;
  for (const a of ['10.1.2.3', '192.168.1.20', '172.16.0.1', '172.31.255.1', '127.0.0.1', '::ffff:192.168.0.5', '169.254.3.3']) assert.equal(isPrivateV4(a), true, a);
  for (const a of ['8.8.8.8', '172.32.0.1', '100.64.0.1', '::1', 'fe80::1', '', null]) assert.equal(isPrivateV4(a), false, String(a));
  assert.equal(dash.discoveryOn(), true);
  const port = dash.status().listeningPort;
  const dgram = await import('node:dgram');
  const s = dgram.createSocket('udp4');
  await new Promise((res) => s.bind(0, '127.0.0.1', res));
  const answer = (msg) => new Promise((resolve) => {
    const t = setTimeout(() => { s.removeAllListeners('message'); resolve(null); }, 600);
    s.once('message', (m) => { clearTimeout(t); resolve(JSON.parse(m.toString())); });
    s.send(Buffer.from(msg), port, '127.0.0.1');
  });
  const a = await answer(`${DISCOVER_MAGIC} 1`);
  assert.equal(a.paddock, 'dash');
  assert.equal(a.port, port);
  assert.equal(typeof a.name, 'string');
  assert.equal(await answer('HELLO'), null); // anything else: no answer
  s.close();
});

test('a removed device is locked out at once', async () => {
  const id = dash.status().devices[0].id;
  assert.equal(dash.revoke(id), true);
  assert.equal((await req('/api/me', { cookie })).status, 401);
});

test('buttons are checked when saved', () => {
  const saved = dash.setButtons([{ id: 'a', kind: 'key', key: 'ctrl+f5', label: 'Mine' }, { id: 'b', kind: 'key', key: 'Hyper+X' }, { id: 'c', kind: 'paddock', paddock: 'rm -rf' }, { id: 'd', kind: 'game', action: '138:0', label: 'x'.repeat(40) }]);
  assert.deepEqual(saved.map((b) => [b.id, b.kind, b.key ?? b.action, b.label.length]), [['a', 'key', 'Ctrl+F5', 4], ['d', 'game', '138:0', 24]]);
});

test('buttons are coloured by what they do', () => {
  const { toneOf, DEFAULT_BUTTONS } = dashMod;
  const tone = Object.fromEntries(DEFAULT_BUTTONS.map((b) => [b.label, toneOf(b)]));
  assert.equal(tone['Pit limiter'], 'pit');
  assert.equal(tone.Ignition, 'ign');
  assert.equal(tone.Starter, 'start');
  assert.equal(tone['TC +'], 'tc');
  assert.equal(tone['ABS −'], 'abs');
  assert.equal(tone['Bias front'], 'bias');
  assert.equal(tone['Map +'], 'map');
  assert.equal(tone.Lights, 'light');
  assert.equal(tone['Look back'], 'view');
  assert.equal(toneOf({ kind: 'key', key: 'F5' }), 'key');
  assert.equal(toneOf({ kind: 'paddock', paddock: 'ref' }), 'paddock');
  assert.equal(toneOf({ kind: 'game', action: '9999:0' }), 'key');
});
