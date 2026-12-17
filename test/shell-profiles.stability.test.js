// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell-profiles.ts: the shells are found again without stopping the app for
// `wsl.exe`, which can take seconds on Windows; what the app reads at once
// (getShellProfiles) is the list that was found last.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');

const file = srcPaths.file('shell-profiles');

/** A copy of the module loaded as if the process ran on `platform`. */
function load(platform) {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  delete require.cache[file];
  try {
    return require(file);
  } finally {
    Object.defineProperty(process, 'platform', real);
  }
}

/** Only the files in `present` exist; /etc/shells lists `shells`. */
function fakeFiles(t, present, shells = '') {
  const exists = new Set(present);
  t.mock.method(fs, 'existsSync', (p) => exists.has(p));
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (p, ...rest) => (p === '/etc/shells' ? shells : read(p, ...rest)));
}

const CMD = 'C:\\WINDOWS\\system32\\cmd.exe';
const WSL = require('node:path').join('C:\\WINDOWS', 'System32', 'wsl.exe');

test('on Windows the distributions of WSL are asked for in the background, and the profiles are those of the sync discovery', async (t) => {
  fakeFiles(t, [CMD]);
  const asked = [];
  t.mock.method(childProcess, 'execFile', (program, args, options, callback) => {
    asked.push({ program, args, options });
    setImmediate(() => callback(null, 'Ubuntu\r\nDebian\r\n'));
  });
  t.mock.method(childProcess, 'execSync', () => assert.fail('the app was stopped for wsl.exe'));
  const saved = process.env.SystemRoot;
  delete process.env.SystemRoot;
  t.after(() => { if (saved !== undefined) process.env.SystemRoot = saved; });
  const shells = load('win32');
  const profiles = await shells.discoverShellProfilesAsync();
  assert.deepEqual(profiles.map((profile) => profile.id), ['cmd', 'wsl:Ubuntu', 'wsl:Debian']);
  assert.deepEqual(asked, [{ program: WSL, args: ['--list', '--quiet'], options: { timeout: 5000, encoding: 'utf8' } }]);
});

test('on Windows a WSL that is not there, or does not answer, has no distributions, and the other shells stay', async (t) => {
  fakeFiles(t, [CMD]);
  const programs = [];
  t.mock.method(childProcess, 'execFile', (program, args, options, callback) => {
    programs.push(program);
    callback(new Error('wsl.exe: not found'));
  });
  const saved = process.env.SystemRoot;
  process.env.SystemRoot = 'D:\\Windows';
  t.after(() => { if (saved === undefined) delete process.env.SystemRoot; else process.env.SystemRoot = saved; });
  const shells = load('win32');
  assert.deepEqual((await shells.discoverShellProfilesAsync()).map((profile) => profile.id), ['cmd']);
  assert.deepEqual(programs, [require('node:path').join('D:\\Windows', 'System32', 'wsl.exe')], 'the System32 of this Windows');
});

test('elsewhere nothing is run for it: the profiles are those of /etc/shells', async (t) => {
  fakeFiles(t, ['/bin/sh'], '/bin/sh\n');
  t.mock.method(childProcess, 'execFile', () => assert.fail('nothing is run on Linux'));
  const shells = load('linux');
  assert.deepEqual((await shells.discoverShellProfilesAsync()).map((profile) => profile.id), ['sh']);
});

test('the refresh keeps its list for the callers that cannot wait, and two together make one discovery', async (t) => {
  fakeFiles(t, [CMD]);
  let runs = 0;
  let distros = 'Ubuntu\r\n';
  t.mock.method(childProcess, 'execFile', (program, args, options, callback) => {
    runs++;
    setImmediate(() => callback(null, distros));
  });
  t.mock.method(childProcess, 'execSync', () => '');
  const shells = load('win32');
  assert.deepEqual(shells.getShellProfiles().map((profile) => profile.id), ['cmd'], 'the first look at the start has no wait but the one it always had');
  const [first, second] = await Promise.all([shells.refreshShellProfiles(), shells.refreshShellProfiles()]);
  assert.equal(runs, 1);
  assert.equal(first, second);
  assert.deepEqual(shells.getShellProfiles().map((profile) => profile.id), ['cmd', 'wsl:Ubuntu']);
  distros = 'Ubuntu\r\nDebian\r\n';
  await shells.refreshShellProfiles();
  assert.equal(runs, 2, 'asked again later: the list is made again');
  assert.deepEqual(shells.getShellProfiles().map((profile) => profile.id), ['cmd', 'wsl:Ubuntu', 'wsl:Debian']);
});
