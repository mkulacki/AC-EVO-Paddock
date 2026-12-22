// Setups go into the car folder the game itself uses (named in the car's own data file), never into one of Curb & Apex's
// naming: the game lists only its own folder, so a setup saved elsewhere never showed in game (Mazda RX-7 FD,
// 2026-12-06: "Mazda RX7 FD\" from Curb & Apex vs "Mazda RX-7 FD Spirit R\" from the game).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.js';

const { ACEVO_DATA, ACE_DIR } = isolate('setupfolder');
const ROOT = path.join(ACE_DIR, 'Car Setups');

const pbVar = (f, v) => Buffer.from([f * 8, v]);
const pbBytes = (f, b) => { b = Buffer.from(b); return Buffer.concat([Buffer.from([f * 8 + 2, b.length]), b]); };
const carsetup = (k) => Buffer.concat([pbVar(1, 7), pbBytes(2, Buffer.from([0x0d, 0, 0, 0x80, 0x3e + k])), pbBytes(9, 'fixture_rx_preset_x'), pbVar(10, 3)]);

// what an older Curb & Apex left behind: a setup in a folder of its own naming, with a note
const OLD = path.join(ROOT, 'Fixture RX', 'Fixture Ring');
fs.mkdirSync(OLD, { recursive: true });
fs.writeFileSync(path.join(OLD, 'Understeer fix.carsetup'), carsetup(1));
fs.writeFileSync(path.join(ACEVO_DATA, 'setup-meta.json'), JSON.stringify({ v: 1, files: { 'Fixture RX/Fixture Ring/Understeer fix.carsetup': { notes: 'less push', from: 'paddock' } } }));

const setups = await import('../src/setups.js');
const GAME_FOLDER = 'Fixture RX-7 Spirit R';
setups.useCatalogs({
  cars: () => [{ id: 'fixture_rx', brand: 'Fixture', name: 'RX' }],
  tracks: () => [{ id: 'fixture_ring', name: 'Fixture Ring' }, { id: 'other_ring', name: 'Other Ring' }],
  carFolder: (car) => (car.id === 'fixture_rx' ? GAME_FOLDER : null),
});

test("a setup in a folder of Curb & Apex's naming moves to the game's folder, with its notes", () => {
  const list = setups.list('fixture_rx');
  assert.deepEqual(list.map((s) => [s.carFolder, s.track.folder, s.name]), [[GAME_FOLDER, 'Fixture Ring', 'Understeer fix']]);
  assert.ok(fs.readFileSync(path.join(ROOT, GAME_FOLDER, 'Fixture Ring', 'Understeer fix.carsetup')).equals(carsetup(1)), 'moved byte for byte');
  assert.equal(fs.existsSync(path.join(ROOT, 'Fixture RX')), false, 'the emptied folder is removed');
  assert.equal(setups.detail(list[0].id).notes, 'less push');
});

test("new setups, copies and imports are written into the game's folder", () => {
  const src = setups.list('fixture_rx')[0];
  setups.copyTo(src.id, 'other_ring');
  assert.ok(fs.existsSync(path.join(ROOT, GAME_FOLDER, 'Other Ring', 'Understeer fix [Fixture Ring].carsetup')));
  const imp = setups.importFile(carsetup(2), { filename: 'Someone - Other Ring - Shared.carsetup' });
  assert.equal(imp.name, 'Shared');
  assert.ok(fs.existsSync(path.join(ROOT, GAME_FOLDER, 'Other Ring', 'Shared.carsetup')));
  assert.deepEqual(fs.readdirSync(ROOT), [GAME_FOLDER], 'no other car folder was made');
});

test("a name already taken in the game's folder is kept: the moved file gets \" (2)\"", () => {
  fs.mkdirSync(path.join(ROOT, 'Fixture RX', 'Fixture Ring'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'Fixture RX', 'Fixture Ring', 'Understeer fix.carsetup'), carsetup(3));
  setups.useCatalogs({}); // the check runs again
  const names = setups.list('fixture_rx').filter((s) => s.track.folder === 'Fixture Ring').map((s) => s.name).sort();
  assert.deepEqual(names, ['Understeer fix', 'Understeer fix (2)']);
  assert.ok(fs.readFileSync(path.join(ROOT, GAME_FOLDER, 'Fixture Ring', 'Understeer fix.carsetup')).equals(carsetup(1)), 'the file already there is untouched');
  assert.ok(fs.readFileSync(path.join(ROOT, GAME_FOLDER, 'Fixture Ring', 'Understeer fix (2).carsetup')).equals(carsetup(3)));
});
