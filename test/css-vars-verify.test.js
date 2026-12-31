// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The converted sheets (scripts/css-vars): palette.css gives back each
// literal colour as written, every app theme paints the variables as
// createRecolor paints the literals, and the converter would write nothing new.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { importFile } = require('./helpers/import-file');

const SCRIPTS = path.join(__dirname, '..', 'scripts', 'css-vars');

test('every theme paints the converted sheets as it paints the sheets as written', async () => {
  const { verify } = await importFile(path.join(SCRIPTS, 'verify.mjs'));
  assert.deepEqual(verify(), []);
});

test('the converted sheets, palette.css and the manifest are what the converter writes', () => {
  const run = spawnSync(process.execPath, [path.join(SCRIPTS, 'convert.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
});
