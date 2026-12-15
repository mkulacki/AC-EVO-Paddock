// Tablet dash: a dashboard and button box on a tablet next to the rig, served by Paddock over the home network.
// Design and threat model: docs/platform/TABLET_DASH.md.
//
// A second web server, separate from Paddock's own (which stays on 127.0.0.1 only), switched on in Paddock
// (#/tabletdash) and off by default. It serves the dash page (public/dash/) and these routes, nothing else: no laps,
// no settings, no files from data\.
//   POST /api/pair     {pin, name, screen} -> sets the device key cookie; the PIN is shown in Paddock on request,
//                      lives PIN_TTL_MS and allows PIN_TRIES wrong tries
//   GET  /api/me       who this device is, its buttons and the switches (401 when not paired)
//   GET  /api/live     the live stream (server-sent events): 'f' frames at FRAME_HZ, 'sw' switches, 'cfg' buttons,
//                      'screen' (a wheel button flips the dash's screen)
//   POST /api/action   a button pressed / released, or a Paddock switch
//   GET  /api/tests    the checks still waiting for the driver (Tests screen); answered through /api/action {paddock: 'test'}
//   POST /api/screen   the tablet's screen size (shown in Paddock)
//   POST /api/handover a paired browser asks for a one-time code that pairs the Android app (HANDOVER_TTL_MS, used once)
//   POST /api/claim    {code, screen} the app swaps that code for a device key of its own (a device of its own)
//   GET  /paddock-dash.apk  the Android app (android/, built by `npm run android`), when it is there
// UDP on the same port number: the app, looking for Paddock, broadcasts DISCOVER_MAGIC and gets back
// {paddock: 'dash', port, name}; answered to private-network addresses only.
// The device key is a random 32-byte token in an HttpOnly cookie (the dash's own scripts cannot read it); Paddock keeps
// only its SHA-256, in data\dash.json, which is never in backups. Writes need the X-Paddock-Dash header (a page on
// another site cannot send it without a CORS preflight, which is never answered), and the Origin, when sent, must be
// the dash itself.
import http from 'node:http';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadJson, writeJsonAtomic } from './jsonfile.js';

export const DEFAULT_PORT = 8090;
export const PIN_TTL_MS = 120e3;
export const PIN_TRIES = 5;
export const MAX_DEVICES = 8;
export const MAX_BUTTONS = 48;
export const FRAME_HZ = 30;
export const HANDOVER_TTL_MS = 120e3;
export const DISCOVER_MAGIC = 'PADDOCK_DASH_DISCOVER';
export const APK_FILE = 'paddock-dash.apk';
const COOKIE = 'paddock_dash';
const BODY_MAX = 4096;
// the sidebar's Live switches a tablet may change ('share' is not one: sending laps off this PC is decided in Paddock)
export const TABLET_SWITCHES = ['hud', 'overlay', 'spotter', 'spotterPoints', 'mark', 'paused', 'target', 'layout'];
export const PADDOCK_ACTIONS = { ref: 'Cycle HUD reference', mark: 'Mark brake point', assist: 'HUD and cues on/off' };

// the button box a first start gets: AC EVO actions (src/evoinput.js keys '<id>:<slot>'), labelled short for a tile
export const DEFAULT_BUTTONS = [
  ['138:0', 'Pit limiter'], ['136:0', 'Ignition'], ['137:0', 'Starter', 'hold'], ['121:0', 'Flash', 'hold'],
  ['140:1', 'TC −'], ['140:2', 'TC +'], ['144:1', 'ABS −'], ['144:2', 'ABS +'],
  ['148:1', 'Bias rear'], ['148:2', 'Bias front'], ['146:1', 'Map −'], ['146:2', 'Map +'],
  ['120:2', 'Lights'], ['155:2', 'Wipers'], ['520:0', 'Game HUD'], ['427:0', 'Look back', 'hold'],
].map(([action, label, mode = 'tap'], i) => ({ id: `b${i + 1}`, kind: 'game', action, label, mode }));

// a button's colour on the tablet, by what it does (AC EVO action ids, src/evoinput.js), so a button box can be read
// at a glance: pit limiter hazard yellow, ignition red, starter green, TC amber, ABS orange, bias cyan, maps purple,
// lights white, DRS green (AC EVO 0.10 gave it its own control), cameras and game UI steel, Paddock's own lime
const TONES = [
  ['pit', [138]], ['ign', [136, 104]], ['start', [137]], ['tc', [140, 142, 149]], ['abs', [144]], ['bias', [148, 235]],
  ['map', [146, 165, 169, 231, 232, 233, 234, 236, 237, 1700, 1701, 1702, 1703, 110]],
  ['drs', [1704]],
  ['light', [120, 121, 131, 132, 133, 134, 135, 139, 155]],
];
const TONE_OF = new Map(TONES.flatMap(([t, ids]) => ids.map((id) => [id, t])));
export function toneOf(b) {
  if (b.kind === 'paddock') return 'paddock';
  if (b.kind !== 'game') return 'key';
  const id = Number(String(b.action).split(':')[0]);
  return TONE_OF.get(id) ?? ((id >= 400 && id < 600) || [159, 161, 167].includes(id) ? 'view' : 'key');
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const cleanText = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max) : ''); // eslint-disable-line no-control-regex
const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : null);
/** An address on a home network: the only ones the discovery reply goes to (never a reflector towards the internet). */
export function isPrivateV4(a) {
  const m = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(String(a || ''));
  if (!m) return false;
  const x = +m[1], y = +m[2];
  return x === 10 || x === 127 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254);
}
const screenOf = (s) => (s && typeof s === 'object' ? { w: num(s.w, 1, 20000), h: num(s.h, 1, 20000), dpr: Number.isFinite(+s.dpr) ? Math.round(+s.dpr * 100) / 100 : null } : null);

/** A button as stored, or null when it is not one. kind: game (an AC EVO action), key (a key of the driver's choice), paddock. */
export function cleanButton(b, i = 0, { parseKey = null } = {}) {
  if (!b || typeof b !== 'object') return null;
  const id = /^[a-z0-9_-]{1,20}$/i.test(b.id) ? b.id : `b${i + 1}`;
  const label = cleanText(b.label, 24);
  const mode = b.mode === 'hold' ? 'hold' : 'tap';
  if (b.kind === 'game' && /^\d{1,5}:\d$/.test(b.action)) return { id, kind: 'game', action: b.action, label: label || 'Button', mode };
  if (b.kind === 'key' && typeof b.key === 'string') {
    let key = b.key.slice(0, 40);
    if (parseKey) { try { key = parseKey(key).spec; } catch { return null; } }
    return { id, kind: 'key', key, label: label || key, mode };
  }
  if (b.kind === 'paddock' && Object.hasOwn(PADDOCK_ACTIONS, b.paddock)) return { id, kind: 'paddock', paddock: b.paddock, label: label || PADDOCK_ACTIONS[b.paddock], mode: 'tap' };
  return null;
}

/**
 * What a tablet gets 30 times a second: the car and the timing, from the HUD's snapshot (src/live.js) and the latest
 * telemetry frame. While the kill switch is on (src/assist.js) the HUD's assistance (delta, reference, predicted
 * time) is left out; what the car's own dash shows (speed, gear, revs, fuel, tyres) stays.
 */
export function liveFrame(snap, f, assistOff = false) {
  const live = snap?.game === 'live' && !!f;
  const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
  const out = {
    t: snap?.now ?? Date.now(), game: snap?.game ?? 'off', tel: snap?.q?.tel ?? 'none', off: !!assistOff,
    combo: snap?.combo ? { track: snap.combo.track, car: snap.combo.car } : null,
  };
  if (live) {
    const c = snap.car || {};
    Object.assign(out, {
      speed: Math.round(f.speed || 0), gear: f.gear ?? null, rpm: f.rpm ?? null, rpmPct: c.rpmPct ?? null, shift: !!c.shift,
      gas: r1(f.gas), brake: r1(f.brake), tc: !!f.tc, abs: !!f.abs,
      fuel: snap.fuel?.l ?? r1(f.fuel), fuelPerLap: snap.fuel?.perLap ?? null, fuelLaps: snap.fuel?.lapsLeft ?? null,
      bias: Number.isFinite(f.probe?.brakeBias) && f.probe.brakeBias > 0 ? r1(f.probe.brakeBias <= 1 ? f.probe.brakeBias * 100 : f.probe.brakeBias) : null,
      air: r1(f.probe?.airTemp), road: r1(f.probe?.roadTemp),
      tyres: Array.isArray(f.carData?.tyres) ? f.carData.tyres.map((t) => ({ c: r1(t.core), p: r1(t.p), b: Math.round(t.brake || 0) })) : null,
    });
  }
  const lap = snap?.lap;
  out.lap = lap ? { n: lap.lapNumber, ms: lap.timeMs, valid: lap.valid, pit: !!lap.inPit } : null;
  out.times = { last: snap?.times?.lastMs ?? null, best: snap?.times?.bestMs ?? null, session: snap?.times?.sessionBestMs ?? null };
  if (!assistOff && snap?.delta) out.delta = { ms: snap.delta.ms, pred: snap.delta.predictedMs, ref: snap.ref?.label ?? null };
  return out;
}

/**
 * deps:
 *   dataDir            where dash.json lives
 *   keys               src/keys.js createKeys()
 *   evo                src/evoinput.js createEvoInput() (keyFor), or null
 *   parseKey           src/keys.js parse (checks a 'key' button)
 *   live()             -> {snap, frame, assistOff}
 *   switches           {view(), set(key, value)}
 *   paddock            {ref(), mark(), assist()}
 *   publicDir          the dash page's files (public/dash); fontsDir: node_modules/@fontsource
 *   apkDir             where paddock-dash.apk and paddock-dash.json are (default publicDir; tests: a scratch folder)
 *   host               where the LAN server listens ('0.0.0.0'; tests: '127.0.0.1'); listenPort: tests only (0 = any free port)
 */
export function createDash({ dataDir, keys, evo = null, parseKey = null, live, switches, paddock, tests = null, publicDir, fontsDir, apkDir = publicDir, host = '0.0.0.0', listenPort = null, log = console.log, now = () => Date.now() }) {
  const file = path.join(dataDir, 'dash.json');
  const loaded = loadJson(file, {});
  const canSave = loaded.canSave;
  const v = loaded.value;
  const cfg = {
    on: v.on === true,
    port: num(v.port, 1024, 65535) ?? DEFAULT_PORT,
    onlyGame: v.onlyGame !== false,
    devices: (Array.isArray(v.devices) ? v.devices : []).filter((d) => d && /^[0-9a-f]{64}$/.test(d.hash) && /^[0-9a-f]{8,32}$/.test(d.id)).slice(0, MAX_DEVICES)
      .map((d) => ({ id: d.id, name: cleanText(d.name, 40) || 'Tablet', hash: d.hash, createdAt: +d.createdAt || 0, lastSeen: +d.lastSeen || 0, screen: screenOf(d.screen), ...(d.app === true ? { app: true } : {}) })),
    buttons: Array.isArray(v.buttons) ? v.buttons.map((b, i) => cleanButton(b, i, { parseKey })).filter(Boolean).slice(0, MAX_BUTTONS) : DEFAULT_BUTTONS.map((b) => ({ ...b })),
    screenButton: v.screenButton && typeof v.screenButton === 'object' ? v.screenButton : null,
  };
  let seenDirty = false;
  function save() {
    if (!canSave) throw Object.assign(new Error('dash.json could not be read when Paddock started, so it is not saved over'), { code: 409 });
    writeJsonAtomic(file, cfg);
    seenDirty = false;
  }
  // last seen is written at most once a minute (not on every request)
  setInterval(() => { if (seenDirty) { try { save(); } catch { /* next time */ } } }, 60e3).unref?.();

  // ---------------------------------------------------------------- pairing
  let pairing = null; // {pin, expiresAt, tries}
  function startPairing() {
    pairing = { pin: String(crypto.randomInt(0, 1e6)).padStart(6, '0'), expiresAt: now() + PIN_TTL_MS, tries: PIN_TRIES };
    log('[dash] pairing open for 2 minutes');
    return { pin: pairing.pin, expiresAt: pairing.expiresAt };
  }
  const pairingView = () => (pairing && pairing.expiresAt > now() && pairing.tries > 0 ? { pin: pairing.pin, expiresAt: pairing.expiresAt, triesLeft: pairing.tries } : null);
  function pair(pin, info = {}) {
    const p = pairingView();
    if (!p) throw Object.assign(new Error('Pairing is not open. In Paddock, open Tablet dash and press Pair a device.'), { code: 403 });
    const a = Buffer.from(String(pin ?? '').padEnd(6).slice(0, 6)), b = Buffer.from(p.pin);
    if (!crypto.timingSafeEqual(a, b)) {
      pairing.tries--;
      throw Object.assign(new Error(pairing.tries > 0 ? `Wrong PIN (${pairing.tries} ${pairing.tries === 1 ? 'try' : 'tries'} left)` : 'Wrong PIN. Pairing is closed: press Pair a device in Paddock for a new PIN.'), { code: 403 });
    }
    pairing = null;
    return addDevice(info.name, info.screen);
  }
  function addDevice(name, screen, app = false) {
    if (cfg.devices.length >= MAX_DEVICES) throw Object.assign(new Error(`${MAX_DEVICES} devices are paired already: remove one in Paddock first.`), { code: 409 });
    const token = crypto.randomBytes(32).toString('base64url');
    const device = { id: crypto.randomBytes(6).toString('hex'), name: cleanText(name, 40) || 'Tablet', hash: sha(token), createdAt: now(), lastSeen: now(), screen: screenOf(screen), ...(app ? { app: true } : {}) };
    cfg.devices.push(device);
    save();
    log(`[dash] paired "${device.name}"${app ? ' (Android app)' : ''}`);
    return { token, device };
  }

  // ---------------------------------------------------------------- hand-over to the Android app
  // A paired browser gets a one-time code and opens the app with it (paddockdash://pair?host=…&code=…); the app's
  // page swaps it for a device key of its own. No PIN: the browser is paired already. The code lives 2 minutes, is
  // used once, and dies with the device that asked for it.
  const handovers = new Map(); // code -> {expiresAt, from, name}
  function handover(device) {
    for (const [c, h] of handovers) if (h.expiresAt <= now()) handovers.delete(c);
    if (handovers.size >= MAX_DEVICES) throw Object.assign(new Error('Too many app links waiting: try again in 2 minutes'), { code: 429 });
    const code = crypto.randomBytes(18).toString('base64url');
    handovers.set(code, { expiresAt: now() + HANDOVER_TTL_MS, from: device.id, name: device.name });
    log(`[dash] app link made by "${device.name}"`);
    return { code, expiresAt: now() + HANDOVER_TTL_MS };
  }
  function claim(code, info = {}) {
    const h = typeof code === 'string' && code.length <= 64 ? handovers.get(code) : null;
    if (h) handovers.delete(code);
    if (!h || h.expiresAt <= now() || !cfg.devices.some((d) => d.id === h.from)) {
      throw Object.assign(new Error('This app link has expired or was used already. In the browser dash, tap Open in app again, or pair with a PIN from Paddock.'), { code: 403 });
    }
    return addDevice(cleanText(info.name, 40) || `${h.name.slice(0, 36)} app`, info.screen, true);
  }
  /** The Android app served next to the dash page, as built by android/build.mjs: {size, version, code} or null. */
  function appInfo() {
    try {
      const st = fs.statSync(path.join(apkDir, APK_FILE));
      const meta = loadJson(path.join(apkDir, 'paddock-dash.json'), {}).value || {};
      return { size: st.size, version: typeof meta.versionName === 'string' ? meta.versionName : null, code: Number.isInteger(meta.versionCode) ? meta.versionCode : null };
    } catch { return null; }
  }
  function auth(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const h = Buffer.from(sha(token), 'hex');
    const d = cfg.devices.find((x) => crypto.timingSafeEqual(Buffer.from(x.hash, 'hex'), h)) ?? null;
    if (d && now() - d.lastSeen > 60e3) { d.lastSeen = now(); seenDirty = true; }
    return d;
  }
  function revoke(id) {
    const n = cfg.devices.length;
    cfg.devices = cfg.devices.filter((d) => d.id !== id);
    if (cfg.devices.length === n) return false;
    save();
    for (const c of [...clients]) if (c.device.id === id) { c.res.end(); clients.delete(c); keys.releaseAll(id); }
    for (const [c, h] of handovers) if (h.from === id) handovers.delete(c);
    log('[dash] a device was removed');
    return true;
  }
  function rename(id, name) {
    const d = cfg.devices.find((x) => x.id === id);
    if (!d) return false;
    d.name = cleanText(name, 40) || d.name;
    save();
    return true;
  }

  // ---------------------------------------------------------------- buttons and actions
  const buttonView = () => cfg.buttons.map((b) => {
    const out = { id: b.id, kind: b.kind, label: b.label, mode: b.mode, tone: toneOf(b) };
    if (b.kind === 'game') { const k = evo?.keyFor(b.action); out.action = b.action; out.key = k?.spec ?? null; }
    if (b.kind === 'key') out.key = b.key;
    if (b.kind === 'paddock') out.paddock = b.paddock;
    return out;
  });
  function setButtons(list) {
    if (!Array.isArray(list)) throw Object.assign(new Error('buttons must be a list'), { code: 400 });
    const seen = new Set();
    cfg.buttons = list.map((b, i) => cleanButton(b, i, { parseKey })).filter((b) => b && !seen.has(b.id) && seen.add(b.id)).slice(0, MAX_BUTTONS);
    save();
    pushAll('cfg', configView());
    return cfg.buttons;
  }
  function keyOf(b) {
    if (b.kind === 'key') return b.key;
    const k = evo?.keyFor(b.action);
    if (!k?.spec) throw Object.assign(new Error(`"${b.label}" has no key in AC EVO yet. In Paddock, open Tablet dash and press Set up in AC EVO.`), { code: 409 });
    return k.spec;
  }
  /** A tablet pressed something. -> {ok, sent?, view?} ; throws with code 4xx and a message the tablet shows. */
  async function act(device, a = {}) {
    if (a.btn != null) {
      const b = cfg.buttons.find((x) => x.id === a.btn);
      if (!b) throw Object.assign(new Error('That button is gone (the buttons were changed in Paddock)'), { code: 404 });
      if (b.kind === 'paddock') return act(device, { paddock: b.paddock });
      const k = keyOf(b);
      if (b.mode === 'hold') {
        if (a.phase === 'up') return { ok: true, released: keys.up(device.id, k) };
        return { ok: true, sent: keys.down(device.id, k) };
      }
      if (a.phase === 'up') return { ok: true };
      return { ok: true, sent: await keys.tap(k) };
    }
    if (a.paddock === 'switch') {
      if (!TABLET_SWITCHES.includes(a.key)) throw Object.assign(new Error('That switch cannot be changed from a tablet'), { code: 403 });
      switches.set(a.key, a.value);
      return { ok: true, view: switches.view() };
    }
    if (a.paddock === 'test') { // an answer on the Tests screen (Tests page of Paddock, src/testdrive.js)
      if (!tests) throw Object.assign(new Error('Tests are not available'), { code: 404 });
      return { ...tests.answer(String(a.id || ''), String(a.state || '')), tests: tests.list() };
    }
    if (Object.hasOwn(PADDOCK_ACTIONS, a.paddock)) { const r = await paddock[a.paddock](); return { ok: true, result: r ?? null }; }
    throw Object.assign(new Error('Unknown action'), { code: 400 });
  }
  const configView = () => ({ buttons: buttonView(), switches: safeSwitches(), paddockActions: PADDOCK_ACTIONS, tabletSwitches: TABLET_SWITCHES });
  function safeSwitches() { try { return switches.view(); } catch { return null; } }

  // ---------------------------------------------------------------- the LAN server
  const clients = new Set(); // {res, device}
  let server = null, state = { listening: false, error: null, port: null };
  let frameTimer = null;
  function pushAll(type, data) {
    const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of clients) if (c.res.writableLength < 65536) c.res.write(msg);
  }
  function tick() {
    if (!clients.size) return;
    let msg;
    try { const l = live(); msg = `event: f\ndata: ${JSON.stringify(liveFrame(l.snap, l.frame, l.assistOff))}\n\n`; } catch (e) { log(`[dash] frame: ${e.message}`); return; }
    for (const c of clients) if (c.res.writableLength < 65536) c.res.write(msg); // a slow tablet skips frames, never piles them up
  }
  const cookieOf = (req) => (String(req.headers.cookie || '').split(';').map((s) => s.trim().split('=')).find(([k]) => k === COOKIE)?.[1]) ?? null;
  const send = (res, code, body, headers = {}) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  };
  const readJson = (req) => new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > BODY_MAX) { reject(Object.assign(new Error('Too large'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); } catch { reject(Object.assign(new Error('Bad JSON'), { code: 400 })); } });
    req.on('error', reject);
  });
  const STATIC = { '/': 'index.html', '/index.html': 'index.html', '/dash.js': 'dash.js', '/dash.css': 'dash.css', '/manifest.json': 'manifest.json', '/icon.svg': 'icon.svg' };
  const MIME = { '.apk': 'application/vnd.android.package-archive', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
  const SECURITY = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
    'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" };
  function serveFile(res, f, headers = {}) {
    fs.readFile(f, (err, buf) => {
      if (err) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', ...SECURITY, ...headers });
      res.end(buf);
    });
  }
  // a write must come from the dash page itself: the custom header forces a CORS preflight for any other site
  function badWrite(req) {
    if (req.headers['x-paddock-dash'] !== '1') return 'missing header';
    const origin = req.headers.origin;
    if (origin) { try { if (new URL(origin).host !== req.headers.host) return 'foreign origin'; } catch { return 'bad origin'; } }
    return null;
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://dash');
    const p = url.pathname, m = req.method;
    if (m === 'GET' && STATIC[p]) return serveFile(res, path.join(publicDir, STATIC[p]));
    // the Android app: not secret (its source is public), so fetching it needs no device key
    if (m === 'GET' && p === `/${APK_FILE}`) return serveFile(res, path.join(apkDir, APK_FILE), { 'content-disposition': 'attachment; filename="Paddock-dash.apk"' });
    if (m === 'GET' && /^\/fonts\/barlow(-condensed)?-latin-\d00-(normal|italic)\.woff2$/.test(p)) {
      const name = path.basename(p);
      return serveFile(res, path.join(fontsDir, name.startsWith('barlow-condensed') ? 'barlow-condensed' : 'barlow', 'files', name));
    }
    if (!p.startsWith('/api/')) return send(res, 404, { error: 'not found' });
    if (m === 'POST') { const why = badWrite(req); if (why) { log(`[dash] refused ${p}: ${why}`); return send(res, 403, { error: 'Forbidden' }); } }

    if (p === '/api/pair' && m === 'POST') {
      const b = await readJson(req);
      const { token, device } = pair(b.pin, { name: b.name, screen: b.screen });
      // HttpOnly: the page's scripts never see the key; SameSite=Strict: no other site's page sends it
      return send(res, 200, { device: { id: device.id, name: device.name } }, { 'set-cookie': `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${10 * 365 * 86400}` });
    }
    if (p === '/api/claim' && m === 'POST') {
      const b = await readJson(req);
      const { token, device } = claim(b.code, { name: b.name, screen: b.screen });
      return send(res, 200, { device: { id: device.id, name: device.name } }, { 'set-cookie': `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${10 * 365 * 86400}` });
    }
    const device = auth(cookieOf(req));
    if (!device) return send(res, 401, { error: 'This device is not paired', pairing: !!pairingView() });
    if (p === '/api/me' && m === 'GET') return send(res, 200, { device: { id: device.id, name: device.name, app: !!device.app }, app: appInfo(), ...configView() });
    if (p === '/api/handover' && m === 'POST') return send(res, 200, handover(device));
    if (p === '/api/screen' && m === 'POST') { device.screen = screenOf((await readJson(req)).screen); seenDirty = true; return send(res, 200, { ok: true }); }
    if (p === '/api/tests' && m === 'GET') return send(res, 200, { tests: tests ? tests.list() : [] });
    if (p === '/api/action' && m === 'POST') return send(res, 200, await act(device, await readJson(req)));
    if (p === '/api/live' && m === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.socket?.setNoDelay(true);
      res.write(`retry: 1500\n\nevent: cfg\ndata: ${JSON.stringify(configView())}\n\n`);
      const c = { res, device };
      clients.add(c);
      req.on('close', () => {
        clients.delete(c);
        // its held keys go up when the tablet goes away (Wi-Fi lost, page closed): a key never stays stuck down
        if (![...clients].some((x) => x.device.id === device.id)) keys.releaseAll(device.id);
      });
      return;
    }
    return send(res, 404, { error: 'not found' });
  }

  function start() {
    if (server) return Promise.resolve(state);
    state = { listening: false, error: null, port: cfg.port };
    const s = http.createServer((req, res) => {
      route(req, res).catch((e) => { if (!res.headersSent) send(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.message }); });
    });
    s.keepAliveTimeout = 30e3;
    server = s;
    return new Promise((resolve) => {
      s.once('error', (e) => {
        state = { listening: false, error: e.code === 'EADDRINUSE' ? `Port ${cfg.port} is in use by another program: choose another port.` : e.message, port: cfg.port };
        log(`[dash] not started: ${state.error}`);
        server = null;
        resolve(state);
      });
      s.listen(listenPort ?? cfg.port, host, () => {
        state = { listening: true, error: null, port: s.address().port };
        log(`[dash] tablet dash on port ${state.port}`);
        frameTimer = setInterval(tick, 1000 / FRAME_HZ);
        startDiscovery(state.port);
        resolve(state);
      });
    });
  }
  // ---------------------------------------------------------------- discovery (the Android app finds this PC)
  let udp = null, udpReplies = { at: 0, n: 0 };
  function startDiscovery(port) {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    s.on('message', (msg, rinfo) => {
      if (msg.length > 64 || !msg.toString('latin1').startsWith(DISCOVER_MAGIC) || !isPrivateV4(rinfo.address)) return;
      const t = now();
      if (t - udpReplies.at > 1000) udpReplies = { at: t, n: 0 };
      if (++udpReplies.n > 20) return; // a flood gets nothing
      const reply = Buffer.from(JSON.stringify({ paddock: 'dash', port: state.port, name: cleanText(os.hostname(), 40) || 'PC' }));
      s.send(reply, rinfo.port, rinfo.address, () => {});
    });
    s.on('error', (e) => { log(`[dash] discovery off: ${e.message}`); try { s.close(); } catch { /* closed */ } if (udp === s) udp = null; });
    try { s.bind(port, host); udp = s; } catch (e) { log(`[dash] discovery off: ${e.message}`); }
  }
  function stopDiscovery() { const s = udp; udp = null; try { s?.close(); } catch { /* closed */ } }

  function stop() {
    clearInterval(frameTimer); frameTimer = null;
    stopDiscovery();
    handovers.clear();
    for (const c of clients) c.res.end();
    clients.clear();
    keys.releaseAll();
    if (!server) return Promise.resolve();
    const s = server; server = null;
    state = { listening: false, error: null, port: null };
    return new Promise((resolve) => { s.close(() => resolve()); s.closeAllConnections?.(); });
  }
  async function setOn(on) {
    cfg.on = !!on;
    save();
    if (cfg.on) await start(); else await stop();
    return status();
  }
  async function setPort(port) {
    const n = num(port, 1024, 65535);
    if (n == null || n === 8080) throw Object.assign(new Error('Choose a port from 1024 to 65535, other than 8080 (Paddock\'s own)'), { code: 400 });
    cfg.port = n;
    save();
    if (cfg.on) { await stop(); await start(); }
    return status();
  }
  function setOnlyGame(on) { cfg.onlyGame = !!on; save(); return status(); }

  /** The addresses a tablet can open: one per IPv4 network address of this PC. */
  function addresses() {
    const out = [];
    for (const [name, list] of Object.entries(os.networkInterfaces())) {
      for (const a of list || []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push({ name, url: `http://${a.address}:${state.port ?? cfg.port}` });
    }
    return out;
  }
  function status() {
    const online = new Map();
    for (const c of clients) online.set(c.device.id, (online.get(c.device.id) || 0) + 1);
    return {
      on: cfg.on, listening: state.listening, error: state.error, port: cfg.port, listeningPort: state.port, onlyGame: cfg.onlyGame,
      addresses: state.listening ? addresses() : [],
      pairing: pairingView(),
      devices: cfg.devices.map((d) => ({ id: d.id, name: d.name, createdAt: d.createdAt, lastSeen: online.has(d.id) ? now() : d.lastSeen, online: online.has(d.id), screen: d.screen, app: !!d.app })),
      buttons: buttonView(), screenButton: cfg.screenButton,
    };
  }

  return {
    status, start, stop, setOn, setPort, setOnlyGame, startPairing, cancelPairing: () => { pairing = null; }, pair, auth, revoke, rename, handover, claim, appInfo, discoveryOn: () => !!udp,
    setButtons, buttons: () => cfg.buttons.map((b) => ({ ...b })), act, onlyGame: () => cfg.onlyGame,
    switchesChanged: () => pushAll('sw', safeSwitches()), configChanged: () => pushAll('cfg', configView()), flipScreen: (dir = 1) => pushAll('screen', { dir }),
    isOn: () => cfg.on, screenButton: () => cfg.screenButton, setScreenButton: (b) => { cfg.screenButton = b ?? null; save(); return status(); },
  };
}
