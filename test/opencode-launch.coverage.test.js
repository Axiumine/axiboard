// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/opencode-launch.ts that test/opencode-launch.test.js leaves out: a folder that cannot be read,
// a script that cannot be replaced, launch folders removed by the age a caller gives (or all of them), and a ready
// file that cannot be written.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const launch = require(srcPaths.file('opencode-launch'));
const onPosix = { skip: process.platform === 'win32' && 'it needs POSIX modes' };

function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-launch-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('the name of the script is the one the launch command runs, and the wait of an optional start is 2.5 s', () => {
  assert.equal(launch.SCRIPT_NAME, 'opencode-launch.sh');
  assert.equal(launch.OPTIONAL_DEADLINE_MS, 2500);
});

test('options that make OpenCode run a server of its own, in any quoting, are told from the ones that do not', () => {
  assert.equal(launch.runsOwnServer('--server'), true);
  assert.equal(launch.runsOwnServer('--model x --standalone'), true);
  assert.equal(launch.runsOwnServer('"--ser"ver'), true);
  assert.equal(launch.runsOwnServer('--model x'), false);
  assert.equal(launch.runsOwnServer(null), false);
  assert.equal(launch.runsOwnServer(), false);
});

test('a script that cannot be looked at or replaced is an error, and leaves no temporary file behind', onPosix, (t) => {
  const dir = tempDir(t);
  // A script whose folder cannot be read is not a missing script.
  const launchDir = path.join(dir, 'launch');
  fs.mkdirSync(launchDir, { mode: 0o700 });
  const lstat = fs.lstatSync;
  t.mock.method(fs, 'lstatSync', (file, ...rest) => {
    if (String(file).endsWith(launch.SCRIPT_NAME)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    return lstat(file, ...rest);
  });
  assert.throws(() => launch.ensureWrapper(launchDir), /EACCES/);
  t.mock.restoreAll();

  // A script that cannot be renamed into place: the temporary file does not stay.
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' }); });
  assert.throws(() => launch.ensureWrapper(launchDir), /EXDEV/);
  t.mock.restoreAll();
  assert.deepEqual(fs.readdirSync(launchDir), [], 'the temporary file is removed');
});

test('launch folders are removed by the answer of the caller, all of them without one, and a folder that is not there is no error', onPosix, (t) => {
  const dir = tempDir(t);
  const launchDir = path.join(dir, 'launch');
  const first = launch.createLaunchFolder(launchDir);
  const second = launch.createLaunchFolder(launchDir);
  launch.removeLaunchFolders(launchDir, (folder) => folder === first);
  assert.equal(fs.existsSync(first), false);
  assert.equal(fs.existsSync(second), true);
  launch.removeLaunchFolders(launchDir);
  assert.equal(fs.existsSync(second), false);
  launch.removeLaunchFolders(path.join(dir, 'never-made'));
});

test('a ready file that cannot be written fails the start with its sentence', async () => {
  const files = {
    '/data/launch/abc/state': '/home/u/.local/state\nrecent\n',
    '/data/launch/abc/ready': 'already there',
  };
  const fsFake = {
    readFileSync(file) {
      if (!(file in files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return files[file];
    },
    writeFileSync(file, text, options) {
      if (options?.flag === 'wx' && file in files) throw Object.assign(new Error('EEXIST'), { code: 'EEXIST' });
      files[file] = text;
    },
  };
  const ok = { ok: true };
  const link = {
    service: { discover: async () => ({ ok: true, id: 'svc' }), supportsClientMcp: async () => 'yes' },
    sessions: {
      create: async () => ok, setInstructions: async () => ok, choose: async () => ({ ok: true }),
      state: async () => 'idle', setModel: async () => ok,
    },
    attach: (folder) => folder,
    ready: async () => true,
    instructions: () => 'text',
    tooOld() {},
    graph: async () => null,
  };
  const result = await launch.prepareOpencodeLaunch({
    launchFolder: '/data/launch/abc', openCodeId: 'ses_a', directory: '/home/u/app', isNew: true, tools: true, deadlineMs: 2500,
  }, {
    fs: fsFake, timers: { now: Date.now, setTimeout, clearTimeout }, realpath: (folder) => folder, connect: () => link,
  });
  assert.deepEqual(result, { ok: false, error: 'ready could not be written' });
});
