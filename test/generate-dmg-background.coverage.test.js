// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/generate-dmg-background.js: it draws the two backgrounds of the DMG
// window (1x and 2x) with the real canvas; their files are not written here.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { runScript } = require('../testing/script-runner');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'generate-dmg-background.js');
const PNG = [0x89, 0x50, 0x4e, 0x47];

test('the 1x and the 2x background are drawn as png files in build/', () => {
  const run = runScript({ script: SCRIPT });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.writes.length, 2);
  const [one, two] = run.writes;
  assert.equal(path.basename(one.file), 'dmg-background.png');
  assert.equal(path.basename(two.file), 'dmg-background@2x.png');
  assert.equal(path.basename(path.dirname(one.file)), 'build');
  assert.ok(two.bytes > one.bytes);
  const said = run.stdout.trim().split('\n');
  assert.match(said[0], /^Created .*dmg-background\.png \(\d+ bytes\)$/);
  assert.match(said[1], /^Created .*dmg-background@2x\.png \(\d+ bytes\)$/);
  assert.deepEqual([one.head, two.head], [PNG, PNG]);
});
