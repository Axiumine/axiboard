// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/build-genui-guide.mjs as a command: the check that fails on a stale
// file, and the write. A preload makes the generated file look old and keeps
// the write off the disk, so the committed file stays as it is.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'build-genui-guide.mjs');

/** Runs the script with the generated file read as `current` (null: missing); a write is only reported. */
function run(args, { current }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genui-cov-'));
  try {
    const preload = path.join(dir, 'file.cjs');
    fs.writeFileSync(preload, `
const fs = require('node:fs');
const { syncBuiltinESMExports } = require('node:module');
const isGuide = (file) => String(file).endsWith('genui-guide.generated.json');
const exists = fs.existsSync;
const read = fs.readFileSync;
fs.existsSync = (file) => (isGuide(file) ? ${current === null ? 'false' : 'true'} : exists(file));
fs.readFileSync = (file, ...rest) => (isGuide(file) ? ${JSON.stringify(current)} : read(file, ...rest));
fs.writeFileSync = (file, text) => { process.stdout.write('WROTE ' + require('node:path').basename(String(file)) + ' ' + String(text).length + '\\n'); };
syncBuiltinESMExports();
`);
    return spawnSync(process.execPath, ['--require', preload, SCRIPT, ...args], { encoding: 'utf8', cwd: ROOT });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('--check on a file that is missing or old says to run the build, and exits 1', () => {
  for (const current of [null, '{}\n']) {
    const result = run(['--check'], { current });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /genui-guide\.generated\.json is not what the installed @openuidev packages make: run npm run build-genui-guide/);
    assert.equal(result.stdout, '');
  }
});

test('without --check an old file is written again, and the size of the guide is said', () => {
  const result = run([], { current: '{}\n' });
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trim().split('\n');
  assert.match(lines[0], /^WROTE genui-guide\.generated\.json \d+$/);
  assert.match(lines[1], /^Wrote .*genui-guide\.generated\.json: guide of \d+ characters$/);
});

test('without --check the file is not written when it is what the packages make', () => {
  const real = fs.readFileSync(path.join(ROOT, 'src', 'main', 'genui-guide.generated.json'), 'utf8');
  const result = run([], { current: real });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.includes('WROTE'), false);
  assert.match(result.stdout, /^Wrote .*: guide of \d+ characters\n$/);
});
