// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/gen-parser-hash.mjs as a command, always run as a child (one form of
// the file, so every line counts): it writes the hash file, or with --check
// compares it and says when it is stale. The write is kept off the disk.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { runScript } = require('../testing/script-runner');

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'gen-parser-hash.mjs');
const HASH_FILE = path.join(ROOT, 'src', 'main', 'harnesses', 'commands', 'parser-hash.generated.json');
const STALE_MESSAGE = 'parser-hash.generated.json is stale: run node scripts/gen-parser-hash.mjs\n';

/** A preload that shows the hash file as `shown` (null: it does not exist), for the check. */
const showing = (shown) => `
const fs = require('node:fs');
const isHashFile = (file) => String(file).endsWith('parser-hash.generated.json');
const exists = fs.existsSync;
const read = fs.readFileSync;
fs.existsSync = (file) => (isHashFile(file) ? ${shown !== null} : exists(file));
fs.readFileSync = (file, ...rest) => (isHashFile(file) ? ${JSON.stringify(shown)} : read.call(fs, file, ...rest));
require('node:module').syncBuiltinESMExports();
`;

test('without --check the file is written with the hash of every CLI, and the path is said', () => {
  const run = runScript({ script: SCRIPT });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.writes.length, 1);
  assert.equal(run.writes[0].file, HASH_FILE);
  const hashes = JSON.parse(run.writes[0].text);
  assert.deepEqual(Object.keys(hashes), ['claude', 'codex', 'opencode']);
  assert.ok(Object.values(hashes).every((hash) => /^[0-9a-f]{64}$/.test(hash)));
  assert.equal(run.writes[0].text, `${JSON.stringify(hashes, null, 2)}\n`);
  assert.equal(run.stdout, `Wrote ${HASH_FILE}\n`);
  // The file in the repository is what it would write: the parsers have not moved.
  assert.equal(run.writes[0].text, fs.readFileSync(HASH_FILE, 'utf8'));
});

test('--check passes in silence while the file is what the sources give', () => {
  const run = runScript({ script: SCRIPT, args: ['--check'] });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, '');
  assert.equal(run.stderr, '');
  assert.deepEqual(run.writes, []);
});

test('--check fails when the file differs, or is not there, and writes nothing', () => {
  for (const shown of ['{}\n', null]) {
    const run = runScript({ script: SCRIPT, args: ['--check'], preload: showing(shown) });
    assert.equal(run.status, 1);
    assert.equal(run.stderr, STALE_MESSAGE);
    assert.equal(run.stdout, '');
    assert.deepEqual(run.writes, []);
  }
});
