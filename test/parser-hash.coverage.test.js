// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/gen-parser-hash.mjs as a command: it writes the hash file, or with
// --check compares it and says when it is stale.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'gen-parser-hash.mjs');
const load = () => Promise.resolve(require('../scripts/gen-parser-hash.mjs'));

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parser-hash-'));
  return { dir, file: path.join(dir, 'hashes.json'), done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('without --check the file is written with the text, and the path is said', async () => {
  const { main } = await load();
  const { file, done } = scratch();
  try {
    const said = [];
    assert.equal(main([], { hashFile: file, text: '{"a":1}\n', log: (line) => said.push(line) }), 0);
    assert.equal(fs.readFileSync(file, 'utf8'), '{"a":1}\n');
    assert.deepEqual(said, [`Wrote ${file}`]);
  } finally {
    done();
  }
});

test('--check passes on the same text, and fails on another or on no file, writing nothing', async () => {
  const { main } = await load();
  const { file, done } = scratch();
  try {
    const said = [];
    const options = { hashFile: file, text: '{"a":1}\n', error: (line) => said.push(line) };
    assert.equal(main(['--check'], options), 1);
    assert.equal(fs.existsSync(file), false);
    fs.writeFileSync(file, '{"a":2}\n');
    assert.equal(main(['--check'], options), 1);
    assert.equal(fs.readFileSync(file, 'utf8'), '{"a":2}\n');
    fs.writeFileSync(file, '{"a":1}\n');
    assert.equal(main(['--check'], options), 0);
    assert.deepEqual(said, Array(2).fill('parser-hash.generated.json is stale: run node scripts/gen-parser-hash.mjs'));
  } finally {
    done();
  }
});

test('run as a command, --check passes while the checked-in file follows the sources', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--check'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
});
