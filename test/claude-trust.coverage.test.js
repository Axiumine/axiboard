// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-trust.ts where test/claude-trust.test.js does not go: Windows keys, a git that says nothing, a home folder
// that is not there, a config of another shape, and every way the lock of Claude Code's config can go wrong.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { trustKeysFor, untrustedFolders, recordTrust, copyIncludesDecision } = require(srcPaths.file('claude-trust'));

function fixture(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-trust-cov-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const file = path.join(temp, 'claude.json');
  const write = (config) => fs.writeFileSync(file, typeof config === 'string' ? config : JSON.stringify(config), { mode: 0o600 });
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const dir = (...parts) => {
    const p = path.join(temp, ...parts);
    fs.mkdirSync(p, { recursive: true });
    return p;
  };
  return { temp, file, lock: `${file}.lock`, write, read, dir };
}

/** Replace `owner[name]` for the rest of the test: `make(original)` gives the stand-in. */
function stub(t, owner, name, make) {
  const original = owner[name];
  owner[name] = make(original);
  t.after(() => {
    owner[name] = original;
  });
}

test('on Windows the key of a folder has forward slashes', async (t) => {
  const { dir } = fixture(t);
  const odd = dir('we\\ird');
  const platform = process.platform;
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  t.after(() => Object.defineProperty(process, 'platform', { value: platform, configurable: true }));
  assert.deepEqual(await trustKeysFor(odd), [odd.replace(/\\/g, '/')]);
});

test('a git that answers with an empty first line gives the folder itself, not the working folder', async (t) => {
  const { dir } = fixture(t);
  const folder = dir('plain');
  stub(t, childProcess, 'execFile', () => (file, args, opts, done) => done(null, '\n'));
  assert.deepEqual(await trustKeysFor(folder), [folder]);
});

test('with a home folder that is not there, a folder is still recorded', async (t) => {
  const { dir, temp, file, write, read } = fixture(t);
  const folder = dir('work');
  write({ projects: {} });
  stub(t, os, 'homedir', () => () => path.join(temp, 'no-home'));
  assert.deepEqual(await recordTrust([folder], { file }), { ok: true, keys: [folder] });
  assert.equal(read().projects[folder].hasTrustDialogAccepted, true);
});

test('no folders at all, or only the disk root, record nothing and ask about nothing', async (t) => {
  const { file, write } = fixture(t);
  write({ projects: {} });
  assert.deepEqual(await recordTrust(null, { file }), { ok: true, keys: [] });
  assert.deepEqual(await recordTrust(['/'], { file }), { ok: true, keys: [] });
  assert.deepEqual(await untrustedFolders(null, { file }), []);
});

test('a config with no projects gets them, and one that is not an object is an error and is not written', async (t) => {
  const { dir, file, write, read } = fixture(t);
  const folder = dir('work');
  write({ theme: 'dark' });
  assert.deepEqual(await recordTrust([folder], { file }), { ok: true, keys: [folder] });
  assert.equal(read().theme, 'dark');
  assert.equal(read().projects[folder].hasTrustDialogAccepted, true);
  for (const bad of ['[]', 'null', '5']) {
    write(bad);
    assert.deepEqual(await recordTrust([folder], { file }), { error: 'Unexpected config format' }, bad);
    assert.deepEqual(await copyIncludesDecision(folder, dir('other'), { file }), { error: 'Unexpected config format' }, bad);
    assert.equal(fs.readFileSync(file, 'utf8'), bad);
  }
});

test('a config with no projects has no answer to carry', async (t) => {
  const { dir, file, write } = fixture(t);
  for (const config of [{}, { projects: 'none' }, { projects: null }]) {
    write(config);
    assert.deepEqual(await copyIncludesDecision(dir('from'), dir('to'), { file }), { ok: true, keys: [] });
  }
});

test('a lock that cannot be made for another reason than being held stops the write with that reason', async (t) => {
  const { dir, file, lock, write } = fixture(t);
  const folder = dir('work');
  write({ projects: {} });
  stub(t, fs, 'mkdirSync', (original) => (target, ...rest) => {
    if (target === lock) throw Object.assign(new Error('lock refused'), { code: 'EACCES' });
    return original(target, ...rest);
  });
  assert.deepEqual(await recordTrust([folder], { file }), { error: 'lock refused' });
});

test('a lock that is gone before it can be looked at is taken at once', async (t) => {
  const { dir, file, lock, write, read } = fixture(t);
  const folder = dir('work');
  write({ projects: {} });
  fs.mkdirSync(lock);
  let vanished = false;
  stub(t, fs, 'statSync', (original) => (target, ...rest) => {
    if (target === lock && !vanished) {
      vanished = true;
      fs.rmdirSync(lock);
      throw Object.assign(new Error('gone'), { code: 'ENOENT' });
    }
    return original(target, ...rest);
  });
  assert.deepEqual(await recordTrust([folder], { file }), { ok: true, keys: [folder] });
  assert.equal(vanished, true);
  assert.equal(read().projects[folder].hasTrustDialogAccepted, true);
});

test('a stale lock that cannot be removed at first is tried again', async (t) => {
  const { dir, file, lock, write, read } = fixture(t);
  const folder = dir('work');
  write({ projects: {} });
  fs.mkdirSync(lock);
  const past = new Date(Date.now() - 3600 * 1000);
  fs.utimesSync(lock, past, past);
  let refused = 0;
  stub(t, fs, 'rmdirSync', (original) => (target, ...rest) => {
    if (target === lock && refused === 0) {
      refused += 1;
      throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    }
    return original(target, ...rest);
  });
  assert.deepEqual(await recordTrust([folder], { file }), { ok: true, keys: [folder] });
  assert.equal(refused, 1);
  assert.equal(read().projects[folder].hasTrustDialogAccepted, true);
});

test('a lock that stays held is given up on after its tries, with a message of its own', async (t) => {
  const { dir, file, lock, write, read } = fixture(t);
  write({ projects: {} });
  fs.mkdirSync(lock);
  const realSetTimeout = global.setTimeout;
  global.setTimeout = (fn, ms, ...args) => realSetTimeout(fn, ms === 100 ? 0 : ms, ...args);
  try {
    assert.deepEqual(await recordTrust([dir('work')], { file }), { error: "Claude Code's config is locked" });
  } finally {
    global.setTimeout = realSetTimeout;
  }
  assert.deepEqual(read(), { projects: {} });
  assert.equal(fs.existsSync(lock), true, 'a lock that is not ours is left');
});

test('a lock that cannot be removed after the write does not undo the write', async (t) => {
  const { dir, file, lock, write, read } = fixture(t);
  const folder = dir('work');
  write({ projects: {} });
  stub(t, fs, 'rmdirSync', (original) => (target, ...rest) => {
    if (target === lock) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return original(target, ...rest);
  });
  assert.deepEqual(await recordTrust([folder], { file }), { ok: true, keys: [folder] });
  assert.equal(read().projects[folder].hasTrustDialogAccepted, true);
});

test('a rename that is refused takes the temporary copy of the config with it, and the config stays as it was', async (t) => {
  const { temp, dir, file, write, read } = fixture(t);
  const folder = dir('work');
  write({ projects: {} });
  stub(t, fs, 'renameSync', () => (from) => {
    throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}'`), { code: 'EPERM' });
  });
  const result = await recordTrust([folder], { file });
  assert.match(result.error, /EPERM/);
  assert.deepEqual(
    fs.readdirSync(temp).filter((name) => name.includes('.tmp')),
    [],
  );
  assert.deepEqual(read(), { projects: {} });
});

test('a write that fails halfway takes what it wrote with it', async (t) => {
  const { temp, dir, file, write } = fixture(t);
  const folder = dir('work');
  write({ projects: {} });
  stub(t, fs, 'writeFileSync', (original) => (target, ...rest) => {
    original(target, ...rest);
    if (String(target).endsWith('.tmp')) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  });
  assert.match((await recordTrust([folder], { file })).error, /ENOSPC/);
  assert.deepEqual(
    fs.readdirSync(temp).filter((name) => name.includes('.tmp')),
    [],
  );
});

test('a copy that cannot be removed does not hide why the write failed', async (t) => {
  const { dir, file, write } = fixture(t);
  const folder = dir('work');
  write({ projects: {} });
  stub(t, fs, 'renameSync', () => () => {
    throw new Error('rename refused');
  });
  stub(t, fs, 'rmSync', (original) => (target, ...rest) => {
    if (String(target).endsWith('.tmp')) throw new Error('remove refused');
    return original(target, ...rest);
  });
  assert.deepEqual(await recordTrust([folder], { file }), { error: 'rename refused' });
});
