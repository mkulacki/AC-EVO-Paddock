// PL1 (PL0 finding 1.3-n): settings.json, race.json and setup-meta.json are written atomically, and a damaged file
// is kept aside instead of being silently replaced by defaults on the next save. Also: restored settings are typed (1.3-k).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.js';

const { dir, ACEVO_DATA } = isolate('jsonfile');
// a settings.json cut off mid-write (what an in-place write leaves after a crash), and a damaged race.json
const DAMAGED = '{"geminiApiKey": "test-only-key-0123456789", "driverName": "Jan';
fs.writeFileSync(path.join(ACEVO_DATA, 'settings.json'), DAMAGED);
fs.writeFileSync(path.join(ACEVO_DATA, 'race.json'), '[1,2');
// temp files of a write that crashed (another process id) hold the key: removed when the file loads
const STALE = 'settings.json.999999.1.tmp';
fs.writeFileSync(path.join(ACEVO_DATA, STALE), '{"geminiApiKey":"test-only-key-0123456789"}');
const { writeFileAtomic, readJsonSafe, loadJson, fileIssues } = await import('../src/jsonfile.js');
const settings = await import('../src/settings.js');
const race = await import('../src/race.js');

const asideOf = (name) => fs.readdirSync(ACEVO_DATA).filter((n) => n.startsWith(`${name}.unreadable-`));

test('a damaged settings.json is kept aside, not overwritten by the next save', () => {
  assert.equal(settings.get().geminiApiKey, '', 'defaults in use');
  const aside = asideOf('settings.json');
  assert.equal(aside.length, 1);
  assert.equal(fs.readFileSync(path.join(ACEVO_DATA, aside[0]), 'utf8'), DAMAGED, 'what was in it is still there');
  settings.update({ driverName: 'New' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(ACEVO_DATA, 'settings.json'), 'utf8')).driverName, 'New');
  assert.equal(fs.readFileSync(path.join(ACEVO_DATA, aside[0]), 'utf8'), DAMAGED);
  assert.ok(!fs.readdirSync(ACEVO_DATA).some((n) => n.endsWith('.tmp')), 'no temp file left');
});

test('a damaged race.json is kept aside too; saving writes a whole file', () => {
  assert.equal(asideOf('race.json').length, 1);
  assert.deepEqual(race.lists().servers, []);
  race.saveServer({ name: 'x', ip: '1.2.3.4', port: 9600, password: 'p' });
  const saved = JSON.parse(fs.readFileSync(path.join(ACEVO_DATA, 'race.json'), 'utf8'));
  assert.equal(saved.servers[0].ip, '1.2.3.4');
  assert.equal(fs.readFileSync(path.join(ACEVO_DATA, asideOf('race.json')[0]), 'utf8'), '[1,2');
});

test('writeFileAtomic: replaces the whole file; a failed write leaves the old file and no temp file', () => {
  const f = path.join(dir, 'a.json');
  writeFileAtomic(f, '{"v":1}');
  writeFileAtomic(f, '{"v":2}');
  assert.equal(fs.readFileSync(f, 'utf8'), '{"v":2}');
  // the target is a folder: the rename fails like a locked file would
  const blocked = path.join(dir, 'blocked.json');
  fs.mkdirSync(blocked);
  assert.throws(() => writeFileAtomic(blocked, '{"v":3}'));
  assert.ok(fs.statSync(blocked).isDirectory());
  assert.ok(!fs.readdirSync(dir).some((n) => n.endsWith('.tmp')), 'temp file removed after a failure');
  // the folder of the target does not exist
  assert.throws(() => writeFileAtomic(path.join(dir, 'no', 'x.json'), '{}'), /ENOENT/);
});

test('readJsonSafe: missing → default without a log; damaged or the wrong kind → kept aside', () => {
  const logs = [];
  const log = (m) => logs.push(m);
  assert.deepEqual(readJsonSafe(path.join(dir, 'missing.json'), { d: 1 }, { log }), { d: 1 });
  assert.equal(logs.length, 0);
  const arr = path.join(dir, 'arr.json'); fs.writeFileSync(arr, '[1]');
  assert.deepEqual(readJsonSafe(arr, {}, { log }), {});
  assert.ok(!fs.existsSync(arr) && fs.readdirSync(dir).some((n) => n.startsWith('arr.json.unreadable-')));
  const ok = path.join(dir, 'ok.json'); fs.writeFileSync(ok, '﻿{"a":1}');
  assert.deepEqual(readJsonSafe(ok, {}, { log }), { a: 1 }, 'a BOM is tolerated');
  assert.equal(logs.length, 1);
  assert.match(logs[0], /arr\.json is damaged/);
});

test('settings from disk or a restore are typed: wrong kinds get the default, unknown keys are kept', () => {
  const n = settings.normalize({ driverName: 5, port: '9090', boardShare: 'yes', updateCheck: false, hud: [1], boardSteam: 'x', markButton: { button: 1 }, future: { a: 1 }, gamePath: null });
  assert.equal(n.driverName, '');
  assert.equal(n.port, 9090);
  assert.equal(n.boardShare, false);
  assert.equal(n.updateCheck, false);
  assert.equal(n.hud, null);
  assert.equal(n.boardSteam, null);
  assert.deepEqual(n.markButton, { button: 1 });
  assert.deepEqual(n.future, { a: 1 });
  assert.equal(n.gamePath, '');
  assert.equal(settings.normalize({ port: 'abc' }).port, 8080);
});

// ---------------------------------------------------------------- review fixes
test('stale temp files of a crashed write are removed when the file loads; files of this process are kept', () => {
  assert.ok(!fs.existsSync(path.join(ACEVO_DATA, STALE)));
  const x = path.join(dir, 'x.json');
  fs.writeFileSync(path.join(dir, `x.json.${process.pid}.5.tmp`), '{}');
  fs.writeFileSync(path.join(dir, 'x.json.1.5.tmp'), '{}');
  fs.writeFileSync(path.join(dir, 'x.json.bak.tmp'), '{}'); // not one of ours
  loadJson(x, {});
  assert.ok(fs.existsSync(path.join(dir, `x.json.${process.pid}.5.tmp`)), 'a write of this process may be in progress');
  assert.ok(!fs.existsSync(path.join(dir, 'x.json.1.5.tmp')));
  assert.ok(fs.existsSync(path.join(dir, 'x.json.bak.tmp')));
  for (const n of [`x.json.${process.pid}.5.tmp`, 'x.json.bak.tmp']) fs.rmSync(path.join(dir, n));
});

test('a failed settings write changes nothing in memory', () => {
  settings.update({ driverName: 'Before' });
  const real = fs.renameSync;
  fs.renameSync = () => { throw Object.assign(new Error('ENOSPC: no space'), { code: 'ENOSPC' }); };
  try { assert.throws(() => settings.update({ driverName: 'After', hud: { scale: 120 } }), /ENOSPC/); } finally { fs.renameSync = real; }
  assert.equal(settings.get().driverName, 'Before');
  assert.notEqual(settings.hudConfig().scale, 120);
  assert.equal(JSON.parse(fs.readFileSync(path.join(ACEVO_DATA, 'settings.json'), 'utf8')).driverName, 'Before');
});

test('loadJson: a briefly locked file (EBUSY) is read after a retry', () => {
  const f = path.join(dir, 'busy.json'); fs.writeFileSync(f, '{"a":1}');
  const real = fs.readFileSync; let n = 0;
  fs.readFileSync = (file, ...a) => { if (file === f && n++ < 2) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); return real(file, ...a); };
  let r; try { r = loadJson(f, {}, { log: () => {} }); } finally { fs.readFileSync = real; }
  assert.deepEqual(r, { value: { a: 1 }, state: 'ok', canSave: true });
});

test('loadJson: still unreadable, or damaged but cannot be moved aside → not saveable, file untouched', () => {
  const locked = path.join(dir, 'locked.json'); fs.writeFileSync(locked, '{"key":"x"}');
  const real = fs.readFileSync;
  fs.readFileSync = (file, ...a) => { if (file === locked) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return real(file, ...a); };
  let r; try { r = loadJson(locked, { d: 1 }, { log: () => {}, retries: 1 }); } finally { fs.readFileSync = real; }
  assert.deepEqual(r, { value: { d: 1 }, state: 'failed', canSave: false });
  const bad = path.join(dir, 'stuck.json'); fs.writeFileSync(bad, '{oops');
  const realRen = fs.renameSync;
  fs.renameSync = () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
  try { r = loadJson(bad, {}, { log: () => {} }); } finally { fs.renameSync = realRen; }
  assert.equal(r.canSave, false);
  assert.equal(fs.readFileSync(bad, 'utf8'), '{oops');
});

test('race: presets and the last setup reach the page without passwords; the server keeps them', () => {
  race.savePreset('Online', { kind: 'mp', car: null, serverId: 'x', server: { ip: '1.2.3.4', port: 1, password: 'secret-pw' } });
  const l = race.lists();
  assert.ok(!JSON.stringify(l).includes('secret-pw'));
  const p = l.presets.find((x) => x.name === 'Online');
  assert.equal(p.spec.server.password, '');
  assert.equal(p.spec.serverId, 'x', 'an online start still names its saved server');
  assert.equal(race.presetById(p.id).spec.server.password, 'secret-pw');
  assert.equal(l.last, null);
});

// ---------------------------------------------------------------- PL1D: the Settings page names damaged files (OD-PL-5)
test('fileNotices: damaged settings.json and race.json are named with the copy kept, nothing else of them', () => {
  const n = settings.fileNotices();
  const s = n.find((x) => x.file === 'settings.json'), r = n.find((x) => x.file === 'race.json');
  assert.deepEqual({ ...s, at: 0 }, { file: 'settings.json', state: 'aside', damaged: true, keptAs: asideOf('settings.json')[0], at: 0, savesRefused: false });
  assert.equal(r.state, 'aside');
  assert.equal(r.keptAs, asideOf('race.json')[0]);
  assert.equal(n.filter((x) => x.file === 'settings.json').length, 1, 'the copy of this run is not listed again as an earlier one');
  const text = JSON.stringify(n);
  assert.ok(!text.includes(ACEVO_DATA) && !text.includes(dir) && !text.includes(path.sep + path.sep), 'no folder, only names');
  assert.ok(!text.includes('test-only-key') && !text.includes('Jan'), 'nothing from inside the file');
  // other folders (the loadJson tests above use scratch files) are not this install's data
  assert.ok(!n.some((x) => /^(arr|stuck|locked)\.json$/.test(x.file)));
  assert.ok(fileIssues().some((x) => x.file === 'stuck.json' && x.state === 'failed' && x.damaged), 'jsonfile itself records every file');
});

test('fileNotices: a damaged copy from an earlier run is listed until it is deleted; other files are not', () => {
  const old = 'setup-meta.json.unreadable-1700000000000';
  fs.writeFileSync(path.join(ACEVO_DATA, old), '{');
  fs.writeFileSync(path.join(ACEVO_DATA, 'telemetry.db.unreadable-1700000000000'), 'x');
  fs.writeFileSync(path.join(ACEVO_DATA, 'settings.json.unreadable-abc'), 'x');
  const e = settings.fileNotices().filter((x) => x.state === 'earlier');
  assert.deepEqual(e, [{ file: 'setup-meta.json', state: 'earlier', damaged: true, keptAs: old, at: 1700000000000, savesRefused: false }]);
  fs.rmSync(path.join(ACEVO_DATA, old));
  assert.ok(!settings.fileNotices().some((x) => x.state === 'earlier'));
  for (const f of ['telemetry.db.unreadable-1700000000000', 'settings.json.unreadable-abc']) fs.rmSync(path.join(ACEVO_DATA, f));
});

// ---------------------------------------------------------------- PL1D: Dismiss and Delete copy (user decision B)
test('dismiss: hidden for that copy only, kept across a reload of the list; a new copy is shown again', () => {
  const a = 'race.json.unreadable-1700000000001', b = 'race.json.unreadable-1700000000002';
  fs.writeFileSync(path.join(ACEVO_DATA, a), '{');
  settings.dismissNotice(a);
  assert.ok(!settings.fileNotices().some((n) => n.keptAs === a));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ACEVO_DATA, 'notices-dismissed.json'), 'utf8')), { copies: [a] }, 'names only');
  fs.writeFileSync(path.join(ACEVO_DATA, b), '{');
  assert.ok(settings.fileNotices().some((n) => n.keptAs === b), 'a new damaged copy is shown');
  // the copy of this run (state aside) can be dismissed too
  const thisRun = settings.fileNotices().find((n) => n.file === 'settings.json' && n.state === 'aside').keptAs;
  settings.dismissNotice(thisRun);
  assert.ok(!settings.fileNotices().some((n) => n.keptAs === thisRun));
  for (const f of [a, b]) fs.rmSync(path.join(ACEVO_DATA, f));
});

test('delete copy: only a kept copy in data\\ goes; live files, other names, folders and paths are refused', () => {
  const c = 'setup-meta.json.unreadable-1700000000003';
  fs.writeFileSync(path.join(ACEVO_DATA, c), '{');
  settings.dismissNotice(c);
  settings.deleteKeptCopy(c);
  assert.ok(!fs.existsSync(path.join(ACEVO_DATA, c)));
  assert.ok(!JSON.parse(fs.readFileSync(path.join(ACEVO_DATA, 'notices-dismissed.json'), 'utf8')).copies.includes(c), 'its dismissal goes with it');
  assert.throws(() => settings.deleteKeptCopy(c), (e) => e.code === 404);
  const live = fs.readFileSync(path.join(ACEVO_DATA, 'settings.json'), 'utf8');
  fs.writeFileSync(path.join(dir, 'outside.json.unreadable-1'), 'x');
  fs.mkdirSync(path.join(ACEVO_DATA, 'race.json.unreadable-1700000000004'));
  for (const bad of ['settings.json', 'race.json', 'setup-meta.json', '../settings.json', '..\\settings.json', 'settings.json.unreadable-1/../../settings.json',
    path.join(ACEVO_DATA, 'settings.json.unreadable-1'), '..\\race.json.unreadable-1', '../outside.json.unreadable-1', 'notices-dismissed.json', 'telemetry.db', 'race.json.unreadable-1700000000004', '', null, 5, ['x']]) {
    assert.throws(() => settings.deleteKeptCopy(bad), (e) => e.code === 400 || e.code === 404, String(bad));
    assert.throws(() => settings.dismissNotice(bad), (e) => e.code === 400 || e.code === 404, String(bad));
  }
  assert.equal(fs.readFileSync(path.join(ACEVO_DATA, 'settings.json'), 'utf8'), live, 'the live file is untouched');
  assert.ok(fs.existsSync(path.join(dir, 'outside.json.unreadable-1')) && fs.statSync(path.join(ACEVO_DATA, 'race.json.unreadable-1700000000004')).isDirectory());
  fs.rmdirSync(path.join(ACEVO_DATA, 'race.json.unreadable-1700000000004'));
});

test('dismissals are read once and kept in memory; never recorded as a damaged settings file (round 3)', () => {
  const real = fs.readFileSync; let reads = 0;
  fs.readFileSync = (f, ...a) => { if (String(f).endsWith('notices-dismissed.json')) reads++; return real(f, ...a); };
  try { for (let k = 0; k < 3; k++) settings.fileNotices(); } finally { fs.readFileSync = real; }
  assert.equal(reads, 0, 'served from memory after the first read / write');
  fs.writeFileSync(path.join(ACEVO_DATA, 'notices-dismissed.json'), '{broken');
  settings.fileNotices();
  assert.ok(!fileIssues().some((x) => x.file === 'notices-dismissed.json'), 'not a file issue');
  assert.ok(!settings.fileNotices().some((n) => n.file === 'notices-dismissed.json'));
  assert.ok(fs.existsSync(path.join(ACEVO_DATA, 'notices-dismissed.json')), 'not moved aside either');
});

test('race: an online order needs an address and port; the car is optional', () => {
  assert.throws(() => race.buildOrder({ kind: 'mp', server: { ip: '192.0.2.7' } }), /address and port/);
  const o = race.buildOrder({ kind: 'mp', server: { ip: ' 192.0.2.7 ', port: '9700', password: 'x' } });
  assert.deepEqual([o.kind, o.server, o.car], ['mp', { ip: '192.0.2.7', port: 9700, password: 'x' }, undefined]);
  assert.ok(!o.summary.includes('x'), 'no password in the text shown while it starts');
});
