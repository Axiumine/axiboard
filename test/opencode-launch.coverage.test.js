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
  t.mock.method(fs, 'renameSync', () => {
    throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' });
  });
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
      create: async () => ok,
      setInstructions: async () => ok,
      choose: async () => ({ ok: true }),
      state: async () => 'idle',
      setModel: async () => ok,
    },
    attach: (folder) => folder,
    ready: async () => true,
    instructions: () => 'text',
    tooOld() {},
    graph: async () => null,
  };
  const result = await launch.prepareOpencodeLaunch(
    {
      launchFolder: '/data/launch/abc',
      openCodeId: 'ses_a',
      directory: '/home/u/app',
      isNew: true,
      tools: true,
      deadlineMs: 2500,
    },
    {
      fs: fsFake,
      timers: { now: Date.now, setTimeout, clearTimeout },
      realpath: (folder) => folder,
      connect: () => link,
    },
  );
  assert.deepEqual(result, { ok: false, error: 'ready could not be written' });
});

// --- the script and the launch folders, where a link or a failure is in the way ---

test('a folder that is a link is no folder for the script or a launch', onPosix, (t) => {
  const dir = tempDir(t);
  fs.mkdirSync(path.join(dir, 'real'));
  fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'link'));
  assert.throws(() => launch.createLaunchFolder(path.join(dir, 'link')), /is not a folder/);
  assert.throws(() => launch.ensureWrapper(path.join(dir, 'link')), /is not a folder/);
});

test('a script of another mode or another text is written again, and a right one is left as it is', onPosix, (t) => {
  const launchDir = path.join(tempDir(t), 'launch');
  const file = launch.ensureWrapper(launchDir);
  const script = fs.readFileSync(file, 'utf8');
  const inode = fs.statSync(file).ino;
  assert.equal(launch.ensureWrapper(launchDir), file);
  assert.equal(fs.statSync(file).ino, inode, 'a right script is not replaced');

  fs.chmodSync(file, 0o400);
  assert.equal(launch.ensureWrapper(launchDir), file);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(file, 'utf8'), script);

  fs.writeFileSync(file, 'changed', { mode: 0o600 });
  assert.equal(launch.ensureWrapper(launchDir), file);
  assert.equal(fs.readFileSync(file, 'utf8'), script);
});

test('a launch folder that cannot be removed is no error', onPosix, (t) => {
  const folder = launch.createLaunchFolder(path.join(tempDir(t), 'launch'));
  t.mock.method(fs, 'rmSync', () => {
    throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
  });
  assert.doesNotThrow(() => launch.removeLaunchFolder(folder));
  t.mock.restoreAll();
  assert.equal(fs.existsSync(folder), true);
});

// --- a launch that stops on the way ---

const LAUNCH = '/data/launch/abc';
const OK = { ok: true };
const base = { sessions: { create: async () => OK, setInstructions: async () => OK, choose: async () => OK, state: async () => 'idle', setModel: async () => OK } };

/** prepareOpencodeLaunch over fakes: the script has said where the service is; `link` and `options` replace what a test needs. */
function prepare({ link = {}, options = {}, timers = { now: () => 1000, setTimeout, clearTimeout }, realpath = (folder) => folder } = {}) {
  const files = { [`${LAUNCH}/state`]: '/home/u/.local/state\nrecent\n' };
  const fsFake = {
    readFileSync(file) {
      if (!(file in files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return files[file];
    },
    writeFileSync(file, text) {
      files[file] = text;
    },
  };
  const connection = {
    service: { discover: async () => ({ ok: true, id: 'svc' }), supportsClientMcp: async () => 'yes' },
    sessions: base.sessions,
    attach: (folder) => folder,
    ready: async () => true,
    instructions: () => 'text',
    tooOld() {},
    graph: async () => null,
    ...link,
  };
  return launch.prepareOpencodeLaunch({ launchFolder: LAUNCH, openCodeId: 'ses_a', directory: '/home/u/app', isNew: true, tools: true, deadlineMs: 2500, ...options }, { fs: fsFake, timers, realpath, connect: () => connection });
}

test('a service that does not say whether it has the route in time fails the start', async () => {
  let clock = 0;
  const result = await prepare({
    link: { service: { discover: async () => ({ ok: true }), supportsClientMcp: async () => 'unknown' } },
    timers: { now: () => (clock += 400), setTimeout, clearTimeout },
    options: { deadlineMs: 1000 },
  });
  assert.deepEqual(result, { ok: false, error: 'the service did not say in time whether it has the route' });
});

test('a folder that is not there fails the start, with the tools or without', async () => {
  assert.deepEqual(await prepare({ link: { attach: () => null } }), { ok: false, error: 'the folder is not there' });
  const missing = () => {
    throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
  };
  assert.deepEqual(await prepare({ options: { tools: false }, realpath: missing }), { ok: false, error: 'the folder is not there' });
});

test('a session that ended before the start gets nothing more', async () => {
  const ended = AbortSignal.abort();
  assert.deepEqual(await prepare({ options: { tools: false, signal: ended } }), { ok: false, error: 'the session ended' });
});

test('a session that ends while its instructions are written does not start', async () => {
  const controller = new AbortController();
  const result = await prepare({
    options: { signal: controller.signal },
    link: {
      sessions: {
        create: async () => OK,
        setInstructions: async () => {
          controller.abort();
          return OK;
        },
      },
    },
  });
  assert.deepEqual(result, { ok: false, error: 'the session ended' });
});

test('a new session is not created after the deadline', async () => {
  assert.deepEqual(await prepare({ options: { deadlineMs: 0 } }), { ok: false, error: 'it was too late to create the session' });
});

test('a resumed session that ends while it is idle gets no new model; one that does not end gets it', async () => {
  const resumed = { isNew: false, model: 'p/m', isChecked: true, checkedIn: '/home/u/.local/state' };
  const choice = [];
  const sessions = (state) => ({
    ...base.sessions,
    state,
    setModel: async (id, folder, picked) => {
      choice.push(picked);
      return OK;
    },
  });
  assert.deepEqual(await prepare({ options: resumed, link: { sessions: sessions(async () => 'idle') } }), OK);
  assert.deepEqual(choice, [{ model: 'p/m', variant: undefined }]);

  const controller = new AbortController();
  const result = await prepare({
    options: { ...resumed, signal: controller.signal },
    link: {
      sessions: sessions(async () => {
        controller.abort();
        return 'idle';
      }),
    },
  });
  assert.deepEqual(result, { ok: false, error: 'the session ended' });
  assert.equal(choice.length, 1, 'no model was set for the session that ended');
});
