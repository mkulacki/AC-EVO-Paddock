// Direct starts (src/seasons.js): the season files the game writes are kept in parts, and a start is built from them.
// The fixtures copy the shape of AC EVO 0.10.1's last_season.seasondefinition.json with made-up values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.js';

const { ACE_DIR } = isolate('seasons');
const seasons = await import('../src/seasons.js');
const LAST = path.join(ACE_DIR, seasons.LAST_SEASON);

const carState = (id, mech, visual) => ({
  car_data: `content\\cars\\${id}\\data\\car.car`, actor_data: `content\\cars\\${id}\\${id}.actor`,
  body: { path: `content\\cars\\${id}\\presets\\${mech}.mechanicalcarpreset`, design: `content\\cars\\${id}\\presets\\${visual}.visualcarpreset` },
});
function season({ mode = 'GameModeType_PRACTICE', track = 'Fixture Ring', layout = 'GP', car = ['fx_gt3', 'fx_mech_1', 'fx_visual_1'],
  weather = 'GameModeSelectionWeatherType_CLEAR', grip = 'InitialGrip_OPTIMUM', sessionId = 0, laps = [], cars = 1 } = {}) {
  const reg = (i) => `steam0000${car[0]}${i}`;
  return {
    season_guid: { a: '1', b: '2' }, season_type: 'SeasonDefinitionType_SinglePlayer', gamemode_type: mode, name: 'Practice',
    event_map: { 0: { name: 'Practice', session_map: { 0: {
      name: 'Practice',
      scene: { track_content_data: { name: track, folder_path: `content\\tracks\\${track}` }, containers: [`content\\tracks\\${track}\\layout.scene`], track_layout_name: layout },
      specialization: { base: { session_duration_ms: 3600000, session_laps: 0 } },
      weather: { initial_date_time: { year: 2026, month: 11, day: 10, hour: 13, minute: 45, second: 0 }, time_multiplier: 1, static_data: { static_weather: { cloud_coverage: weather.endsWith('CLEAR') ? 0 : 0.6 } } },
      weather_type: weather, initial_grip: grip, dynamic_track_condition: { initial_grip: 0.96 },
    } } } },
    entrylist: {
      competitors: [{ competitor_key: 'player', name: 'Player Team' }],
      cars: Array.from({ length: cars }, (_, i) => ({ competitor_key: 'player', registration_key: reg(i), car_final_states: [carState(...car)] })),
      drivers: [{ driver_key: 'player', first_name: 'Test', last_name: 'Driver' }],
    },
    event_mutable_data: { 0: { cars: [{ registration_key: reg(0), assigned_car_number: 7 }], session_mutable_data: { 0: { cars: [{ registration_key: reg(0), usable_driver_keys: ['player'] }] } } } },
    event_results_map: { 0: { session_results_map: { 0: { car_result: {}, platform_race_leaderboard: { lines: laps } } } } },
    season_cache: { current_session_id: sessionId, current_event_id: 0 },
    wip_player_car: carState(...car),
  };
}
const saved = (j) => { fs.writeFileSync(LAST, JSON.stringify(j)); return seasons.capture(LAST); };
const want = (o = {}) => ({ mode: 'practice', track: 'Fixture Ring', layout: 'GP', car: { id: 'fx_gt3' }, minuteOfDay: 20 * 60, mult: 2, practiceMs: 15 * 60000,
  weather: 'GameModeSelectionWeatherType_CLEAR', dynamic: false, grip: 'InitialGrip_OPTIMUM', exactKey: 'k1', ...o });

test('nothing kept yet: every start goes through the menus', () => {
  const r = seasons.build(want());
  assert.equal(r.season, null);
  assert.match(r.why, /no practice at Fixture Ring GP/);
});

test('a fresh practice is kept: the same car and track start directly, with the time and length written in', () => {
  const k = saved(season());
  assert.deepEqual(k.kept, ['track', 'conditions', 'car']);
  const r = seasons.build(want());
  assert.equal(r.how, 'track');
  const s = r.season.event_map[0].session_map[0];
  assert.deepEqual([s.weather.initial_date_time.hour, s.weather.initial_date_time.minute, s.weather.time_multiplier], [20, 0, 2]);
  assert.equal(s.specialization.base.session_duration_ms, 15 * 60000);
  assert.equal(r.season.wip_player_car, undefined, 'the loading-time car is not kept');
  const file = seasons.install(r.season);
  assert.equal(path.basename(file), 'paddock_start.seasondefinition.json');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).event_map[0].session_map[0].scene.track_layout_name, 'GP');
});

test('another car driven elsewhere is put into the kept track', () => {
  saved(season({ track: 'Other Park', layout: 'Short', car: ['fx_hatch', 'hatch_mech_2', 'hatch_visual_3'] }));
  const r = seasons.build(want({ car: { id: 'fx_hatch' } }));
  assert.equal(r.how, 'track+car');
  assert.equal(r.season.event_map[0].session_map[0].scene.track_content_data.name, 'Fixture Ring');
  assert.match(r.season.entrylist.cars[0].car_final_states[0].car_data, /fx_hatch/);
  assert.match(r.season.event_mutable_data[0].cars[0].registration_key, /fx_hatch/);
  assert.match(r.season.event_mutable_data[0].session_mutable_data[0].cars[0].registration_key, /fx_hatch/);
  assert.equal(seasons.build(want({ car: { id: 'fx_hatch', mech: 'hatch_mech_9' } })).season, null, 'another preset of it was never driven');
  assert.equal(seasons.build(want({ car: { id: 'fx_unknown' } })).season, null);
});

test('other conditions come from a session driven in them, keeping the chosen time', () => {
  assert.equal(seasons.build(want({ weather: 'GameModeSelectionWeatherType_RAIN' })).season, null);
  saved(season({ track: 'Other Park', layout: 'Short', weather: 'GameModeSelectionWeatherType_RAIN', grip: 'InitialGrip_GREEN' }));
  const r = seasons.build(want({ weather: 'GameModeSelectionWeatherType_RAIN', grip: 'InitialGrip_GREEN', minuteOfDay: 9 * 60 + 30 }));
  const s = r.season.event_map[0].session_map[0];
  assert.equal(s.weather_type, 'GameModeSelectionWeatherType_RAIN');
  assert.equal(s.initial_grip, 'InitialGrip_GREEN');
  assert.equal(s.weather.static_data.static_weather.cloud_coverage, 0.6);
  assert.deepEqual([s.weather.initial_date_time.hour, s.weather.initial_date_time.minute], [9, 30]);
  assert.equal(s.scene.track_content_data.name, 'Fixture Ring');
});

test('a session already driven, or a later session of a weekend, is not kept', () => {
  assert.equal(saved(season({ track: 'Late Ring', laps: [{ lap: 1 }] })), null);
  assert.equal(saved(season({ track: 'Late Ring', sessionId: 2 })), null);
  assert.equal(seasons.build(want({ track: 'Late Ring' })).season, null);
});

test('races start directly only as an exact repeat of a setup started through the menus', () => {
  const race = want({ mode: 'race', exactKey: 'race-abc' });
  assert.equal(seasons.build(race).season, null);
  seasons.expect({ ...race, car: { id: 'fx_gt3' } });
  const k = saved(season({ mode: 'GameModeType_INSTANT_RACE', cars: 8 }));
  assert.deepEqual(k.kept, ['exact'], 'a grid of cars gives no track or car part');
  assert.equal(seasons.build(race).how, 'exact');
  assert.equal(seasons.build({ ...race, exactKey: 'race-other' }).season, null);
  // the next save (no start waiting for it) is not taken as that setup
  saved(season({ mode: 'GameModeType_INSTANT_RACE', cars: 8, track: 'Other Park' }));
  assert.equal(seasons.build({ ...race, exactKey: 'race-xyz' }).season, null);
});

test('the same choices give the same exact key', () => {
  const o = { car: { id: 'a' }, steps: [{ op: 'type', type: 'X' }] };
  assert.equal(seasons.exactKey(o), seasons.exactKey(structuredClone(o)));
  assert.notEqual(seasons.exactKey(o), seasons.exactKey({ ...o, steps: [{ op: 'type', type: 'Y' }] }));
});

test("the game's lines about season files and its menu reach Curb & Apex from the log", async () => {
  const { GameBridge } = await import('../src/gamebridge.js');
  const logDir = path.join(ACE_DIR, 'Logs-seasons');
  fs.mkdirSync(logDir, { recursive: true });
  const f = path.join(logDir, 'log-1.txt');
  fs.writeFileSync(f, '');
  const got = [];
  const quiet = { log() {}, error() {} };
  const br = new GameBridge({ snapshot: () => ({}), onCommand() {}, onSeason: (k, file) => got.push([k, file]), appDir: path.join(ACE_DIR, 'app'), logDir, log: quiet });
  br.tail();
  fs.appendFileSync(f, [
    '[2026-12-14 12:40:17.453] [ui] [info] "C:\\\\Users\\\\x\\\\Saved Games\\\\ACE\\\\paddock_start.seasondefinition.json" loaded into SeasonDefinition',
    '[2026-12-14 12:40:19.292] [others] [info] SeasonDefinition saved into "C:\\\\Users\\\\x\\\\Saved Games\\\\ACE\\\\last_season.seasondefinition.json"',
    '[2026-12-14 12:47:03.627] [gameface] [info] goTo menu.html coui://uiresources/intro.html  //  main/main intro/splash true false ',
    'something else', ''].join('\n'));
  br.tail();
  assert.deepEqual(got.map(([k]) => k), ['loaded', 'saved', 'menu']);
  assert.match(got[0][1], /paddock_start\.seasondefinition\.json$/);
  assert.match(got[1][1], /last_season\.seasondefinition\.json$/);
});
