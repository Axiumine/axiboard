// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rules file of the command guard (launched-settings.ts) when writing it
// fails: the half-written file is removed, even when that fails too, and the
// error that stopped the write is the one that comes out.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { writeGuardRules } = require(srcPaths.file('launched-settings'));

/** A folder to work in, removed when `run` is done. */
function inTempDir(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launched-settings-'));
  try {
    return run(fs.realpathSync(dir));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** The leftovers of a write: any file in `dir` that is not `keep`. */
const leftovers = (dir, keep) => fs.readdirSync(dir).filter((name) => name !== keep);

test('a rules file that cannot be replaced throws, and leaves no temporary file behind', () => {
  inTempDir((dir) => {
    // A folder in the place of the file, with something in it: the rename of the finished text onto it fails.
    const file = path.join(dir, 'rules');
    fs.mkdirSync(path.join(file, 'inside'), { recursive: true });
    assert.throws(
      () => writeGuardRules(file, 'rm -rf'),
      (err) => err.code === 'EISDIR' || err.code === 'ENOTEMPTY' || err.code === 'EEXIST',
    );
    assert.deepEqual(leftovers(dir, 'rules'), []);
    assert.deepEqual(fs.readdirSync(file), ['inside']);
  });
});

test('a temporary file that cannot be removed does not hide the error of the write', () => {
  inTempDir((dir) => {
    const file = path.join(dir, 'rules');
    fs.mkdirSync(path.join(file, 'inside'), { recursive: true });
    const realRemove = fs.rmSync;
    const attempts = [];
    fs.rmSync = (target) => {
      attempts.push(path.dirname(String(target)));
      throw new Error('cannot remove');
    };
    try {
      assert.throws(
        () => writeGuardRules(file, 'rm -rf'),
        (err) => err.message !== 'cannot remove',
      );
    } finally {
      fs.rmSync = realRemove;
    }
    assert.deepEqual(attempts, [dir]);
    // The temporary file stayed, since its removal failed: it is the only thing next to the file.
    assert.equal(leftovers(dir, 'rules').length, 1);
  });
});
