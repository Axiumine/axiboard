// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// quick-open.ts: the names Go to File offers, read in real folders.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run: git } = require(srcPaths.file('git'));
const { listFileNames } = require(srcPaths.file('quick-open'));

function folder(t, files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'quick-open-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const rel of files) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), rel === '.gitignore' ? '.env\nnode_modules/\ndist/\n' : '');
  }
  return dir;
}

test('a Git checkout gives the files Git knows, the new ones and the ignored ones, but not what tools download or build', async (t) => {
  const dir = folder(t, ['.gitignore', '.env', 'src/a.ts', 'node_modules/pkg/index.js', 'dist/app.js', 'nested/inner.ts']);
  await git(['init', '-q'], dir);
  await git(['init', '-q'], path.join(dir, 'nested'));
  const [{ folder: named, files }] = await listFileNames([dir]);
  assert.equal(named, dir);
  assert.deepEqual(files.toSorted(), ['.env', '.gitignore', 'src/a.ts'], 'a repository inside is a folder, not a file');
});

test('a folder outside Git is walked, each folder has its list, and what is not a folder is left out', async (t) => {
  const plain = folder(t, ['notes.md', 'node_modules/x.js']);
  const other = folder(t, ['b.txt']);
  assert.deepEqual(await listFileNames([plain, 'relative', 7, other]), [
    { folder: plain, files: ['notes.md'] },
    { folder: other, files: ['b.txt'] },
  ]);
  assert.deepEqual(await listFileNames(null), []);
});
