// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows under the disk ring, and the folders read for them (shared/src/disk-tree.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { DiskDirs, diskSliceRows, dirOfRow, entriesShown, projectRows } = require(srcPaths.file('shared/src/disk-tree'));

const NONE = { count: 0, bytes: 0 };
const settled = () => new Promise((resolve) => setImmediate(resolve));
const entry = (n, more = {}) => ({ path: `/w/shop/e${n}`, name: `e${n}`, bytes: 1, isDir: false, ...more });
const state = (more = {}) => ({ status: 'ready', entries: [], others: NONE, limit: 10, at: 0, ...more });
const folder = (more) => ({ path: '/w/shop', name: 'shop', bytes: 20, isRoot: true, inside: null, alsoIn: [], ...more });
const lib = folder({ path: '/w/lib', name: 'lib', bytes: 10, isRoot: false, inside: 'shop', alsoIn: ['Blog', 'Docs'] });
const project = { id: 'p1', name: 'Shop', status: null, bytes: 30, ringBytes: 30, folders: [folder(), lib] };
const view = (open, dirs = [], mount = null) => ({ open: new Set(open), dirs: new Map(dirs), mount });
const names = (rows) => rows.map((row) => row.name);

test('the folder a row opens, and how many of its entries show', () => {
  assert.equal(dirOfRow('dir:/a', null), '/a');
  assert.equal(dirOfRow('more:110:/a:b', null), '/a:b');
  assert.equal(dirOfRow('disk:other-files', '/mnt'), '/mnt');
  assert.equal(dirOfRow('project:p1', '/mnt'), null);
  assert.equal(entriesShown(new Set(), '/a'), 10);
  assert.equal(entriesShown(new Set(['more:10:/a', 'more:110:/a']), '/a'), 210);
});

test('a folder of a project says what it is', () => {
  const rows = projectRows(view([]), project, 2);
  assert.deepEqual(
    rows.map((row) => [row.key, row.note, row.title, row.depth, row.opens, row.open]),
    [
      ['p1|0', 'project folder', '/w/shop', 2, 'dir:/w/shop', false],
      ['p1|1', 'inside shop · also in Blog, Docs', '/w/lib', 2, 'dir:/w/lib', false],
    ],
  );
});

test('an open folder lists its entries, the folders in them, and how many more', () => {
  const entries = [entry(0, { isDir: true, hasProjects: true }), ...Array.from({ length: 11 }, (_, n) => entry(n + 1, { bytes: n === 10 ? null : 1 }))];
  const dirs = [
    ['/w/shop', state({ entries, others: { count: 3, bytes: 7 } })],
    ['/w/shop/e0', state({ entries: [entry(90, { path: '/w/shop/e0/deep' })] })],
  ];
  const rows = diskSliceRows({ kind: 'project', project }, view(['dir:/w/shop', 'dir:/w/shop/e0'], dirs));
  assert.deepEqual([rows[1].note, rows[1].open, rows[1].key], ['includes projects', true, 'p1|0|/w/shop/e0']);
  assert.deepEqual([rows[2].name, rows[2].depth, rows[2].opens, rows[2].title], ['e90', 2, null, '/w/shop/e0/deep']);
  const more = rows.find((row) => row.opens === 'more:10:/w/shop');
  assert.deepEqual([more.name, more.bytes, more.open], ['5 more', 8, false]);
  assert.equal(rows.at(-1).name, 'lib');
});

test('"N more" opens to the next entries, and says what the folder is doing when there are none yet', () => {
  const entries = Array.from({ length: 12 }, (_, n) => entry(n));
  const open = ['dir:/w/shop', 'more:10:/w/shop', 'more:110:/w/shop'];
  const rows = (status) => diskSliceRows({ kind: 'project', project }, view(open, [['/w/shop', state({ status, entries, others: { count: 3, bytes: 7 } })]]));
  assert.deepEqual(names(rows('ready')).slice(11), ['5 more', 'e10', 'e11', '3 more', 'Empty', 'lib']);
  assert.ok(names(rows('loading')).includes('Measuring…'));
});

test('an open folder with no entries says why, and one not read yet has no rows', () => {
  const inside = (dirs) => names(diskSliceRows({ kind: 'project', project }, view(['dir:/w/shop'], dirs)));
  assert.deepEqual(inside([]), ['shop', 'lib']);
  assert.deepEqual(inside([['/w/shop', state({ status: 'loading' })]]), ['shop', 'Measuring…', 'lib']);
  assert.deepEqual(inside([['/w/shop', state({ status: 'error' })]]), ['shop', 'Could not read it', 'lib']);
  assert.deepEqual(inside([['/w/shop', state()]]), ['shop', 'Empty', 'lib']);
});

test('the other projects open to their folders, and the other files to the disk', () => {
  const others = { kind: 'other-projects', projects: [project] };
  assert.deepEqual(
    diskSliceRows(others, view([])).map((row) => [row.name, row.bytes, row.opens, row.open]),
    [['Shop', 30, 'project:p1', false]],
  );
  assert.deepEqual(
    diskSliceRows(others, view(['project:p1'])).map((row) => [row.name, row.depth]),
    [
      ['Shop', 0],
      ['shop', 1],
      ['lib', 1],
    ],
  );
  const mounted = view([], [['/', state({ entries: [entry(1)] })]], '/');
  assert.deepEqual(names(diskSliceRows({ kind: 'other-files' }, mounted)), ['e1']);
  assert.equal(diskSliceRows({ kind: 'other-files' }, view([])), null);
  assert.equal(diskSliceRows({ kind: 'free' }, mounted), null);
});

/** Folders read with answers the test gives one by one. */
function reader() {
  const asked = [];
  let changes = 0;
  const dirs = new DiskDirs(
    (dir, again, limit) => new Promise((resolve, reject) => asked.push({ dir, again, limit, resolve, reject })),
    () => (changes += 1),
  );
  return { dirs, asked, changes: () => changes, of: (dir) => dirs.snapshot().get(dir) };
}

test('a folder that cannot be read says so, and is asked for again', async () => {
  const { dirs, asked, of } = reader();
  void dirs.load('/a');
  asked[0].resolve({ ok: false });
  await settled();
  assert.deepEqual([of('/a').status, of('/a').entries, of('/a').others], ['error', [], NONE]);
  void dirs.load('/a');
  asked[1].reject(new Error('lost'));
  await settled();
  assert.equal(of('/a').status, 'error');
  void dirs.load('/a');
  asked[2].resolve({ ok: true });
  await settled();
  assert.deepEqual([of('/a').status, of('/a').entries, of('/a').others], ['ready', [], NONE]);
  assert.equal(asked.length, 3);
  const nobody = new DiskDirs(
    () => undefined,
    () => {},
  );
  await nobody.load('/a');
  assert.equal(nobody.snapshot().get('/a').status, 'error');
});

test('a reading is not asked twice while it is recent, and the last one asked for is the one kept', async (t) => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const { dirs, asked, changes, of } = reader();
  void dirs.load('/a');
  void dirs.load('/a');
  assert.equal(asked.length, 1);
  void dirs.load('/a', 110);
  asked[0].resolve({ ok: true, entries: [entry(1)] });
  await settled();
  assert.deepEqual([of('/a').status, changes()], ['loading', 0]);
  asked[1].resolve({ ok: true, entries: [entry(2)], others: { count: 1, bytes: 2 } });
  await settled();
  assert.deepEqual([of('/a').entries[0].name, of('/a').limit, changes()], ['e2', 110, 1]);
  void dirs.load('/a');
  assert.equal(asked.length, 2);
  now += 11 * 60 * 1000;
  void dirs.load('/a');
  assert.deepEqual([asked.length, of('/a').status, of('/a').entries[0].name], [3, 'loading', 'e2']);
});

test('measuring again reads the open folders, as far as they are open, and forgets the others', async () => {
  const { dirs, asked, of } = reader();
  for (const dir of ['/a', '/b', '/mnt']) void dirs.load(dir);
  for (const one of asked) one.resolve({ ok: true });
  await settled();
  const refreshed = dirs.refresh(new Set(['dir:/a', 'more:10:/a', 'disk:other-files']), '/mnt');
  for (const one of asked.slice(3)) one.resolve({ ok: true });
  await refreshed;
  assert.deepEqual(
    asked.slice(3).map((one) => [one.dir, one.again, one.limit]),
    [
      ['/a', true, 110],
      ['/mnt', true, 10],
    ],
  );
  assert.equal(of('/b'), undefined);
});
