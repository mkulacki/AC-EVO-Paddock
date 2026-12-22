// AC EVO 0.10 follow-ups (2026-12-14): AI behaviour Safe / Balanced, mandatory pit stops, Free Roam (Curb & Apex stays
// out), physics eras for bests, M4 GT3 setups from before 0.10, the DRS tone on the tablet dash, and the game's MoTeC
// logs as a second opinion on the shared-memory readings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.js';

const env = isolate('evo010');
const race = await import('../src/race.js');
const freeroam = await import('../src/freeroam.js');
const eras = await import('../src/eras.js');
const { toneOf } = await import('../src/dash.js');
const { GameBridge } = await import('../src/gamebridge.js');

// ---------------------------------------------------------------- Race tab
test('AI behaviour: Safe / Balanced, and 0.9\'s "Preview" becomes Balanced', () => {
  assert.deepEqual(race.MODEL.aggression.map((a) => a.id), ['Safe', 'Normal']);
  assert.equal(race.MODEL.aggression.find((a) => a.id === 'Normal').label, 'Balanced');
  assert.equal(race.aggressionId('Safe'), 'Safe');
  assert.equal(race.aggressionId('Normal'), 'Normal');
  assert.equal(race.aggressionId('Preview'), 'Normal');
  assert.equal(race.aggressionId('Wild'), 'Safe');
  assert.equal(race.aggressionId(undefined), 'Safe');
});

test('mandatory pit stops only in a race on time of at least 20 minutes', () => {
  assert.deepEqual(race.pitPlan({ type: 'time', minutes: 30, pits: 2, pitTyres: true, pitFuel: false }), { allowed: true, count: 2, tyres: true, fuel: false });
  assert.deepEqual(race.pitPlan({ type: 'time', minutes: 20, pits: 1, pitFuel: true }), { allowed: true, count: 1, tyres: false, fuel: true });
  assert.equal(race.pitPlan({ type: 'time', minutes: 19, pits: 1 }).count, 0, 'under 20 minutes');
  assert.equal(race.pitPlan({ type: 'laps', laps: 50, pits: 1 }).count, 0, 'a race on laps');
  assert.equal(race.pitPlan({ type: 'time', minutes: 60, pits: 9 }).count, 3, 'at most 3');
  assert.deepEqual(race.pitPlan({ type: 'time', minutes: 60, pits: 0, pitTyres: true }), { allowed: true, count: 0, tyres: false, fuel: false }, 'no stop, no requirement');
});

test('a quick race order writes the behaviour and the pit stops into the game\'s session', (t) => {
  const cat = race.catalogue();
  const car = cat.cars[0], track = cat.tracks.find((x) => x.layouts.length);
  if (!car || !track) { t.skip('AC EVO is not installed here (no car or track catalogue)'); return; }
  const spec = { kind: 'solo', mode: 'race', car: { id: car.id }, track: { id: track.id, layout: track.layouts[0].key }, noRemember: true,
    race: { type: 'time', minutes: 30, pits: 1, pitTyres: true }, ai: { count: 5, min: 85, max: 95, aggression: 'Preview' } };
  const items = race.buildOrder(spec).steps.find((s) => s.op === 'set').items;
  const val = (k) => items.find((i) => i.path[0] === 'sessions' && i.path[1] === 0 && i.path[2] === k)?.value;
  assert.equal(val('aggressivness'), 'Normal');
  assert.equal(val('mandatory_pitstop_count'), 1);
  assert.equal(val('mandatory_pitstop_requires_tyre_change'), true);
  assert.equal(val('mandatory_pitstop_requires_refuelling'), false);
  // a race on laps: no stop, written as such
  const laps = race.buildOrder({ ...spec, race: { type: 'laps', laps: 5, pits: 2 } }).steps.find((s) => s.op === 'set').items;
  assert.equal(laps.find((i) => i.path[2] === 'mandatory_pitstop_count').value, 0);
  // the stops are part of what makes a direct start "the same session"
  assert.notEqual(race.buildOrder(spec).direct.exactKey, race.buildOrder({ ...spec, race: { ...spec.race, pits: 2 } }).direct.exactKey);
});

// ---------------------------------------------------------------- Free Roam
const LINE = (scene) => `[2026-12-14 11:40:25.043] [dataUtils] [info] [LoadingProfiler] ===== Loading started: ${scene} =====`;
const noPkg = { has: () => false }; // no game archive: only the known Free Roam maps count

test('Free Roam: the Eifel map turns Curb & Apex off, a race track or the menu turns it back on', () => {
  freeroam.reset();
  assert.equal(freeroam.active(), false);
  assert.equal(freeroam.onLogLine(LINE('content\\tracks\\eifel\\eifel.scene'), noPkg), true);
  assert.equal(freeroam.active(), true);
  assert.equal(freeroam.status().area, 'eifel');
  // the menu's garage scene is not a session: nothing changes
  freeroam.onLogLine(LINE('content\\tracks\\interns\\track_garage\\track_garage.scene'), noPkg);
  assert.equal(freeroam.active(), true);
  freeroam.onLogLine(LINE('content\\tracks\\brands_hatch\\brands_hatch.scene'), noPkg);
  assert.equal(freeroam.active(), false);
  freeroam.onLogLine(LINE('content\\tracks\\eifel\\eifel.scene'), noPkg);
  freeroam.onMenu();
  assert.equal(freeroam.active(), false);
  assert.equal(freeroam.onLogLine('[x] some other line', noPkg), false);
});

test('Free Roam: a map the game ships traffic for counts too; telemetry is the fallback', () => {
  freeroam.reset();
  const pkg = { has: (p) => p === 'content\\tracks\\alps\\traffic.roadcache' };
  assert.equal(freeroam.isFreeRoamFolder('alps', pkg), true);
  assert.equal(freeroam.isFreeRoamFolder('monza', pkg), false);
  assert.equal(freeroam.check({ track: 'Monza', layout: 'GP' }), false);
  assert.equal(freeroam.check({ track: 'Eifel', layout: '' }), true);
  freeroam.reset();
  assert.equal(freeroam.check({ track: 'Free Roam', layout: '' }), true);
  freeroam.reset();
});

test('the game bridge hands scene-load lines to Free Roam', () => {
  const dir = fs.mkdtempSync(path.join(env.dir, 'logs-'));
  const seen = [];
  const b = new GameBridge({ snapshot: () => ({}), onCommand: () => {}, onScene: (l) => seen.push(l), appDir: path.join(dir, 'none'), logDir: dir, log: { log() {}, error() {} } });
  fs.writeFileSync(path.join(dir, 'log-1.txt'), '');
  b.tail(); // the first look at a log skips what it already holds
  fs.appendFileSync(path.join(dir, 'log-1.txt'), `${LINE('content\\tracks\\eifel\\eifel.scene')}\nnothing\n`);
  b.tail();
  assert.equal(seen.length, 1);
  assert.match(seen[0], /eifel\.scene/);
});

// ---------------------------------------------------------------- physics eras
test('eras: a lap\'s physics from its game version, or its date', () => {
  assert.deepEqual(eras.parseVersion('0.10.1+release.112'), [0, 10, 1]);
  assert.deepEqual(eras.parseVersion('0.9'), [0, 9, 0]);
  assert.equal(eras.parseVersion('x'), null);
  assert.equal(eras.eraOf('0.9.1+release.6'), 0);
  assert.equal(eras.eraOf('0.10.0+release.105'), 1);
  assert.equal(eras.eraOf('0.11.2'), 1);
  assert.equal(eras.eraOf('1.0.0'), 1);
  assert.equal(eras.eraOf(null, Date.UTC(2026, 10, 20)), 0, 'no version: by date');
  assert.equal(eras.eraOf(null, Date.UTC(2026, 11, 12)), 1);
  assert.equal(eras.eraOf(null, null), 0);
  assert.equal(eras.eraLabel(0), 'before AC EVO 0.10');
  assert.equal(eras.eraLabel(1), 'AC EVO 0.10');
});

test('eras: bests come from the current physics once there is a lap on it', () => {
  const old = { id: 1, lap_time_ms: 90000, cond: JSON.stringify({ game: '0.9.1+release.6' }), recorded_at: Date.UTC(2026, 10, 1) };
  const older = { id: 2, lap_time_ms: 91000, cond: null, recorded_at: Date.UTC(2026, 9, 1) };
  const now = { id: 3, lap_time_ms: 92000, cond: JSON.stringify({ game: '0.10.1+release.112' }), recorded_at: Date.UTC(2026, 11, 14) };
  const p = eras.pick([old, older, now]);
  assert.deepEqual(p.laps.map((l) => l.id), [3]);
  assert.equal(p.current, true);
  assert.equal(p.older, 2);
  const before = eras.pick([old, older]);
  assert.deepEqual(before.laps.map((l) => l.id), [1, 2], 'no lap on 0.10 yet: the older ones');
  assert.equal(before.current, false);
  assert.equal(before.era, 0);
  const off = eras.pick([old, now], { enabled: false });
  assert.deepEqual(off.laps.map((l) => l.id), [1, 3], 'switched off: every lap');
  assert.equal(off.era, null, 'mixed');
});

test('setups: M4 GT3 setups saved before 0.10 are flagged, later ones and other cars are not', () => {
  const before = Date.UTC(2026, 11, 1), after = Date.UTC(2026, 11, 10);
  assert.equal(eras.setupReset('ks_bmw_m4_gt3', before).era, '0.10');
  assert.match(eras.setupReset('KS_BMW_M4_GT3', before).why, /suspension/);
  assert.equal(eras.setupReset('ks_bmw_m4_gt3', after), null);
  assert.equal(eras.setupReset('ks_porsche_992_gt3_r', before), null);
});

// ---------------------------------------------------------------- tablet dash
test('the DRS button has its own colour', () => {
  assert.equal(toneOf({ kind: 'game', action: '1704:0' }), 'drs');
  assert.equal(toneOf({ kind: 'game', action: '1703:0' }), 'map', 'ERS overtake stays with the maps');
});

