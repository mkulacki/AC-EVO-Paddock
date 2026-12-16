// Sidebar "Live" switches (src/switches.js): each switch is a view of a setting or state kept elsewhere; a change goes
// to that place and nowhere else. Recording pause (src/recorder.js) throws laps away and is never saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.js';

const env = isolate('switches');
const settings = await import('../src/settings.js');
const assist = await import('../src/assist.js');
const hudLayouts = await import('../src/hudlayouts.js');
const { createSwitches } = await import('../src/switches.js');
const { Recorder } = await import('../src/recorder.js');

function make({ overlay = null, signedIn = false } = {}) {
  const marks = { mode: null };
  const marker = { status: () => (marks.mode ? { mode: marks.mode } : null), start: (m) => { marks.mode = m === 'button' || m === 'pedal' ? m : null; } };
  const recorder = { state: { paused: false }, setPaused(on) { this.state.paused = !!on; } };
  const sw = createSwitches({ assist, marker, recorder, hudLayouts, board: { status: () => ({ signedIn }) }, overlay: () => overlay });
  return { sw, marker, recorder, marks };
}
const onDisk = () => JSON.parse(fs.readFileSync(path.join(env.ACEVO_DATA, 'settings.json'), 'utf8'));

test('the view: defaults of a new install (HUD on, spotter off, recording, not sharing, Push mode, no overlay in a browser run)', () => {
  const v = make().sw.view();
  assert.deepEqual({ ...v, layout: v.layout.current }, { assistOff: false, hud: true, overlay: null, spotter: false, spotterPoints: 'best', mark: false, markBound: false,
    paused: false, share: false, signedIn: false, target: 'next', layout: 'Push' });
  assert.deepEqual(v.layout.names, Object.keys(settings.HUD_PRESETS));
});

test('each switch changes its own setting, and is saved there', () => {
  const { sw, marks, recorder } = make();
  assert.equal(sw.set('hud', false).hud, false);
  assert.equal(onDisk().hudGameOff, true);
  assert.equal(sw.set('spotter', true).spotter, true);
  assert.equal(sw.set('spotterPoints', 'mine').spotterPoints, 'mine');
  assert.deepEqual({ on: settings.spotterConfig().on, points: settings.spotterConfig().points, sound: settings.spotterConfig().sound }, { on: true, points: 'mine', sound: 'orus' }); // the rest kept
  assert.equal(sw.set('mark', true).mark, true); assert.equal(marks.mode, 'button');
  assert.equal(sw.set('mark', false).mark, false); assert.equal(marks.mode, null);
  assert.equal(sw.set('paused', true).paused, true); assert.equal(recorder.state.paused, true);
  assert.equal(onDisk().paused, undefined); // a pause is never saved
  assert.equal(sw.set('share', true).share, true); assert.equal(onDisk().boardShare, true);
  assert.equal(sw.set('target', 'p1').target, 'p1'); assert.equal(onDisk().boardTarget, 'p1');
  // a mode changes only the mode: an extra switched on stays
  settings.update({ hud: { ...settings.hudConfig(), parts: { ...settings.hudConfig().parts, shift: true } } });
  assert.equal(sw.set('layout', 'Focus').layout.current, 'Focus');
  assert.equal(settings.hudConfig().mode, 'focus');
  assert.equal(settings.hudConfig().parts.shift, true);
  // a saved layout that matches the whole look is named; once an extra changes, the mode is
  hudLayouts.save('Mine');
  assert.equal(sw.view().layout.current, 'Mine');
  settings.update({ hud: { ...settings.hudConfig(), parts: { ...settings.hudConfig().parts, shift: false } } });
  assert.equal(sw.view().layout.current, 'Focus');
  hudLayouts.remove('Mine');
  sw.set('hud', true); sw.set('spotter', false); sw.set('share', false); sw.set('target', 'next'); sw.set('layout', 'Push');
});

test('bad keys and values are refused with 400, the overlay outside the desktop app with 409; nothing changes', () => {
  const { sw } = make();
  const before = JSON.stringify(onDisk());
  for (const [k, v] of [['nope', true], ['hud', 'yes'], ['spotterPoints', 'all'], ['target', 'p2'], ['layout', 42], ['paused', 1]]) {
    assert.throws(() => sw.set(k, v), (e) => e.code === 400, `${k}=${v}`);
  }
  assert.throws(() => sw.set('layout', 'No such layout'), (e) => e.code === 404);
  assert.throws(() => sw.set('overlay', true), (e) => e.code === 409);
  assert.equal(JSON.stringify(onDisk()), before);
});

test('the desktop overlay switch drives the desktop app\'s window', () => {
  let on = false;
  const { sw } = make({ overlay: { isOn: () => on, set: (x) => { on = x; } } });
  assert.equal(sw.view().overlay, false);
  assert.equal(sw.set('overlay', true).overlay, true);
  assert.equal(sw.set('overlay', false).overlay, false);
});

test('"All off" shows in the view; the switches keep their own state under it', () => {
  const { sw } = make();
  assist.set(true);
  const v = sw.view();
  assert.equal(v.assistOff, true);
  assert.equal(v.hud, true);
  assist.set(false);
});

test('settings.onUpdate tells listeners about every saved change (the sidebar follows Settings and the game)', () => {
  const seen = [];
  const un = settings.onUpdate((p) => seen.push(Object.keys(p)));
  settings.update({ boardTarget: 'off' });
  un();
  settings.update({ boardTarget: 'next' });
  assert.deepEqual(seen, [['boardTarget']]);
});

test('a paused recorder throws a finished lap away (reason "paused") and saves nothing', () => {
  const r = new Recorder(() => 'Me');
  r.session = { key: 'k', id: null, track: 't', layout: '', car: 'c', driver: 'Me' };
  const n = 60, lap = { full: true, pit: false, invalid: false, lapNumber: 2, buf: { t: Array.from({ length: n }, (_, i) => i * 1000), d: Array.from({ length: n }, (_, i) => (i * 1000) / (n - 1)) } };
  const events = [];
  r.on('discarded', (e) => events.push(e.reason));
  r.on('lap', () => events.push('saved'));
  r.setPaused(true);
  r.finalize(lap, 90000, { trackLength: 1000 });
  assert.deepEqual(events, ['paused']);
  assert.equal(lap.done, 'discarded');
  assert.equal(r.state.savedLaps, 0);
  assert.equal(r.session.id, null); // no session row either
});
