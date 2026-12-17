// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell-profiles.ts: the shells are found again without stopping the app for
// `wsl.exe`, which can take seconds on Windows; what the app reads at once
// (getShellProfiles) is the list that was found last. A wsl.exe that fails does
// not take the distributions away, no console window opens for it, and the list
// is made in the background as the module loads.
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
  await shells.refreshShellProfiles();
  asked.length = 0;
  const profiles = await shells.discoverShellProfilesAsync();
  assert.deepEqual(profiles.map((profile) => profile.id), ['cmd', 'wsl:Ubuntu', 'wsl:Debian']);
  assert.deepEqual(asked, [{ program: WSL, args: ['--list', '--quiet'], options: { timeout: 5000, encoding: 'utf8', windowsHide: true } }]);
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
  await shells.refreshShellProfiles();
  programs.length = 0;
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
  assert.equal(runs, 1, 'the first listing starts as the module loads');
  await shells.refreshShellProfiles();
  runs = 0;
  const [first, second] = await Promise.all([shells.refreshShellProfiles(), shells.refreshShellProfiles()]);
  assert.equal(runs, 1);
  assert.equal(first, second);
  assert.deepEqual(shells.getShellProfiles().map((profile) => profile.id), ['cmd', 'wsl:Ubuntu']);
  distros = 'Ubuntu\r\nDebian\r\n';
  await shells.refreshShellProfiles();
  assert.equal(runs, 2, 'asked again later: the list is made again');
  assert.deepEqual(shells.getShellProfiles().map((profile) => profile.id), ['cmd', 'wsl:Ubuntu', 'wsl:Debian']);
});

test('the first look that cannot wait has the list that was made as the module loaded, and runs no wsl.exe itself', async (t) => {
  fakeFiles(t, [CMD]);
  t.mock.method(childProcess, 'execFile', (program, args, options, callback) => setImmediate(() => callback(null, 'Ubuntu\r\n')));
  t.mock.method(childProcess, 'execSync', () => assert.fail('the app was stopped for wsl.exe'));
  const shells = load('win32');
  await shells.refreshShellProfiles();
  assert.deepEqual(shells.getShellProfiles().map((profile) => profile.id), ['cmd', 'wsl:Ubuntu']);
});

test('a listing that cannot be made as the module loads is said, and the app goes on', async (t) => {
  fakeFiles(t, [CMD]);
  t.mock.method(childProcess, 'execFile', () => { throw new Error('spawn UNKNOWN'); });
  const warned = [];
  t.mock.method(console, 'warn', (...args) => warned.push(args));
  const shells = load('win32');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(warned, [['[shell-profiles] could not list the shells', 'spawn UNKNOWN']]);
  t.mock.method(childProcess, 'execSync', () => '');
  assert.deepEqual(shells.getShellProfiles().map((profile) => profile.id), ['cmd']);
});

test('nothing is listed as the module loads where there is no wsl.exe to ask', async (t) => {
  fakeFiles(t, ['/bin/sh'], '/bin/sh\n');
  t.mock.method(childProcess, 'execFile', () => assert.fail('nothing is run on Linux'));
  load('linux');
  await new Promise((resolve) => setImmediate(resolve));
});

test('a wsl.exe that fails or does not answer once leaves the distributions the list had, and an answer without any takes them away', async (t) => {
  fakeFiles(t, [CMD]);
  let answer = (callback) => callback(null, 'Ubuntu\r\nDebian\r\n');
  t.mock.method(childProcess, 'execFile', (program, args, options, callback) => setImmediate(() => answer(callback)));
  const shells = load('win32');
  const ids = async () => (await shells.refreshShellProfiles()).map((profile) => profile.id);
  assert.deepEqual(await ids(), ['cmd', 'wsl:Ubuntu', 'wsl:Debian']);
  answer = (callback) => callback(Object.assign(new Error('Command failed'), { code: 1 }));
  assert.deepEqual(await ids(), ['cmd', 'wsl:Ubuntu', 'wsl:Debian'], 'wsl.exe failed');
  answer = (callback) => callback(Object.assign(new Error('timed out'), { killed: true, signal: 'SIGTERM' }));
  assert.deepEqual(await ids(), ['cmd', 'wsl:Ubuntu', 'wsl:Debian'], 'wsl.exe did not answer in time');
  assert.deepEqual(shells.getShellProfiles().map((profile) => profile.id), ['cmd', 'wsl:Ubuntu', 'wsl:Debian'], 'what the callers that cannot wait read');
  answer = (callback) => callback(null, 'Ubuntu\r\n');
  assert.deepEqual(await ids(), ['cmd', 'wsl:Ubuntu'], 'wsl.exe answered with fewer');
  answer = (callback) => callback(null, '');
  assert.deepEqual(await ids(), ['cmd'], 'wsl.exe answered with none');
  answer = (callback) => callback(new Error('not installed'));
  assert.deepEqual(await ids(), ['cmd'], 'a failure with nothing known has nothing to keep');
});

test('the wsl.exe of the first look that cannot wait opens no console window either', (t) => {
  fakeFiles(t, [CMD]);
  t.mock.method(childProcess, 'execFile', (program, args, options, callback) => setImmediate(() => callback(null, '')));
  const asked = [];
  t.mock.method(childProcess, 'execSync', (command, options) => { asked.push({ command, options }); return 'Ubuntu\r\n'; });
  const shells = load('win32');
  assert.deepEqual(shells.getShellProfiles().map((profile) => profile.id), ['cmd', 'wsl:Ubuntu']);
  assert.deepEqual(asked, [{ command: 'wsl.exe --list --quiet', options: { timeout: 5000, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true } }]);
});
