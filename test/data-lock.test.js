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

const { claimDataFolder, dataFolder, heldMessage, holdDataFolder, runsInServer } = require(srcPaths.file('src/main/data-lock.ts'));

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
/** The process ids of the files of a data folder, in order. */
const ids = (data) =>
  files(data)
    .filter((name) => name.endsWith('.json'))
    .map((name) => Number(name.split('-', 1)[0]))
    .sort((a, b) => a - b);
const forget = (data) => fs.rmSync(path.join(data, 'running'), { recursive: true, force: true });
/** Where this test runs, as the files say it. */
const here = () => {
  const { host, boot, pids } = written(folderHere(), 'server');
  return { host, boot, pids };
};
let scratch = null;
function folderHere() {
  scratch ??= fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-lock-here-'));
  return scratch;
}
process.on('exit', () => scratch && fs.rmSync(scratch, { recursive: true, force: true }));
/** The record a claim writes. */
function written(data, app) {
  const claim = claimDataFolder(data, app);
  const record = JSON.parse(fs.readFileSync(path.join(data, 'running', files(data)[0]), 'utf8'));
  claim.release();
  return record;
}

test('the data folder is the one db.ts opens', () => {
  assert.equal(dataFolder({ AXIBOARD_DATA_DIR: 'relative' }), path.resolve('relative'));
  assert.equal(dataFolder({}, '/home/someone'), path.join('/home/someone', '.axiboard'));
});

test('a free folder is taken, and given back', (t) => {
  const data = folder(t);
  const claim = claimDataFolder(data, 'server');
  assert.equal(claim.held, null);
  assert.deepEqual(ids(data), [process.pid]);
  claim.release();
  assert.deepEqual(files(data), []);
});

test('a server and another program never have it together; two desktop apps are left to Electron', (t) => {
  const data = folder(t);
  const { pid } = other(t);
  const holds = (mine, theirs) => {
    const first = claimDataFolder(data, theirs, pid);
    const claim = claimDataFolder(data, mine);
    const { held } = claim;
    if (!held) claim.release();
    else assert.deepEqual(ids(data), [pid], 'the one refused leaves no file');
    first.release();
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
  const record = (more) => JSON.stringify({ app: 'server', ...here(), ...more });
  const left = {
    'bad.json': 'not json',
    'null.json': 'null',
    'group.json': '{"pid":0,"app":"server"}',
    'text.json': '{"pid":"1","app":"server"}',
    'app.json': '{"pid":1,"app":"phone"}',
    // The id is a running process's, which started at another time.
    'reused.json': record({ pid: process.ppid, start: '1' }),
    // Ours, in a file of a process that had it before.
    'ours.json': record({ pid: process.pid }),
    // A computer that has started again since.
    'rebooted.json': record({ pid: process.ppid, boot: 'another boot' }),
  };
  for (const [name, text] of Object.entries(left)) fs.writeFileSync(path.join(running, name), text);
  fs.writeFileSync(path.join(running, 'note.txt'), 'kept');
  return new Promise((resolve) => gone.on('exit', resolve)).then(() => {
    assert.equal(claimDataFolder(data, 'server').held, null);
    assert.deepEqual(ids(data), [process.pid]);
    assert.ok(files(data).includes('note.txt'));
  });
});

test('where the system says no start time, a running process holds; one of another user too', (t) => {
  const data = folder(t);
  const instance = here();
  claimDataFolder(data, 'server', process.ppid);
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (String(file).startsWith('/proc/')) throw new Error('no /proc here');
    return read(file, ...rest);
  });
  fs.writeFileSync(path.join(data, 'running', 'no-start.json'), JSON.stringify({ pid: process.ppid, app: 'server', ...instance }));
  t.mock.method(process, 'kill', () => {
    throw Object.assign(new Error('not yours'), { code: 'EPERM' });
  });
  const host = { env: {}, home: data, here: instance };
  assert.deepEqual(claimDataFolder(data, 'desktop', 999_999_999, host).held, { pid: process.ppid, app: 'server' });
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
  assert.equal(runsInServer(), false, 'nothing has asked for the folder yet');
  assert.equal(holdDataFolder('desktop'), heldMessage({ pid, app: 'server' }, data));
  assert.equal(runsInServer(), false);
  forget(data);
  const on = t.mock.method(process, 'on', () => process);
  assert.equal(holdDataFolder('desktop'), null);
  assert.equal(on.mock.calls[0].arguments[0], 'exit');
  on.mock.calls[0].arguments[1]();
  assert.deepEqual(files(data), []);
  // The server says it is one as it takes the folder: the parts of main.ts that it has not ask (installation/parts.ts).
  assert.equal(holdDataFolder('server'), null);
  assert.equal(runsInServer(), true);
  on.mock.calls[1].arguments[1]();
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

const AWAY = { host: 'a-container', boot: 'its boot', pids: 'pid:[1]' };
/** A host that watches a file of elsewhere for a moment only. */
const quick = (data, more = {}) => ({ env: {}, home: data, beatMs: 20, watchMs: 200, ...more });

test('a program elsewhere whose file nobody renews is taken over: a killed container does not lock its volume', (t) => {
  const data = folder(t);
  const { release } = claimDataFolder(data, 'server', 7, quick(data, { here: AWAY, beatMs: 60_000 }));
  t.after(release);
  const claim = claimDataFolder(data, 'server', 7, quick(data, { here: { ...AWAY, pids: 'pid:[2]' } }));
  assert.equal(claim.held, null, 'a restarted container starts without help');
  assert.deepEqual(ids(data), [7]);
  claim.release();
});

test('a program elsewhere that renews its file keeps the folder, and the message says where it runs', async (t) => {
  const data = folder(t);
  const script = `
    const { claimDataFolder } = require(${JSON.stringify(srcPaths.file('src/main/data-lock.ts'))});
    claimDataFolder(${JSON.stringify(data)}, 'server', 7, { env: {}, home: '', here: ${JSON.stringify(AWAY)}, beatMs: 20 });
    process.stdout.write('held');
    setInterval(() => {}, 1000);
  `;
  const child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => child.kill('SIGKILL'));
  await new Promise((resolve) => child.stdout.once('data', resolve));
  const claim = claimDataFolder(data, 'desktop', 7, quick(data, { watchMs: 5000 }));
  assert.deepEqual(claim.held, { pid: 7, app: 'server', elsewhere: 'a-container' });
  assert.match(heldMessage(claim.held, data), /^Axiboard Server \(process 7 on a-container\)/);
  assert.equal(files(data).length, 1);
});

test('a file of elsewhere that goes while it is watched holds nothing, and two desktop apps are not watched', (t) => {
  const data = folder(t);
  const theirs = claimDataFolder(data, 'desktop', 7, quick(data, { here: AWAY }));
  t.after(theirs.release);
  const started = Date.now();
  const desktop = claimDataFolder(data, 'desktop', 8, quick(data, { watchMs: 60_000 }));
  assert.equal(desktop.held, null);
  assert.ok(Date.now() - started < 5000);
  desktop.release();
  const { statSync } = fs;
  let looked = 0;
  t.mock.method(fs, 'statSync', (file, ...rest) => {
    if (looked++ === 0) return statSync(file, ...rest);
    throw new Error('gone');
  });
  const server = claimDataFolder(data, 'server', 9, quick(data));
  assert.equal(server.held, null);
  server.release();
});

test('the file of the holder is renewed, and put back when somebody took it', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const data = folder(t);
  const claim = claimDataFolder(data, 'server', 7, quick(data));
  const file = path.join(data, 'running', files(data)[0]);
  fs.utimesSync(file, new Date(0), new Date(0));
  t.mock.timers.tick(20);
  assert.ok(fs.statSync(file).mtimeMs > 0);
  fs.rmSync(file);
  t.mock.timers.tick(20);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pid, 7);
  fs.rmSync(path.join(data, 'running'), { recursive: true });
  t.mock.timers.tick(20);
  claim.release();
  assert.equal(fs.existsSync(file), false);
});

test('where the system does not say when a process started, or which boot this is, nothing is made up', (t) => {
  const data = folder(t);
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    const name = String(file);
    if (name.endsWith('/boot_id')) throw new Error('no such file');
    // A status line that stops before the field of the start.
    if (name.startsWith('/proc/') && name.endsWith('/stat')) return '1 (x) S';
    return read(file, ...rest);
  });
  const claim = claimDataFolder(data, 'server');
  const record = JSON.parse(read(path.join(data, 'running', files(data)[0]), 'utf8'));
  assert.deepEqual([record.start, record.boot, record.pid], [null, null, process.pid]);
  claim.release();
});
