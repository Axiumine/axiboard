// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-listed-files.ts that test/remote-listed-files.test.js leaves out: the probe that opens a
// file on libuv's threads, and every reason a listed file cannot be reached.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createListedFiles, probeFile } = require(srcPaths.file('src/main/remote-listed-files'));

test('the probe opens a file that is there, and says why it cannot a file that is not', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'listed-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'a.md'), '# A\n');
  await probeFile(path.join(dir, 'a.md'));
  await assert.rejects(probeFile(path.join(dir, 'missing.md')), { code: 'ENOENT' });
});

test('a listed file that cannot be reached is told by the reason: not allowed, not there, or what the system said', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'listed-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'a.md');
  fs.writeFileSync(file, '# A\n');
  const failures = [
    [Object.assign(new Error('x'), { code: 'EACCES' }), { ok: false, code: 'EACCES', error: 'macOS does not let Axiboard open this file: allow it in System Settings › Privacy & Security' }],
    [Object.assign(new Error('x'), { code: 'EPERM' }), { ok: false, code: 'EPERM', error: 'macOS does not let Axiboard open this file: allow it in System Settings › Privacy & Security' }],
    [Object.assign(new Error('x'), { code: 'ENOENT' }), { ok: false, code: 'ENOENT', error: 'The file does not exist' }],
    [new Error('the disk is asleep'), { ok: false, error: 'the disk is asleep' }],
    [new Error(''), { ok: false, error: 'Error' }],
    [null, { ok: false, error: 'null' }],
  ];
  for (const [failure, expected] of failures) {
    const listed = createListedFiles({
      listed: () => [file],
      probe: async () => {
        throw failure;
      },
    });
    assert.deepEqual(await listed.read(file), expected);
    assert.deepEqual(await listed.save(file, 'x'), expected);
  }
});
