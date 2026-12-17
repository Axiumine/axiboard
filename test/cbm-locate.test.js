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
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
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
  const state = { maxRunning: 0, failAsync: false, failSync: false, readFails: false };
  const locate = createCbmLocate({
    configured: () => configured(bin),
    home,
    env: {},
    execSync: (file) => {
      calls.sync.push(file);
      if (state.failSync) throw new Error('spawn EACCES');
      return `codebase-memory-mcp ${versions[file]}\n`;
    },
    execAsync: async (file) => {
      calls.async.push(file);
      running++;
      state.maxRunning = Math.max(state.maxRunning, running);
      await wait(5);
      running--;
      if (state.failAsync) throw new Error('spawn EACCES');
      return { stdout: `codebase-memory-mcp ${versions[file]}\n` };
    },
    readSync: (file, encoding) => {
      calls.reads++;
      return fs.readFileSync(file, encoding);
    },
    readAsync: async (file, encoding) => {
      calls.async.push(file);
      await wait(5);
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
  await wait();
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
  await wait(60);
  assert.deepEqual([...calls.async].sort(), [bin.main, bin.other, path.join(root, '.claude.json')].sort());
  assert.equal(state.maxRunning, 1);
});

test('a binary that cannot run is not run again while it is the same file, and answers nothing', async () => {
  const { bin, calls, locate, state } = rig();
  state.failSync = true;
  assert.equal(locate(), null);
  assert.equal(locate(), null);
  assert.equal(locate({ fresh: true }), null);
  assert.equal(calls.sync.length, 1);
  write(bin.main, 'main, repaired');
  state.failSync = false;
  assert.equal(locate(), null, 'the answer for the old file, until the new one is read');
  await wait();
  assert.equal(locate().version, '0.13.0');
  write(bin.main, 'main, broken again');
  state.failAsync = true;
  locate();
  await wait();
  assert.equal(locate(), null);
  assert.equal(calls.async.length, 2);
});

test('the registration of the agents is read again, in the background, when their config changed', async () => {
  const { bin, calls, locate, register } = rig({ configured: () => null });
  register(bin.main);
  assert.deepEqual(locate(), { path: bin.main, source: 'agents', version: '0.13.0', ok: true });
  register(bin.other);
  assert.equal(locate().path, bin.main);
  await wait();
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
  await wait();
  assert.equal(locate(), null);
});

test('with nothing given it looks in the home folder and the PATH of the process, and finds nothing there', () => {
  process.env.HOME = root;
  const locate = createCbmLocate();
  assert.equal(locate(), null);
  assert.equal(locate({ fresh: true }), null);
  assert.equal(createCbmLocate({ configured: () => undefined })(), null);
});
