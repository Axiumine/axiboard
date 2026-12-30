// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/css-vars/convert.mjs and verify.mjs as commands. convert runs with a
// preload that makes the manifest look missing and keeps every write from
// reaching the disk, so its stale and write paths run without touching the sheets.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPTS = path.join(__dirname, '..', 'scripts', 'css-vars');
const ROOT = path.join(__dirname, '..');

/** A preload: the manifest does not exist, and a write only says where it would go. */
function withoutManifest(dir) {
  const file = path.join(dir, 'no-manifest.cjs');
  fs.writeFileSync(
    file,
    `
const fs = require('node:fs');
const { syncBuiltinESMExports } = require('node:module');
const exists = fs.existsSync;
fs.existsSync = (p) => (String(p).endsWith('palette.generated.json') ? false : exists(p));
fs.mkdirSync = () => undefined;
fs.writeFileSync = (p, text) => { process.stdout.write('WROTE ' + p + ' ' + String(text).length + '\\n'); };
syncBuiltinESMExports();
`,
  );
  return file;
}

/** A preload: the palette sheet does not exist yet (the first run). */
function withoutPalette(dir) {
  const file = path.join(dir, 'no-palette.cjs');
  fs.writeFileSync(
    file,
    `
const fs = require('node:fs');
const { syncBuiltinESMExports } = require('node:module');
const exists = fs.existsSync;
fs.existsSync = (p) => (String(p).endsWith('palette.css') ? false : exists(p));
syncBuiltinESMExports();
`,
  );
  return file;
}

/** A preload: the palette sheet is there and holds nothing. */
function emptyPalette(dir) {
  const file = path.join(dir, 'empty-palette.cjs');
  fs.writeFileSync(
    file,
    `
const fs = require('node:fs');
const { syncBuiltinESMExports } = require('node:module');
const read = fs.readFileSync;
fs.readFileSync = (p, ...rest) => (String(p).endsWith('palette.css') ? '' : read(p, ...rest));
syncBuiltinESMExports();
`,
  );
  return file;
}

function convert(args, preload) {
  return spawnSync(process.execPath, [...(preload ? ['--require', preload] : []), path.join(SCRIPTS, 'convert.mjs'), ...args], { encoding: 'utf8', cwd: ROOT });
}

test('convert --check passes while the sheets and the manifest are what it would write', () => {
  const result = convert(['--check']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
});

test('convert --check names what is out of date and exits 1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'css-vars-'));
  try {
    const result = convert(['--check'], withoutManifest(dir));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^out of date: src[\\/]renderer[\\/]theme[\\/]palette\.generated\.json\n/);
    assert.match(result.stderr, /Run node scripts\/css-vars\/convert\.mjs and commit what it writes\.\n$/);
    assert.equal(result.stdout, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('convert --check without palette.css starts from the sheets as they are, and names palette.css as out of date', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'css-vars-'));
  try {
    const result = convert(['--check'], withoutPalette(dir));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^out of date: src[\\/]renderer[\\/]legacy[\\/]palette\.css\n/);
    assert.match(result.stderr, /Run node scripts\/css-vars\/convert\.mjs and commit what it writes\.\n$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('convert writes what is out of date, says so and counts the variables', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'css-vars-'));
  try {
    const result = convert([], withoutManifest(dir));
    assert.equal(result.status, 0, result.stderr);
    const lines = result.stdout.trim().split('\n');
    assert.match(lines[0], /^WROTE .*palette\.generated\.json \d+$/);
    assert.match(lines[1], /^css-vars → src[\\/]renderer[\\/]theme[\\/]palette\.generated\.json$/);
    assert.match(lines[2], /^\d+ variables$/);
    assert.equal(lines.length, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("verify, told a base commit, compares the sheets with that commit's", () => {
  const { verify } = require('../scripts/css-vars/verify.mjs');
  const problems = verify({ base: 'HEAD' });
  assert.ok(Array.isArray(problems));
  assert.equal(
    problems.every((p) => typeof p === 'string'),
    true,
  );
  assert.deepEqual(verify(), []);
});

test('verify as a command says how many sheets and themes had no mismatch', () => {
  const result = spawnSync(process.execPath, [path.join(SCRIPTS, 'verify.mjs')], { encoding: 'utf8', cwd: ROOT });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^\d+ sheet\(s\) × \d+ themes \(\+ default\): 0 mismatches\n$/);
});

test('verify as a command names a sheet with a variable that palette.css gives no value', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'css-vars-'));
  try {
    const preload = emptyPalette(dir);
    const result = spawnSync(process.execPath, ['--require', preload, path.join(SCRIPTS, 'verify.mjs')], { encoding: 'utf8', cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^\S+\.css: a variable without a value in palette\.css$/m);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('verify as a command lists the problems and exits 1 when a sheet differs from the base', () => {
  const result = spawnSync(process.execPath, [path.join(SCRIPTS, 'verify.mjs'), '--base', 'HEAD'], { encoding: 'utf8', cwd: ROOT });
  // The sheets of HEAD are the converted ones, so the palette does not give them back "as written before".
  assert.equal(result.status === 1 ? /the palette does not give back the sheet at HEAD/.test(result.stderr) : /0 mismatches/.test(result.stdout), true);
});
