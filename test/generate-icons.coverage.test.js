// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/generate-icons.js: it draws every icon of the app from
// build/icon-source.svg with the real canvas. Nothing is written to build/ (the
// writes are told to the test), and each branch runs on every computer: the
// script is told its platform, with a stub of iconutil for the macOS one.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { runScript } = require('../testing/script-runner');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'generate-icons.js');
const names = (writes) => writes.map((w) => path.relative(path.join(__dirname, '..', 'build'), w.file));
/** The platform the script reads, and only the script: the canvas it loads needs the real one. */
const platformAs = (name) => `
const real = process.platform;
Object.defineProperty(process, 'platform', { get() { return new Error().stack.includes('generate-icons.js') ? '${name}' : real; } });
`;
const SIZES = [16, 32, 48, 64, 128, 256, 512].map((n) => `${n}x${n}.png`);

test('the icons are drawn for the window, macOS, Windows, Linux and the test package', () => {
  const run = runScript({ script: SCRIPT, preload: platformAs('linux') });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(names(run.writes), [
    'icon.png', 'icon.icns', 'icon.ico',
    ...SIZES.map((s) => path.join('icons', s)),
    'icon-test.png',
    ...SIZES.map((s) => path.join('icons-test', s)),
  ]);
  assert.ok(run.writes.every((w) => w.bytes > 100));
  assert.deepEqual(run.writes[0].head, [0x89, 0x50, 0x4e, 0x47]);
  assert.match(run.stdout, /Created .*icon\.png\nCreated .*icon\.icns \(with the macOS margin\)\nCreated .*icon\.ico \(\d+ bytes\)\n/);
  assert.match(run.stdout, /Icon generation complete\.\n$/);
});

test('on a Mac the .icns is made by iconutil from an iconset of ten pictures', () => {
  const run = runScript({
    script: SCRIPT,
    preload: `${platformAs('darwin')}
const cp = require('node:child_process');
const fs = require('node:fs');
fs.mkdtempSync = (prefix) => prefix + 'fake';
cp.execSync = (command) => { process.stdout.write('EXEC ' + command + '\\n'); };
`,
  });
  assert.equal(run.status, 0, run.stderr);
  const iconset = run.writes.filter((w) => w.file.includes('icon.iconset'));
  assert.deepEqual(iconset.map((w) => path.basename(w.file)), [16, 32, 128, 256, 512].flatMap((n) => [`icon_${n}x${n}.png`, `icon_${n}x${n}@2x.png`]));
  assert.match(run.stdout, /EXEC iconutil -c icns ".*axiboard-icon-fake\/icon\.iconset" -o ".*build[\\/]icon\.icns"\n/);
  assert.equal(names(run.writes).includes('icon.icns'), false);
});

test('when png2icons gives no .icns or .ico, those two files are left out', () => {
  const run = runScript({
    script: SCRIPT,
    preload: `${platformAs('linux')}
const Module = require('node:module');
const load = Module._load;
Module._load = function (request, ...rest) {
  const loaded = load.call(this, request, ...rest);
  return request === 'png2icons' ? { ...loaded, createICNS: () => null, createICO: () => null } : loaded;
};
`,
  });
  assert.equal(run.status, 0, run.stderr);
  const written = names(run.writes);
  assert.equal(written.includes('icon.icns'), false);
  assert.equal(written.includes('icon.ico'), false);
  assert.equal(written.includes('icon.png'), true);
  assert.doesNotMatch(run.stdout, /icon\.ico \(/);
});

test('a source whose background changed stops the test package\'s icon, with the reason', () => {
  const run = runScript({
    script: SCRIPT,
    preload: `${platformAs('linux')}
const fs = require('node:fs');
const read = fs.readFileSync;
fs.readFileSync = (file, ...rest) => {
  const text = read.call(fs, file, ...rest);
  return String(file).endsWith('icon-source.svg') ? String(text).replace(/stop-color="#2a2a52"/, 'stop-color="#000000"') : text;
};
`,
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /icon-source\.svg: its background changed, update BACKGROUND and LIGHT in scripts\/generate-icons\.js/);
  assert.equal(names(run.writes).includes('icon-test.png'), false);
});
