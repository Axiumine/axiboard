// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/made-folder.ts: a folder made and filled, and taken away again, by what this call made and nothing else.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { makeFolder } = require(srcPaths.file('made-folder'));

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-made-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const never = (err) => {
  throw err;
};

test('a folder is made and filled, and stays', (t) => {
  const base = folder(t);
  const dir = path.join(base, 'project');
  makeFolder(dir, () => fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'brief'), never);
  assert.equal(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), 'brief');
});

test('a fill that fails takes the folder away, and the first error is the one thrown', (t) => {
  const base = folder(t);
  fs.writeFileSync(path.join(base, 'keep.txt'), 'mine');
  const dir = path.join(base, 'project');
  assert.throws(
    () =>
      makeFolder(
        dir,
        () => {
          fs.writeFileSync(path.join(dir, 'a.md'), 'x');
          throw new Error('disk full');
        },
        never,
      ),
    { message: 'disk full' },
  );
  assert.deepEqual(fs.readdirSync(base), ['keep.txt']);
});

test('the folders above that this call made go too; the ones that were there stay with all that is in them', (t) => {
  const base = folder(t);
  fs.mkdirSync(path.join(base, 'there'));
  fs.writeFileSync(path.join(base, 'there', 'file.txt'), 'mine');
  const dir = path.join(base, 'there', 'new', 'deeper', 'project');
  assert.throws(
    () =>
      makeFolder(
        dir,
        () => {
          throw new Error('no');
        },
        never,
      ),
    { message: 'no' },
  );
  assert.deepEqual(fs.readdirSync(path.join(base, 'there')), ['file.txt']);
});

test('a folder that was there before is never removed, nor what is in it', (t) => {
  const base = folder(t);
  fs.writeFileSync(path.join(base, 'old.txt'), 'mine');
  assert.throws(
    () =>
      makeFolder(
        base,
        () => {
          fs.writeFileSync(path.join(base, 'new.txt'), 'x');
          throw new Error('no');
        },
        never,
      ),
    { message: 'no' },
  );
  assert.equal(fs.readFileSync(path.join(base, 'old.txt'), 'utf8'), 'mine');
});

test('a folder that cannot be made is reported with its own error, and nothing is left of the way to it', (t) => {
  const base = folder(t);
  fs.writeFileSync(path.join(base, 'a-file'), 'x');
  const dir = path.join(base, 'a-file', 'project');
  assert.throws(() => makeFolder(dir, () => {}, never), { code: 'ENOTDIR' });
  assert.deepEqual(fs.readdirSync(base), ['a-file']);
});

test('a folder that cannot be taken away is told to onError, and the error of the fill is still the one thrown', (t) => {
  const base = folder(t);
  const dir = path.join(base, 'project');
  t.mock.method(fs, 'rmSync', () => {
    throw new Error('EBUSY');
  });
  const told = [];
  assert.throws(
    () =>
      makeFolder(
        dir,
        () => {
          throw new Error('first');
        },
        (err) => told.push(err.message),
      ),
    { message: 'first' },
  );
  assert.deepEqual(told, ['EBUSY']);
  t.mock.restoreAll();
  assert.equal(fs.existsSync(dir), true);
});

test('a way with nothing above it, as a drive that is not there, ends at its top: the loop stops and mkdir gives its error', (t) => {
  const top = path.parse(os.tmpdir()).root;
  const looked = [];
  // Nothing exists, not even the top; either way of asking says so, and a walk that does not stop is cut.
  const look = (at) => {
    looked.push(at);
    if (looked.length > 100) throw new Error('the walk up never ends');
  };
  t.mock.method(fs, 'existsSync', (at) => {
    look(at);
    return false;
  });
  t.mock.method(fs, 'lstatSync', (at) => {
    look(at);
    throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
  });
  t.mock.method(fs, 'mkdirSync', () => {
    throw Object.assign(new Error('ENOENT: no such drive'), { code: 'ENOENT' });
  });
  const removed = [];
  t.mock.method(fs, 'rmSync', (at) => removed.push(at));
  assert.throws(() => makeFolder(path.join(top, 'gone', 'project'), () => {}, never), { code: 'ENOENT' });
  assert.equal(looked.at(-1), path.join(top, 'gone'), 'it looked up to the top and no further');
  assert.deepEqual(removed, [path.join(top, 'gone')], 'the top itself is never taken away');
});

test('a link that leads nowhere is there: it is not made again, and what the user made is not taken away', { skip: process.platform === 'win32' }, (t) => {
  const base = folder(t);
  const link = path.join(base, 'link');
  fs.symlinkSync(path.join(base, 'nowhere'), link);
  assert.throws(() => makeFolder(link, () => {}, never), Error);
  assert.equal(fs.readlinkSync(link), path.join(base, 'nowhere'));
  assert.throws(() => makeFolder(path.join(link, 'deeper'), () => {}, never), Error);
  assert.equal(fs.readlinkSync(link), path.join(base, 'nowhere'));
});

test('a folder that cannot be looked at is there too, and an error other than a missing name makes nothing missing', (t) => {
  const base = folder(t);
  const dir = path.join(base, 'project');
  t.mock.method(fs, 'lstatSync', () => {
    throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
  });
  const removed = [];
  t.mock.method(fs, 'rmSync', (at) => removed.push(at));
  assert.throws(
    () =>
      makeFolder(
        dir,
        () => {
          throw new Error('no');
        },
        never,
      ),
    { message: 'no' },
  );
  assert.deepEqual(removed, []);
});
