// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// disk-usage.ts: the names of a disk's root folder, idle() when no measurement runs, and how long a measurement is kept.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDiskUsage, summarize, MAX_AGE_MS } = require(srcPaths.file('disk-usage'));

test('the root of a disk has no folder name, so its path names it, and what is inside it says so', (t) => {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-disk-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const inner = path.join(temp, 'inner');
  fs.mkdirSync(inner);
  const disk = path.parse(temp).root;
  const sizes = new Map([
    [disk, 1000],
    [inner, 10],
  ]);
  const { projects } = summarize([{ id: 'p', name: 'Everything', root: inner, folders: [disk] }], sizes);
  const folders = Object.fromEntries(
    projects
      .map((project) => project.folders)
      .flat()
      .map((folder) => [folder.path, folder]),
  );
  assert.equal(folders[disk].name, disk);
  assert.equal(folders[disk].inside, null);
  assert.equal(folders[inner].inside, disk);
});

test('idle() resolves at once when nothing is being measured, and when a measurement ends', async () => {
  const usage = createDiskUsage({ listProjects: () => [], measure: () => Promise.resolve(0) });
  assert.equal(await usage.idle(), undefined);
  usage.get();
  assert.equal(await usage.idle(), undefined);
  assert.equal(usage.get().measuring, false);
});

test('a measurement is kept for half an hour', () => {
  assert.equal(MAX_AGE_MS, 30 * 60 * 1000);
});
