// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/data-lock.ts: the desktop app and Axiboard Server never have one data folder open together.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { claimDataFolder, dataFolder, heldMessage, holdDataFolder } = require(srcPaths.file('src/main/data-lock.ts'));

function folder(t) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-lock-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  return made;
}

/** A process that waits, for one that holds the folder. */
function other(t) {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  t.after(() => child.kill('SIGKILL'));
  return child;
}

const files = (data) => fs.readdirSync(path.join(data, 'running'));

test('the data folder is the one db.ts opens', () => {
  assert.equal(dataFolder({ AXIBOARD_DATA_DIR: 'relative' }), path.resolve('relative'));
  assert.equal(dataFolder({}, '/home/someone'), path.join('/home/someone', '.axiboard'));
});

test('a free folder is taken, and given back', (t) => {
  const data = folder(t);
  const claim = claimDataFolder(data, 'server');
  assert.equal(claim.held, null);
  assert.deepEqual(files(data), [`${process.pid}.json`]);
  claim.release();
  assert.deepEqual(files(data), []);
});

test('a server and another program never have it together; two desktop apps are left to Electron', (t) => {
  const data = folder(t);
  const { pid } = other(t);
  const holds = (mine, theirs) => {
    claimDataFolder(data, theirs, pid);
    const claim = claimDataFolder(data, mine);
    const { held } = claim;
    if (!held) claim.release();
    else assert.deepEqual(files(data), [`${pid}.json`], 'the one refused leaves no file');
    fs.rmSync(path.join(data, 'running', `${pid}.json`), { force: true });
    return held;
  };
  assert.deepEqual(holds('server', 'desktop'), { pid, app: 'desktop' });
  assert.deepEqual(holds('server', 'server'), { pid, app: 'server' });
  assert.deepEqual(holds('desktop', 'server'), { pid, app: 'server' });
  assert.equal(holds('desktop', 'desktop'), null);
});

test('what a process that is gone left, or nobody wrote whole, is taken over', (t) => {
  const data = folder(t);
  const running = path.join(data, 'running');
  const gone = other(t);
  claimDataFolder(data, 'server', gone.pid);
  gone.kill('SIGKILL');
  const left = {
    'bad.json': 'not json',
    'null.json': 'null',
    'group.json': '{"pid":0,"app":"server"}',
    'text.json': '{"pid":"1","app":"server"}',
    'app.json': '{"pid":1,"app":"phone"}',
    // The id is a running process's, which started at another time.
    'reused.json': JSON.stringify({ pid: process.ppid, app: 'server', start: '1' }),
  };
  for (const [name, text] of Object.entries(left)) fs.writeFileSync(path.join(running, name), text);
  fs.writeFileSync(path.join(running, 'note.txt'), 'kept');
  return new Promise((resolve) => gone.on('exit', resolve)).then(() => {
    assert.equal(claimDataFolder(data, 'server').held, null);
    assert.deepEqual(files(data).sort(), [`${process.pid}.json`, 'note.txt'].sort());
  });
});

test('where the system says no start time, a running process holds; one of another user too', (t) => {
  const data = folder(t);
  claimDataFolder(data, 'server', process.ppid);
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (String(file).startsWith('/proc/')) throw new Error('no /proc here');
    return read(file, ...rest);
  });
  fs.writeFileSync(path.join(data, 'running', 'no-start.json'), JSON.stringify({ pid: process.ppid, app: 'server' }));
  t.mock.method(process, 'kill', () => {
    throw Object.assign(new Error('not yours'), { code: 'EPERM' });
  });
  assert.deepEqual(claimDataFolder(data, 'desktop', 999_999_999).held, { pid: process.ppid, app: 'server' });
});

test('holding says who has the folder, or lets go when the process ends', (t) => {
  const data = folder(t);
  const had = process.env.AXIBOARD_DATA_DIR;
  process.env.AXIBOARD_DATA_DIR = data;
  t.after(() => {
    if (had === undefined) delete process.env.AXIBOARD_DATA_DIR;
    else process.env.AXIBOARD_DATA_DIR = had;
  });
  const { pid } = other(t);
  claimDataFolder(data, 'server', pid);
  assert.equal(holdDataFolder('desktop'), heldMessage({ pid, app: 'server' }, data));
  fs.rmSync(path.join(data, 'running', `${pid}.json`));
  const on = t.mock.method(process, 'on', () => process);
  assert.equal(holdDataFolder('desktop'), null);
  assert.equal(on.mock.calls[0].arguments[0], 'exit');
  on.mock.calls[0].arguments[1]();
  assert.deepEqual(files(data), []);
  assert.match(heldMessage({ pid: 4, app: 'desktop' }, '/data'), /^The Axiboard app \(process 4\) is using the data folder \/data\./);
  assert.match(heldMessage({ pid: 4, app: 'server' }, '/data'), /^Axiboard Server \(process 4\)/);
});

/** Electron's lock in a profile folder: a link to "<computer>-<process id>". */
function electronLock(profile, pid, host = os.hostname()) {
  fs.mkdirSync(profile, { recursive: true });
  const lock = path.join(profile, 'SingletonLock');
  fs.rmSync(lock, { force: true });
  fs.symlinkSync(`${host}-${pid}`, lock);
  return lock;
}

/** A process whose command line names the app, and one that does not. */
function named(t, name) {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', name], { stdio: 'ignore' });
  t.after(() => child.kill('SIGKILL'));
  return child;
}

test('a server also sees a desktop app from before these files, by the lock of Electron', async (t) => {
  const data = folder(t);
  const home = folder(t);
  const app = named(t, 'axiboard');
  const stranger = named(t, 'something-else');
  await Promise.all([app, stranger].map((child) => new Promise((resolve) => child.once('spawn', resolve))));
  const host = { env: {}, home };
  const claim = (data_, as = 'server') => {
    const found = claimDataFolder(data_, as, process.pid, host);
    if (!found.held) found.release();
    return found.held;
  };
  assert.equal(claim(data), null);
  const lock = electronLock(path.join(data, 'electron'), app.pid);
  assert.deepEqual(claim(data), { pid: app.pid, app: 'desktop', lock });
  assert.ok(heldMessage(claim(data), data).endsWith(`If it is not running, delete ${lock}.`));
  assert.equal(claim(data, 'desktop'), null, 'two desktop apps are left to Electron');
  electronLock(path.join(data, 'electron'), app.pid, 'another-computer');
  assert.equal(claim(data).pid, app.pid);
  // Gone, another program that got its id, and what is not a lock of Electron's.
  for (const [pid, host_] of [[999_999_999], [stranger.pid], ['x'], [0]]) {
    electronLock(path.join(data, 'electron'), pid, host_);
    assert.equal(claim(data), null, String(pid));
  }
});

test('for the usual data folder the lock is in the profile of the app', (t) => {
  const home = folder(t);
  const data = path.join(home, '.axiboard');
  const { pid } = other(t);
  const read = fs.readFileSync;
  // Where the command line cannot be read, a process that runs holds.
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (String(file).endsWith('/cmdline')) throw new Error('no /proc here');
    return read(file, ...rest);
  });
  for (const [config, env] of [
    [path.join(home, '.config'), {}],
    [path.join(home, 'xdg'), { XDG_CONFIG_HOME: path.join(home, 'xdg') }],
  ]) {
    for (const name of ['Axiboard', 'axiboard']) {
      const lock = electronLock(path.join(config, name), pid);
      assert.deepEqual(claimDataFolder(data, 'server', process.pid, { env, home }).held, { pid, app: 'desktop', lock });
      fs.rmSync(lock);
    }
  }
  const claim = claimDataFolder(data, 'server', process.pid, { env: {}, home });
  assert.equal(claim.held, null);
  claim.release();
});
