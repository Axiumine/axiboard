// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/atomic-write.ts: a file is written whole or not at all, through a symbolic link, with its own mode.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { writeFileThrough } = require(srcPaths.file('atomic-write'));

const posix = { skip: process.platform === 'win32' };

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-atomic-')));
  t.after(() => {
    fs.chmodSync(dir, 0o700);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}
const names = (dir) => fs.readdirSync(dir).sort();

test('a file is written whole, a new one gets the mode given, and nothing is left beside it', posix, (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'new.md');
  writeFileThrough(file, 'one\n', 0o600);
  assert.equal(fs.readFileSync(file, 'utf8'), 'one\n');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  writeFileThrough(file, Buffer.from('two\n'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'two\n');
  assert.deepEqual(names(dir), ['new.md']);
});

test('a file keeps its own mode, whatever the mode given and the umask', posix, (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'run.sh');
  fs.writeFileSync(file, '#!/bin/sh\n');
  fs.chmodSync(file, 0o750);
  const umask = process.umask(0o077);
  try {
    writeFileThrough(file, '#!/bin/sh\necho hi\n', 0o600);
  } finally {
    process.umask(umask);
  }
  assert.equal(fs.statSync(file).mode & 0o777, 0o750);
  assert.equal(fs.readFileSync(file, 'utf8'), '#!/bin/sh\necho hi\n');
});

test('a symbolic link is written through: its target changes and the link stays a link', posix, (t) => {
  const dir = folder(t);
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'old\n');
  fs.symlinkSync('AGENTS.md', path.join(dir, 'CLAUDE.md'));
  fs.symlinkSync('CLAUDE.md', path.join(dir, 'LINK2.md'));
  writeFileThrough(path.join(dir, 'LINK2.md'), 'new\n');
  assert.equal(fs.lstatSync(path.join(dir, 'CLAUDE.md')).isSymbolicLink(), true);
  assert.equal(fs.lstatSync(path.join(dir, 'LINK2.md')).isSymbolicLink(), true);
  assert.equal(fs.lstatSync(path.join(dir, 'AGENTS.md')).isSymbolicLink(), false);
  assert.equal(fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'), 'new\n');
  assert.deepEqual(names(dir), ['AGENTS.md', 'CLAUDE.md', 'LINK2.md']);
});

test('a link that leads nowhere yet makes the file it points at, as writing in place did', posix, (t) => {
  const dir = folder(t);
  fs.symlinkSync('later.md', path.join(dir, 'CLAUDE.md'));
  writeFileThrough(path.join(dir, 'CLAUDE.md'), 'made\n');
  assert.equal(fs.lstatSync(path.join(dir, 'CLAUDE.md')).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(dir, 'later.md'), 'utf8'), 'made\n');
});

test('links that loop are not followed for ever: the write replaces the link', posix, (t) => {
  const dir = folder(t);
  fs.symlinkSync('b.md', path.join(dir, 'a.md'));
  fs.symlinkSync('a.md', path.join(dir, 'b.md'));
  writeFileThrough(path.join(dir, 'a.md'), 'text\n');
  assert.equal(fs.lstatSync(path.join(dir, 'a.md')).isSymbolicLink(), false);
  assert.equal(fs.readFileSync(path.join(dir, 'a.md'), 'utf8'), 'text\n');
});

test('a file the user cannot write is left as it is, and the error says so', posix, (t) => {
  if (process.getuid && process.getuid() === 0) return t.skip('root can write any file');
  const dir = folder(t);
  const file = path.join(dir, 'locked.md');
  fs.writeFileSync(file, 'keep\n');
  fs.chmodSync(file, 0o400);
  assert.throws(() => writeFileThrough(file, 'lost\n'), { code: 'EACCES' });
  assert.equal(fs.readFileSync(file, 'utf8'), 'keep\n');
  assert.deepEqual(names(dir), ['locked.md']);
});

test('a write that fails half way leaves the old file and no piece of the new one', posix, (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'brief.md');
  fs.writeFileSync(file, 'old\n');
  const real = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (target, data, ...rest) => {
    real.call(fs, target, String(data).slice(0, 2), ...rest);
    throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  });
  assert.throws(() => writeFileThrough(file, 'a much longer new text\n'), { code: 'ENOSPC' });
  assert.equal(fs.readFileSync(file, 'utf8'), 'old\n');
  assert.deepEqual(names(dir), ['brief.md']);
});

test('a rename that fails removes the piece, and a piece that cannot be removed does not hide the first error', posix, (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'brief.md');
  fs.writeFileSync(file, 'old\n');
  const rename = t.mock.method(fs, 'renameSync', () => {
    throw Object.assign(new Error('EXDEV: cross-device link'), { code: 'EXDEV' });
  });
  assert.throws(() => writeFileThrough(file, 'new\n'), { code: 'EXDEV' });
  assert.deepEqual(names(dir), ['brief.md']);
  const realRm = fs.rmSync;
  t.mock.method(fs, 'rmSync', () => {
    throw new Error('EBUSY');
  });
  assert.throws(() => writeFileThrough(file, 'new\n'), { code: 'EXDEV' });
  t.mock.restoreAll();
  assert.equal(rename.mock.callCount(), 2);
  for (const piece of fs.readdirSync(dir).filter((name) => name !== 'brief.md')) realRm.call(fs, path.join(dir, piece));
  assert.equal(fs.readFileSync(file, 'utf8'), 'old\n');
});

const busy = (code) => Object.assign(new Error(`${code}: resource busy or locked`), { code });

test('a rename that fails while another program has the file is tried again after a short wait, and the file is whole', (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'brief.md');
  fs.writeFileSync(file, 'old\n');
  const warned = t.mock.method(console, 'warn', () => {});
  const real = fs.renameSync;
  let tries = 0;
  const rename = t.mock.method(fs, 'renameSync', (from, to) => {
    tries += 1;
    if (tries <= 2) throw busy(tries === 1 ? 'EPERM' : 'EBUSY');
    return real.call(fs, from, to);
  });
  writeFileThrough(file, 'new\n');
  assert.equal(rename.mock.callCount(), 3);
  assert.equal(fs.readFileSync(file, 'utf8'), 'new\n');
  assert.deepEqual(names(dir), ['brief.md']);
  assert.equal(warned.mock.callCount(), 0, 'a file that was freed in time is nothing to tell');
});

test('a file that stays in use is written where it is, with its mode, within a second, and no piece stays beside it', (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'brief.md');
  fs.writeFileSync(file, 'old\n');
  if (process.platform !== 'win32') fs.chmodSync(file, 0o640);
  const warned = t.mock.method(console, 'warn', () => {});
  const rename = t.mock.method(fs, 'renameSync', () => {
    throw busy('EACCES');
  });
  const started = Date.now();
  writeFileThrough(file, 'new\n');
  assert.ok(Date.now() - started < 1000, 'the callers wait for the write: it is a fraction of a second');
  assert.equal(rename.mock.callCount(), 6, 'the first try and five more');
  assert.equal(fs.readFileSync(file, 'utf8'), 'new\n');
  assert.deepEqual(names(dir), ['brief.md']);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o640);
  assert.equal(warned.mock.callCount(), 1);
  assert.match(String(warned.mock.calls[0].arguments[0]), /could not replace .*brief\.md by a new file \(EACCES\): written where it is/);
});

test('a file that is in use and cannot be written where it is either gives that error, and leaves no piece', (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'brief.md');
  fs.writeFileSync(file, 'old\n');
  t.mock.method(console, 'warn', () => {});
  t.mock.method(fs, 'renameSync', () => {
    throw busy('EPERM');
  });
  const real = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (target, ...rest) => {
    if (target === file) throw busy('EBUSY');
    return real.call(fs, target, ...rest);
  });
  assert.throws(() => writeFileThrough(file, 'new\n'), { code: 'EBUSY' });
  t.mock.restoreAll();
  assert.deepEqual(names(dir), ['brief.md']);
  assert.equal(fs.readFileSync(file, 'utf8'), 'old\n');
});

test('a folder where the new file cannot be made, though the old one can be written, gets the text where it is', (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'brief.md');
  fs.writeFileSync(file, 'old\n');
  t.mock.method(console, 'warn', () => {});
  const real = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (target, ...rest) => {
    if (String(target).endsWith('.tmp')) throw busy('EACCES');
    return real.call(fs, target, ...rest);
  });
  writeFileThrough(file, 'new\n');
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(file, 'utf8'), 'new\n');
  assert.deepEqual(names(dir), ['brief.md']);
});
