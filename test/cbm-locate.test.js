// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// cbm-locate.ts: where codebase-memory-mcp is, asked again and again, without
// running `--version` or reading Claude Code's config again while they are the
// same files, and without waiting for them when they changed. Every program is
// a fake: the real one is never started.
const srcPaths = require('../testing/paths');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createCbmLocate } = require(srcPaths.file('cbm-locator'));

let root;
let saved;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cbm-locate-')));
  saved = { PATH: process.env.PATH, HOME: process.env.HOME, AXIBOARD_CBM: process.env.AXIBOARD_CBM };
  // Nothing on this computer may be found by accident.
  process.env.PATH = path.join(root, 'empty');
  delete process.env.AXIBOARD_CBM;
});

afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let reading = 0; // the reads in the background that have not ended
/** Waits until nothing is read in the background any more, however slow the computer is. */
async function settled() {
  for (let quiet = 0; quiet < 10; quiet = reading ? 0 : quiet + 1) await new Promise((resolve) => setImmediate(resolve));
}
let stamp = 1_700_000_000;

/** Writes a file so that it differs from what it was (its size and its time), as an update does. */
function write(file, text) {
  fs.writeFileSync(file, text);
  fs.utimesSync(file, ++stamp, stamp);
}

/** A locator over fake programs: `versions[bin]` is what `--version` prints, and what the config registers is in `config`. */
function rig({ configured = (bin) => bin.main, home = root } = {}) {
  const bin = { main: path.join(root, 'cbm-main'), other: path.join(root, 'cbm-other') };
  write(bin.main, 'main');
  write(bin.other, 'other');
  const calls = { sync: [], async: [], reads: 0 };
  const versions = { [bin.main]: '0.13.0', [bin.other]: '0.13.0' };
  const configFile = path.join(home, '.claude.json');
  let running = 0;
  const state = { maxRunning: 0, failAsync: false, failSync: false, readFails: false, now: 1_000_000 };
  const locate = createCbmLocate({
    configured: () => configured(bin),
    home,
    env: {},
    now: () => state.now,
    execSync: (file) => {
      calls.sync.push(file);
      if (state.failSync) throw new Error('spawn EACCES');
      return `codebase-memory-mcp ${versions[file]}\n`;
    },
    execAsync: async (file) => {
      calls.async.push(file);
      running++;
      reading++;
      state.maxRunning = Math.max(state.maxRunning, running);
      await wait(5);
      running--;
      reading--;
      if (state.failAsync) throw new Error('spawn EACCES');
      return { stdout: `codebase-memory-mcp ${versions[file]}\n` };
    },
    readSync: (file, encoding) => {
      calls.reads++;
      return fs.readFileSync(file, encoding);
    },
    readAsync: async (file, encoding) => {
      calls.async.push(file);
      reading++;
      await wait(5);
      reading--;
      if (state.readFails) throw new Error('EACCES');
      return fs.readFileSync(file, encoding);
    },
  });
  const register = (command) => write(configFile, JSON.stringify({ mcpServers: { 'codebase-memory-mcp': { command, args: [] } } }));
  return { bin, calls, versions, locate, state, register, configFile };
}

test('the first look runs the program and reads the config once; the same files are not looked at again', () => {
  const { bin, calls, locate, register } = rig();
  register(bin.other);
  const found = locate();
  assert.deepEqual(found, { path: bin.main, source: 'settings', version: '0.13.0', ok: true });
  assert.deepEqual([calls.sync.length, calls.reads], [1, 1]);
  locate();
  locate({ fresh: true });
  assert.deepEqual([calls.sync.length, calls.reads, calls.async.length], [1, 1, 0], 'unchanged files: the answers are kept, even for a fresh look');
});

test('a binary that changed is answered with the old version at once and the new one soon, without running it on the thread', async () => {
  const { bin, calls, versions, locate } = rig();
  locate();
  write(bin.main, 'main, updated');
  versions[bin.main] = '0.14.0';
  assert.equal(locate().version, '0.13.0');
  assert.equal(locate().version, '0.13.0', 'asked again while it is read: no second read');
  assert.equal(calls.sync.length, 1);
  await settled();
  assert.deepEqual(calls.async, [bin.main]);
  assert.equal(locate().version, '0.14.0');
  assert.equal(calls.sync.length, 1);
});

test('a fresh look reads a binary that changed on the spot', () => {
  const { bin, calls, versions, locate } = rig();
  locate();
  write(bin.main, 'main, updated');
  versions[bin.main] = '0.14.0';
  assert.equal(locate({ fresh: true }).version, '0.14.0');
  assert.deepEqual([calls.sync.length, calls.async.length], [2, 0]);
});

test('what is read again, the binaries and the config, is read one at a time', async () => {
  const { bin, calls, versions, locate, state, register } = rig();
  register(bin.other);
  versions[bin.main] = '0.1.0'; // too old: the next candidate is looked at too
  assert.equal(locate().path, bin.other);
  assert.deepEqual(calls.sync, [bin.main, bin.other]);
  write(bin.main, 'main, updated');
  write(bin.other, 'other, updated');
  register(bin.main);
  locate();
  await settled();
  assert.deepEqual([...calls.async].sort(), [bin.main, bin.other, path.join(root, '.claude.json')].sort());
  assert.equal(state.maxRunning, 1);
});

test('a binary that cannot run is no answer to keep: a fresh look runs it again, and answers nothing until it runs', async () => {
  const { bin, calls, locate, state } = rig();
  state.failSync = true;
  assert.equal(locate(), null);
  assert.equal(locate(), null);
  assert.equal(calls.sync.length, 1, 'a look from what was kept does not run it at once again');
  state.failSync = false;
  assert.equal(locate(), null, 'nor does it hear that the program is fine now');
  assert.equal(calls.sync.length, 1);
  assert.equal(locate({ fresh: true }), null, 'the looks that follow at once do not each wait for it again');
  assert.equal(calls.sync.length, 1);
  state.now += 2000;
  assert.equal(locate({ fresh: true }).version, '0.13.0', 'a fresh look runs it again');
  assert.deepEqual(calls.sync, [bin.main, bin.main]);
  assert.equal(locate().version, '0.13.0', 'and what it found is kept');
  assert.equal(calls.sync.length, 2);
});

test('a look from what was kept asks again for a binary that did not run, after a short while and in the background', async () => {
  const { bin, calls, locate, state } = rig();
  state.failSync = true;
  assert.equal(locate(), null);
  state.failSync = false;
  state.now += 29_999;
  assert.equal(locate(), null);
  await settled();
  assert.equal(calls.async.length, 0, 'not yet');
  state.now += 1;
  assert.equal(locate(), null, 'the answer for now is the one it has');
  assert.equal(locate(), null, 'asked again while it is read: no second read');
  assert.equal(calls.sync.length, 1, 'the thread did not run it');
  await settled();
  assert.deepEqual(calls.async, [bin.main]);
  assert.equal(locate().version, '0.13.0');
});

test('a binary that still cannot run when it is asked again in the background waits another while', async () => {
  const { bin, calls, locate, state } = rig();
  state.failSync = true;
  state.failAsync = true;
  assert.equal(locate(), null);
  state.now += 30_000;
  locate();
  await settled();
  assert.equal(locate(), null);
  state.now += 29_999;
  locate();
  await settled();
  assert.equal(calls.async.length, 1);
  state.now += 1;
  state.failAsync = false;
  locate();
  await settled();
  assert.deepEqual(calls.async, [bin.main, bin.main]);
  assert.equal(locate().version, '0.13.0');
});

test('a binary that changed is asked again whether or not it ran before, and the file that answers nothing is read when it is repaired', async () => {
  const { bin, calls, locate, state } = rig();
  state.failSync = true;
  assert.equal(locate(), null);
  write(bin.main, 'main, repaired');
  state.failSync = false;
  assert.equal(locate(), null, 'the answer for the old file, until the new one is read');
  await settled();
  assert.equal(locate().version, '0.13.0');
  write(bin.main, 'main, broken again');
  state.failAsync = true;
  locate();
  await settled();
  assert.equal(locate(), null);
  assert.equal(calls.async.length, 2);
});

test('the registration of the agents is read again, in the background, when their config changed', async () => {
  const { bin, calls, locate, register } = rig({ configured: () => null });
  register(bin.main);
  assert.deepEqual(locate(), { path: bin.main, source: 'agents', version: '0.13.0', ok: true });
  register(bin.other);
  assert.equal(locate().path, bin.main);
  await settled();
  assert.equal(calls.reads, 1);
  assert.equal(locate().path, bin.other);
  register(bin.main);
  assert.equal(locate({ fresh: true }).path, bin.main, 'a fresh look reads it on the spot');
  assert.equal(calls.reads, 2);
});

test('a config that cannot be read in the background is a config that registers nothing', async () => {
  const { bin, locate, register, state } = rig({ configured: () => null });
  register(bin.main);
  assert.equal(locate().path, bin.main);
  register(bin.other);
  state.readFails = true;
  locate();
  await settled();
  assert.equal(locate(), null);
});

test('with nothing given it looks in the home folder and the PATH of the process, and finds nothing there', () => {
  process.env.HOME = root;
  const locate = createCbmLocate();
  assert.equal(locate(), null);
  assert.equal(locate({ fresh: true }), null);
  assert.equal(createCbmLocate({ configured: () => undefined })(), null);
});
