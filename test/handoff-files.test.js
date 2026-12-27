// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The copies of the conversations in the data folder (src/main/handoff/files.ts).
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { createHandoffFiles } = require(paths.file('src/main/handoff/files'));

let data;
beforeEach(() => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-files-'));
});
afterEach(() => {
  fs.rmSync(data, { recursive: true, force: true });
});

const names = () => fs.readdirSync(path.join(data, 'handoffs')).sort();

test('a copy is written in the data folder, for the user alone, and written again', () => {
  const files = createHandoffFiles(data);
  const file = files.write('s-1', 'one');
  assert.equal(file, path.join(data, 'handoffs', 's-1.md'));
  assert.equal(files.pathOf('s-1'), file);
  files.write('s-1', 'two');
  assert.equal(fs.readFileSync(file, 'utf8'), 'two');
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
  }
});

test('an id that could lead out of the folder names no file', () => {
  const files = createHandoffFiles(data);
  for (const id of ['../x', 'a/b', '..', '', 'a.b']) {
    assert.equal(files.pathOf(id), null, id);
    assert.throws(() => files.write(id, 'x'), /Not a session id/);
  }
  fs.writeFileSync(path.join(data, 'keep.md'), 'x');
  files.remove(['../keep']);
  assert.ok(fs.existsSync(path.join(data, 'keep.md')));
});

test('copies go when they are asked to, or are old', () => {
  const files = createHandoffFiles(data);
  files.removeOlderThan(1000, 0); // no folder yet
  for (const id of ['old', 'new', 'gone']) files.write(id, id);
  files.remove(['gone', 'never']);
  assert.deepEqual(names(), ['new.md', 'old.md']);
  const day = 24 * 60 * 60;
  fs.utimesSync(files.pathOf('old'), 10 * day, 10 * day);
  fs.utimesSync(files.pathOf('new'), 50 * day, 50 * day);
  files.removeOlderThan(30 * day * 1000, 60 * day * 1000);
  assert.deepEqual(names(), ['new.md']);
});

test('a copy that cannot be removed is logged, and the others still go', (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const files = createHandoffFiles(data);
  files.write('s2', 'x');
  fs.mkdirSync(files.pathOf('s1'));
  files.remove(['s1', 's2']);
  assert.deepEqual(names(), ['s1.md']);
  assert.equal(logged.mock.callCount(), 1);
});
