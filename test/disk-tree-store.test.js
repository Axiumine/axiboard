// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is open under the disk ring (shared/src/disk-tree.ts, DiskTree).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { DiskTree, diskSliceRows, withoutFolders } = require(srcPaths.file('shared/src/disk-tree'));

const answer = (count) => ({
  ok: true,
  entries: Array.from({ length: Math.min(count, 30) }, (_, i) => ({ path: `/work/f${i}`, name: `f${i}`, bytes: 1, isDir: false })),
  others: { count: Math.max(0, 30 - count), bytes: 5 },
});
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

function tree() {
  const asked = [];
  const drawn = [];
  const store = new DiskTree((dir, again, limit) => {
    asked.push([dir, again, limit]);
    return Promise.resolve(answer(limit));
  });
  const stop = store.subscribe(() => drawn.push(store.getSnapshot()));
  return { store, asked, drawn, stop };
}

test('a folder is read when it opens, and closes again', async () => {
  const { store, asked, drawn, stop } = tree();
  store.toggle('dir:/work', '/');
  assert.deepEqual(asked, [['/work', false, 10]]);
  assert.equal(store.getSnapshot().dirs.get('/work').status, 'loading');
  await settled();
  assert.equal(store.getSnapshot().dirs.get('/work').entries.length, 10);
  assert.equal(drawn.length, 2);
  store.toggle('dir:/work', '/');
  assert.equal(store.getSnapshot().open.size, 0);
  assert.equal(asked.length, 1);
  stop();
  store.toggle('dir:/work', '/');
  assert.equal(drawn.length, 3);
});

test('"N more" asks for the next hundred, and a slice with nothing to read asks nothing', async () => {
  const { store, asked } = tree();
  store.toggle('disk:other-files', '/work');
  await settled();
  store.toggle('more:10:/work', '/work');
  await settled();
  assert.deepEqual(asked, [
    ['/work', false, 10],
    ['/work', false, 110],
  ]);
  store.toggle('disk:project:p1', '/work');
  assert.equal(asked.length, 2);
});

test('measuring again reads the open folders anew', async () => {
  const { store, asked } = tree();
  store.toggle('disk:other-files', '/work');
  await settled();
  await store.refresh('/work');
  assert.deepEqual(asked.at(-1), ['/work', true, 10]);
});

test('a computer that lists no folder opens none', () => {
  const view = { open: new Set(), dirs: new Map(), mount: null };
  const project = { id: 'p', name: 'P', status: null, bytes: 1, ringBytes: 1, folders: [{ path: '/work/a', name: 'a', bytes: 1, isRoot: true, inside: null, alsoIn: [] }] };
  const rows = diskSliceRows({ kind: 'project', project }, view);
  assert.equal(rows[0].opens, 'dir:/work/a');
  assert.equal(withoutFolders(rows)[0].opens, null);
  const more = { ...rows[0], opens: 'more:10:/work' };
  assert.deepEqual(withoutFolders([more]), [more]);
});
