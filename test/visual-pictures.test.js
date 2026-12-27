// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every screen the release compares with a picture (e2e/visual.spec.ts) has one, and no picture is left of a screen
// that is not compared any more.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PICTURES } = require('../e2e/visual-pictures.ts');

const SNAPSHOTS = path.join(__dirname, '..', 'e2e', 'visual.spec.ts-snapshots');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// The pictures are made on the release's Linux runner, and Playwright ends their names with its platform.
const expected = PICTURES.map((name) => `${name}-linux.png`).toSorted();

test('each compared screen has its picture, and each picture its screen', () => {
  assert.deepEqual(fs.readdirSync(SNAPSHOTS).toSorted(), expected);
});

test('the pictures are PNGs of the size the screens are compared at', () => {
  for (const file of expected) {
    const picture = fs.readFileSync(path.join(SNAPSHOTS, file));
    assert.deepEqual(picture.subarray(0, 8), PNG, file);
    assert.deepEqual([picture.readUInt32BE(16), picture.readUInt32BE(20)], [1280, 800], file);
  }
});
