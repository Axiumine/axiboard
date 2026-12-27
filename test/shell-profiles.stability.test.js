// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell-profiles.ts: the shells are found again without stopping the app for
// `wsl.exe`, which can take seconds on Windows; what the app reads at once
// (getShellProfiles) is the list that was found last. A wsl.exe that fails does
// not take the distributions away, no console window opens for it, and the list
// is made in the background as the module loads. The app is never stopped for
// wsl.exe: a WSL profile is started from its id alone, and what can wait for
// the list (a page, the check of a saved value) waits for it.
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

test('on Windows the distributions of WSL are asked for in the background, after the shells of Windows', async (t) => {
  fakeFiles(t, [CMD]);
  const asked = [];
  t.mock.method(childProcess, 'execFile', (program, args, options, callback) => {
    asked.push({ program, args, options });
    setImmediate(() => callback(null, 'Ubuntu\r\nDebian\r\n'));
  });
  t.mock.method(childProcess, 'execSync', () => assert.fail('the app was stopped for wsl.exe'));
  const saved = process.env.SystemRoot;
  delete process.env.SystemRoot;
  t.after(() => {
    if (saved !== undefined) process.env.SystemRoot = saved;
  });
  const shells = load('win32');
  await shells.refreshShellProfiles();
  asked.length = 0;
  const profiles = await shells.discoverShellProfilesAsync();
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    ['cmd', 'wsl:Ubuntu', 'wsl:Debian'],
  );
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
  t.after(() => {
    if (saved === undefined) delete process.env.SystemRoot;
    else process.env.SystemRoot = saved;
  });
  const shells = load('win32');
  await shells.refreshShellProfiles();
  programs.length = 0;
  assert.deepEqual(
    (await shells.discoverShellProfilesAsync()).map((profile) => profile.id),
    ['cmd'],
  );
  assert.deepEqual(programs, [require('node:path').join('D:\\Windows', 'System32', 'wsl.exe')], 'the System32 of this Windows');
});

test('elsewhere nothing is run for it: the profiles are those of /etc/shells', async (t) => {
  fakeFiles(t, ['/bin/sh'], '/bin/sh\n');
  t.mock.method(childProcess, 'execFile', () => assert.fail('nothing is run on Linux'));
  const shells = load('linux');
  assert.deepEqual(
    (await shells.discoverShellProfilesAsync()).map((profile) => profile.id),
    ['sh'],
  );
});

test('the refresh keeps its list for the callers that cannot wait, and two together make one discovery', async (t) => {
  fakeFiles(t, [CMD]);
  let runs = 0;
  let distros = 'Ubuntu\r\n';
  t.mock.method(childProcess, 'execFile', (program, args, options, callback) => {
    runs++;
    setImmediate(() => callback(null, distros));
  });
  const shells = load('win32');
  assert.equal(runs, 1, 'the first listing starts as the module loads');
  await shells.refreshShellProfiles();
  runs = 0;
  const [first, second] = await Promise.all([shells.refreshShellProfiles(), shells.refreshShellProfiles()]);
  assert.equal(runs, 1);
  assert.equal(first, second);
  assert.deepEqual(
    shells.getShellProfiles().map((profile) => profile.id),
    ['cmd', 'wsl:Ubuntu'],
  );
  distros = 'Ubuntu\r\nDebian\r\n';
  await shells.refreshShellProfiles();
  assert.equal(runs, 2, 'asked again later: the list is made again');
  assert.deepEqual(
    shells.getShellProfiles().map((profile) => profile.id),
    ['cmd', 'wsl:Ubuntu', 'wsl:Debian'],
  );
});

test('the first look that cannot wait has the list that was made as the module loaded, and runs no wsl.exe itself', async (t) => {
  fakeFiles(t, [CMD]);
  t.mock.method(childProcess, 'execFile', (program, args, options, callback) => setImmediate(() => callback(null, 'Ubuntu\r\n')));
  t.mock.method(childProcess, 'execSync', () => assert.fail('the app was stopped for wsl.exe'));
  const shells = load('win32');
  await shells.refreshShellProfiles();
  assert.deepEqual(
    shells.getShellProfiles().map((profile) => profile.id),
    ['cmd', 'wsl:Ubuntu'],
  );
});

test('a listing that cannot be made as the module loads is said, and the app goes on', async (t) => {
  fakeFiles(t, [CMD]);
  t.mock.method(childProcess, 'execFile', () => {
    throw new Error('spawn UNKNOWN');
  });
  const warned = [];
  t.mock.method(console, 'warn', (...args) => warned.push(args));
  const shells = load('win32');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(warned, [['[shell-profiles] could not list the shells', 'spawn UNKNOWN']]);
  assert.deepEqual(
    shells.getShellProfiles().map((profile) => profile.id),
    ['cmd'],
  );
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
  assert.deepEqual(
    shells.getShellProfiles().map((profile) => profile.id),
    ['cmd', 'wsl:Ubuntu', 'wsl:Debian'],
    'what the callers that cannot wait read',
  );
  answer = (callback) => callback(null, 'Ubuntu\r\n');
  assert.deepEqual(await ids(), ['cmd', 'wsl:Ubuntu'], 'wsl.exe answered with fewer');
  answer = (callback) => callback(null, '');
  assert.deepEqual(await ids(), ['cmd'], 'wsl.exe answered with none');
  answer = (callback) => callback(new Error('not installed'));
  assert.deepEqual(await ids(), ['cmd'], 'a failure with nothing known has nothing to keep');
});

/** A wsl.exe that answers when the test says so; `asked` holds the answers that are still owed. */
function heldWsl(t) {
  const asked = [];
  const stopped = []; // counted, not thrown: a failing wsl.exe is caught
  t.mock.method(childProcess, 'execFile', (program, args, options, callback) => asked.push(callback));
  t.mock.method(childProcess, 'execSync', (command) => {
    stopped.push(command);
    return '';
  });
  return { asked, stopped, answer: (out) => asked.at(-1)(null, out), fail: () => asked.at(-1)(new Error('timed out')) };
}

const ids = (profiles) => profiles.map((profile) => profile.id);
const UBUNTU = { id: 'wsl:Ubuntu', name: 'WSL — Ubuntu', path: 'wsl.exe', args: ['-d', 'Ubuntu'] };

test('a look that cannot wait, before the first listing has ended, has the shells of Windows and runs no wsl.exe', (t) => {
  fakeFiles(t, [CMD]);
  const wsl = heldWsl(t);
  const shells = load('win32');
  assert.deepEqual(ids(shells.getShellProfiles()), ['cmd']);
  assert.deepEqual(wsl.stopped, [], 'the app was stopped for wsl.exe');
  assert.equal(wsl.asked.length, 1, 'the listing of the load, and no other');
});

test('a WSL profile is started from its id, before the listing has ended, after wsl.exe failed and when its distribution is gone', async (t) => {
  fakeFiles(t, [CMD]);
  const wsl = heldWsl(t);
  const shells = load('win32');
  assert.deepEqual(shells.resolveShell('wsl:Ubuntu'), UBUNTU, 'before the listing has ended');
  const listing = shells.refreshShellProfiles();
  wsl.fail();
  await listing;
  assert.deepEqual(shells.resolveShell('wsl:Ubuntu'), UBUNTU, 'wsl.exe failed');
  const again = shells.refreshShellProfiles();
  wsl.answer('Debian\r\n');
  await again;
  assert.deepEqual(shells.resolveShell('wsl:Ubuntu'), UBUNTU, 'not listed: wsl.exe says so in the terminal, no other shell starts');
  assert.equal(shells.resolveShell('wsl:').id, 'auto', 'no distribution is named');
});

test('elsewhere a WSL id names no shell', (t) => {
  fakeFiles(t, ['/bin/sh'], '/bin/sh\n');
  assert.equal(load('linux').resolveShell('wsl:Ubuntu').id, 'auto');
});

test('the choices of a page wait for wsl.exe, and two asking together start it once', async (t) => {
  fakeFiles(t, [CMD]);
  const wsl = heldWsl(t);
  const shells = load('win32');
  const both = Promise.all([shells.shellProfileChoices(null), shells.shellProfileChoices(undefined, true)]);
  wsl.answer('Ubuntu\r\n');
  const [first, second] = await both;
  assert.equal(wsl.asked.length, 1);
  assert.deepEqual(ids(first), ['cmd', 'wsl:Ubuntu']);
  assert.deepEqual(ids(second), ['cmd', 'wsl:Ubuntu']);
  const later = shells.shellProfileChoices({}, true);
  assert.equal(wsl.asked.length, 2, 'the settings page, asked later, looks again');
  wsl.answer('Ubuntu\r\nDebian\r\n');
  assert.deepEqual(ids(await later), ['cmd', 'wsl:Ubuntu', 'wsl:Debian']);
});

test('once wsl.exe has answered, the choices of a phone start no listing of their own, and wait for one under way', async (t) => {
  fakeFiles(t, [CMD]);
  const wsl = heldWsl(t);
  const shells = load('win32');
  const first = shells.refreshShellProfiles();
  wsl.answer('Ubuntu\r\n');
  await first;
  assert.deepEqual(ids(await shells.shellProfileChoices(null)), ['cmd', 'wsl:Ubuntu']);
  assert.equal(wsl.asked.length, 1, 'the known list is given, wsl.exe is not asked again');
  const page = shells.refreshShellProfiles();
  const phone = shells.shellProfileChoices(null);
  wsl.answer('Debian\r\n');
  await page;
  assert.deepEqual(ids(await phone), ['cmd', 'wsl:Debian'], 'the listing under way was waited for');
  assert.equal(wsl.asked.length, 2);
});

test('until wsl.exe has answered, the choices of a phone ask it again', async (t) => {
  fakeFiles(t, [CMD]);
  const wsl = heldWsl(t);
  const shells = load('win32');
  const first = shells.refreshShellProfiles();
  wsl.fail();
  await first;
  const phone = shells.shellProfileChoices(null);
  assert.equal(wsl.asked.length, 2, 'a list without an answer of wsl.exe is not known');
  wsl.answer('Ubuntu\r\n');
  assert.deepEqual(ids(await phone), ['cmd', 'wsl:Ubuntu']);
});

test('a wsl.exe that ends with an error has answered: the choices of a phone do not ask it every time', async (t) => {
  fakeFiles(t, [CMD]);
  const wsl = heldWsl(t);
  const shells = load('win32');
  const first = shells.refreshShellProfiles();
  wsl.asked.at(-1)(Object.assign(new Error('Command failed'), { code: 1 }));
  await first;
  assert.deepEqual(ids(await shells.shellProfileChoices(null)), ['cmd']);
  assert.equal(wsl.asked.length, 1, 'no WSL on this computer, and it was said once');
});

test('the WSL shell the global settings name is among the choices, listed or not, and once', async (t) => {
  fakeFiles(t, [CMD]);
  const wsl = heldWsl(t);
  const shells = load('win32');
  const saved = { shellProfile: 'wsl:Ubuntu' };
  const failed = shells.shellProfileChoices(saved);
  wsl.fail();
  assert.deepEqual((await failed).at(-1), UBUNTU);
  const listed = shells.shellProfileChoices(saved);
  wsl.answer('Ubuntu\r\n');
  assert.deepEqual(ids(await listed), ['cmd', 'wsl:Ubuntu']);
  assert.deepEqual(ids(shells.getShellProfiles()), ['cmd', 'wsl:Ubuntu'], 'the saved one is not put in the list that is kept');
  const other = shells.shellProfileChoices({ shellProfile: 'git-bash' }, true);
  wsl.answer('');
  assert.deepEqual(ids(await other), ['cmd'], 'only a WSL one is known by its id alone');
});

test('the ids a saved value is checked against wait for the listing under way, and start none of their own', async (t) => {
  fakeFiles(t, [CMD]);
  const wsl = heldWsl(t);
  const shells = load('win32');
  const checked = shells.shellProfileIdChoices(null);
  wsl.answer('Debian\r\n');
  assert.deepEqual(await checked, ['cmd', 'wsl:Debian']);
  assert.deepEqual(await shells.shellProfileIdChoices({ shellProfile: 'wsl:Ubuntu' }), ['cmd', 'wsl:Debian', 'wsl:Ubuntu']);
  assert.equal(wsl.asked.length, 1);
});

test('a listing that cannot be made leaves the choices with the shells that are known', async (t) => {
  fakeFiles(t, [CMD]);
  t.mock.method(childProcess, 'execFile', () => {
    throw new Error('spawn UNKNOWN');
  });
  t.mock.method(console, 'warn', () => {});
  const shells = load('win32');
  assert.deepEqual(ids(await shells.shellProfileChoices({ shellProfile: 'wsl:Ubuntu' })), ['cmd', 'wsl:Ubuntu']);
});

test('elsewhere the choices are those the app has, and are looked for again only when asked', async (t) => {
  let listed = '/bin/sh\n';
  t.mock.method(fs, 'existsSync', () => true);
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (p, ...rest) => (p === '/etc/shells' ? listed : read(p, ...rest)));
  const shells = load('linux');
  shells.getShellProfiles();
  listed = '/bin/sh\n/bin/bash\n';
  assert.deepEqual(ids(await shells.shellProfileChoices({ shellProfile: 'wsl:Ubuntu' })), ['sh']);
  assert.deepEqual(await shells.shellProfileIdChoices(null), ['sh']);
  assert.deepEqual(ids(await shells.shellProfileChoices(null, true)), ['sh', 'bash']);
});
