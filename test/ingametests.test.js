// In-game tests (Tests page, #/tests): the answers store (src/ingametests.js) and the page's list of tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate, ROOT } from './helpers.js';

const env = isolate('ingametests');
const it = await import('../src/ingametests.js');
const ctx = { game: '0.9.1', paddock: '0.11.0', hud: '0.16.0' };

test('an answer is kept with the versions it was given on; undo forgets it', () => {
  const v = it.set('race-online', 'broken', '  joins, then black screen  ', ctx);
  const r = v.results['race-online'];
  assert.equal(r.state, 'broken');
  assert.equal(r.note, 'joins, then black screen');
  assert.deepEqual([r.game, r.paddock, r.hud], ['0.9.1', '0.11.0', '0.16.0']);
  assert.ok(r.at > 0);
  const disk = JSON.parse(fs.readFileSync(path.join(env.ACEVO_DATA, 'ingame-tests.json'), 'utf8'));
  assert.equal(disk.results['race-online'].state, 'broken');
  assert.equal(it.set('race-online', null, '', ctx).results['race-online'], undefined);
});

test('a note alone keeps the answer, its versions and its time', () => {
  it.set('hud-basics', 'works', '', ctx);
  const before = it.view().results['hud-basics'];
  const after = it.setNote('hud-basics', 'fine at Monza').results['hud-basics'];
  assert.equal(after.note, 'fine at Monza');
  assert.deepEqual({ ...after, note: '' }, { ...before, note: '' });
  assert.throws(() => it.setNote('never-answered', 'x'), /Answer the test first/);
});

test('bad ids, states and notes are refused; long notes are cut', () => {
  assert.throws(() => it.set('../settings', 'works', '', ctx), /Unknown test/);
  assert.throws(() => it.set('Race_Online', 'works', '', ctx), /Unknown test/);
  assert.throws(() => it.set('race-online', 'maybe', '', ctx), /state must be/);
  assert.throws(() => it.set('race-online', 'works', 42, ctx), /note must be text/);
  assert.equal(it.set('race-online', 'works', 'x'.repeat(2000), ctx).results['race-online'].note.length, it.MAX_NOTE);
});

test('clear forgets every answer', () => {
  it.set('rec-laps', 'works', '', ctx);
  assert.deepEqual(it.clear().results, {});
});

test('every test on the page has a unique, valid id', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/tests.js'), 'utf8');
  const ids = [...src.matchAll(/\{ id: '([^']+)',(?! title: '[^']*', where)/g)].map((m) => m[1]);
  const groups = new Set([...src.matchAll(/\{ id: '([^']+)', (?:telemetry: true, )?title: '[^']*', where/g)].map((m) => m[1]));
  const tests = ids.filter((id) => !groups.has(id));
  assert.ok(tests.length >= 30, `found ${tests.length} tests`);
  assert.equal(new Set(tests).size, tests.length, 'ids are unique');
  for (const id of tests) assert.match(id, /^[a-z0-9][a-z0-9-]{0,47}$/, id);
});
