// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, jest, test } from '@jest/globals';

import { diskSliceRows, type DiskFolderAnswer } from '@axiboard/shared/disk-tree';
import type { ProjectSize } from '@axiboard/shared/usage-chart';
import { DiskTree, withoutFolders } from '../disk-tree';

// Hoisted above the imports by jest: the hook's module is read without a connection.
jest.mock('@/store/connection', () => ({ request: jest.fn(), useCapability: () => false }));

const answer = (count: number): DiskFolderAnswer => ({
  ok: true,
  entries: Array.from({ length: Math.min(count, 30) }, (_, i) => ({ path: `/work/f${i}`, name: `f${i}`, bytes: 1, isDir: false })),
  others: { count: Math.max(0, 30 - count), bytes: 5 },
});
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

function tree() {
  const asked: [string, boolean, number][] = [];
  const t = new DiskTree((dir, again, limit) => {
    asked.push([dir, again, limit]);
    return Promise.resolve(answer(limit));
  });
  const drawn = jest.fn();
  t.subscribe(drawn);
  return { t, asked, drawn };
}

test('a folder is read when it opens, and closes again', async () => {
  const { t, asked, drawn } = tree();
  t.toggle('dir:/work', '/');
  expect(asked).toEqual([['/work', false, 10]]);
  expect(t.getSnapshot().dirs.get('/work')?.status).toBe('loading');
  await settled();
  expect(t.getSnapshot().dirs.get('/work')?.entries).toHaveLength(10);
  expect(drawn).toHaveBeenCalledTimes(2);
  t.toggle('dir:/work', '/');
  expect(t.getSnapshot().open.size).toBe(0);
  expect(asked).toHaveLength(1);
});

test('the same answer is drawn once: what it shows changes only with a change', () => {
  const { t } = tree();
  expect(t.getSnapshot()).toBe(t.getSnapshot());
});

test('"N more" asks for the next hundred, and a slice with nothing to read asks nothing', async () => {
  const { t, asked } = tree();
  t.toggle('disk:other-files', '/work');
  await settled();
  t.toggle('more:10:/work', '/work');
  await settled();
  expect(asked).toEqual([
    ['/work', false, 10],
    ['/work', false, 110],
  ]);
  t.toggle('disk:project:p1', '/work');
  expect(asked).toHaveLength(2);
});

test('measured again, what is open is read again', async () => {
  const { t, asked } = tree();
  t.toggle('dir:/work', null);
  await settled();
  asked.length = 0;
  await t.refresh(null);
  expect(asked).toEqual([['/work', true, 10]]);
});

test('with a computer that cannot list a folder, projects still open and folders do not', () => {
  const project: ProjectSize = { id: 'p', name: 'Shop', status: null, bytes: 5, ringBytes: 5, folders: [{ path: '/work', name: 'work', bytes: 5, isRoot: true, inside: null, alsoIn: [] }] };
  const rows = diskSliceRows({ kind: 'other-projects', projects: [project] }, { open: new Set(['project:p']), dirs: new Map(), mount: null }) ?? [];
  expect(withoutFolders(rows).map((row) => [row.name, row.opens])).toEqual([
    ['Shop', 'project:p'],
    ['work', null],
  ]);
});
