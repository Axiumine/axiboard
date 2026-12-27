// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders opened in the disk legend, on the desktop and on the phone
// (shared/src/disk-tree.ts): read once, kept, read again on request, and "N more".
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DiskDirs, diskSliceRows, dirOfRow, entriesShown } from '../../../../shared/src/disk-tree';
import type { DiskDirState, DiskEntry } from '../../../../shared/src/disk-tree';

type Ask = ConstructorParameters<typeof DiskDirs>[0];
type Answer = Awaited<NonNullable<ReturnType<Ask>>>;

const entry = { path: '/a/x', name: 'x', bytes: 5, isDir: false };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});
afterEach(() => {
  vi.useRealTimers();
});

function dirs(ask: Ask) {
  const changed = vi.fn();
  return { dirs: new DiskDirs(ask, changed), changed };
}

/** An answer the test gives when it chooses. */
function pending() {
  let give!: (answer: Answer) => void;
  const promise = new Promise<Answer>((resolve) => {
    give = resolve;
  });
  return { promise, give };
}

const state = (d: DiskDirs, dir: string) => d.snapshot().get(dir);

test('a folder is loading while it is read, then has its entries', async () => {
  const wait = pending();
  const { dirs: d, changed } = dirs(() => wait.promise);
  const reading = d.load('/a');
  expect(state(d, '/a')?.status).toBe('loading');
  expect(changed).not.toHaveBeenCalled();
  wait.give({ ok: true, entries: [entry], others: { count: 2, bytes: 9 } });
  await reading;
  expect(state(d, '/a')).toEqual({ status: 'ready', entries: [entry], others: { count: 2, bytes: 9 }, limit: 10, at: 1_000_000 });
  expect(changed).toHaveBeenCalledTimes(1);
});

test('an answer without entries or others is an empty folder', async () => {
  const { dirs: d } = dirs(() => Promise.resolve({ ok: true }));
  await d.load('/a');
  expect(state(d, '/a')).toMatchObject({ status: 'ready', entries: [], others: { count: 0, bytes: 0 } });
});

test('a refusal, a failure and a window that cannot ask all leave the folder unreadable', async () => {
  const refused = dirs(() => Promise.resolve({ ok: false }));
  await refused.dirs.load('/a');
  expect(state(refused.dirs, '/a')?.status).toBe('error');
  const nothing = dirs(() => Promise.resolve(null));
  await nothing.dirs.load('/a');
  expect(state(nothing.dirs, '/a')?.status).toBe('error');
  const broken = dirs(() => Promise.reject(new Error('gone')));
  await broken.dirs.load('/a');
  expect(state(broken.dirs, '/a')).toMatchObject({ status: 'error', entries: [] });
  const cannot = dirs(() => undefined);
  await cannot.dirs.load('/a');
  expect(state(cannot.dirs, '/a')?.status).toBe('error');
});

test('a recent answer, or one being read, is not asked for again; `again` and an old one are', async () => {
  const ask = vi.fn<Ask>(() => Promise.resolve({ ok: true, entries: [entry] }));
  const { dirs: d } = dirs(ask);
  await d.load('/a');
  await d.load('/a');
  expect(ask).toHaveBeenCalledTimes(1);
  await d.load('/a', 10, true);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(ask).toHaveBeenLastCalledWith('/a', true, 10);
  vi.setSystemTime(1_000_000 + 11 * 60 * 1000);
  await d.load('/a');
  expect(ask).toHaveBeenCalledTimes(3);
  expect(ask).toHaveBeenLastCalledWith('/a', false, 10);
  await Promise.all([d.load('/b'), d.load('/b')]);
  expect(ask).toHaveBeenCalledTimes(4);
});

test('an unreadable folder is asked for again, and a folder read again keeps its entries meanwhile', async () => {
  const first = pending();
  const second = pending();
  const third = pending();
  const queue = [first, second, third];
  const ask = vi.fn<Ask>(() => queue.shift()?.promise);
  const { dirs: d } = dirs(ask);
  const reading = d.load('/a');
  first.give({ ok: false });
  await reading;
  expect(state(d, '/a')?.status).toBe('error');
  const again = d.load('/a');
  second.give({ ok: true, entries: [entry] });
  await again;
  expect(state(d, '/a')?.entries).toEqual([entry]);
  const rereading = d.load('/a', 10, true);
  expect(state(d, '/a')).toMatchObject({ status: 'loading', entries: [entry] });
  third.give({ ok: true, entries: [entry] });
  await rereading;
  expect(state(d, '/a')?.status).toBe('ready');
});

test('a folder forgotten while it is read stays forgotten', async () => {
  const wait = pending();
  const { dirs: d, changed } = dirs(() => wait.promise);
  const reading = d.load('/a');
  await d.refresh(new Set(), null);
  wait.give({ ok: true });
  await reading;
  expect(state(d, '/a')).toBeUndefined();
  expect(changed).not.toHaveBeenCalled();
});

test('after "Measure again" the open folders are read again and the others forgotten', async () => {
  const ask = vi.fn<Ask>(() => Promise.resolve({ ok: true, entries: [entry] }));
  const { dirs: d, changed } = dirs(ask);
  await d.load('/open');
  await d.load('/closed');
  ask.mockClear();
  await d.refresh(new Set(['dir:/open']), null);
  expect(ask).toHaveBeenCalledWith('/open', true, 10);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(state(d, '/closed')).toBeUndefined();
  expect(changed).toHaveBeenCalledTimes(3);
});

test('"Other files" stands for the disk: it is read again with the folders that are open', async () => {
  const ask = vi.fn<Ask>(() => Promise.resolve({ ok: true, entries: [entry] }));
  const { dirs: d } = dirs(ask);
  await d.load('/');
  ask.mockClear();
  await d.refresh(new Set(['disk:other-files']), '/');
  expect(ask.mock.calls).toEqual([['/', true, 10]]);
  await d.refresh(new Set(['disk:other-files']), null);
  expect(state(d, '/'), 'no disk, nothing open').toBeUndefined();
});

test('a legend row opens a folder: its own, the rest of one, or the disk under "Other files"', () => {
  expect(dirOfRow('dir:/work/demo', '/')).toBe('/work/demo');
  expect(dirOfRow('more:110:/work/a:b', '/')).toBe('/work/a:b');
  expect(dirOfRow('disk:other-files', '/')).toBe('/');
  expect(dirOfRow('disk:other-files', null)).toBeNull();
  expect(dirOfRow('disk:project:p1', '/')).toBeNull();
});

test('a folder shows ten entries, and a hundred for each "more" that is open', () => {
  expect(entriesShown(new Set(), '/a')).toBe(10);
  expect(entriesShown(new Set(['more:10:/a']), '/a')).toBe(110);
  expect(entriesShown(new Set(['more:10:/a', 'more:110:/a']), '/a')).toBe(210);
  expect(entriesShown(new Set(['more:110:/a', 'more:10:/b']), '/a'), 'only from the first on').toBe(10);
});

test('a folder that is known is asked for again when more of it is to be shown', async () => {
  const ask = vi.fn<Ask>(() => Promise.resolve({ ok: true, entries: [entry] }));
  const { dirs: d } = dirs(ask);
  await d.load('/a');
  await d.load('/a', 110);
  expect(ask).toHaveBeenLastCalledWith('/a', false, 110);
  await d.load('/a');
  expect(ask, 'fewer are already there').toHaveBeenCalledTimes(2);
  ask.mockClear();
  await d.refresh(new Set(['dir:/a', 'more:10:/a']), null);
  expect(ask.mock.calls, 'measured again as far as it is open').toEqual([['/a', true, 110]]);
});

test('an answer that comes after a later question is left out', async () => {
  const first = pending();
  const second = pending();
  const queue = [first, second];
  const { dirs: d, changed } = dirs(() => queue.shift()?.promise);
  const few = d.load('/a');
  const many = d.load('/a', 110);
  second.give({ ok: true, entries: [entry, entry] });
  await many;
  first.give({ ok: true, entries: [entry] });
  await few;
  expect(state(d, '/a')?.entries).toHaveLength(2);
  expect(changed).toHaveBeenCalledTimes(1);
});

const many = (count: number): DiskEntry[] => Array.from({ length: count }, (_, i) => ({ path: `/a/f${i}`, name: `f${i}`, bytes: i % 2 ? 1 : null, isDir: false }));
const ready = (entries: DiskEntry[], others = { count: 0, bytes: 0 }): DiskDirState => ({ status: 'ready', entries, others, limit: entries.length, at: 0 });
const rowsOf = (folder: DiskDirState, open: string[]) => diskSliceRows({ kind: 'other-files' }, { open: new Set(open), dirs: new Map([['/a', folder]]), mount: '/a' }) ?? [];

test('the entries past the first ten are behind a row that opens', () => {
  const closed = rowsOf(ready(many(10), { count: 115, bytes: 500 }), []);
  expect(closed).toHaveLength(11);
  expect(closed.at(-1)).toMatchObject({ name: '115 more', bytes: 500, opens: 'more:10:/a', open: false, depth: 0 });
});

test('once open it lists a hundred more under it, then what is still left', () => {
  const rows = rowsOf(ready(many(110), { count: 15, bytes: 500 }), ['more:10:/a']);
  expect(rows).toHaveLength(112);
  expect(rows[10]).toMatchObject({ name: '115 more', bytes: 550, opens: 'more:10:/a', open: true });
  expect(rows[11]).toMatchObject({ name: 'f10', opens: null });
  expect(rows[111]).toMatchObject({ name: '15 more', bytes: 500, opens: 'more:110:/a', open: false });
});

test('closed again, it hides what was read', () => {
  const rows = rowsOf(ready(many(125)), []);
  expect(rows).toHaveLength(11);
  expect(rows[10]).toMatchObject({ name: '115 more', bytes: 57, open: false });
});

test('the last ones have nothing after them', () => {
  const rows = rowsOf(ready(many(125)), ['more:10:/a', 'more:110:/a']);
  expect(rows.at(-1)?.name).toBe('f124');
  expect(new Set(rows.map((row) => row.key)).size, 'a key for each row').toBe(rows.length);
});

test('while the rest is read, it says so under the row that was opened', () => {
  const rows = rowsOf({ ...ready(many(10), { count: 5, bytes: 9 }), status: 'loading', limit: 110 }, ['more:10:/a']);
  expect(rows.slice(-2).map((row) => row.name)).toEqual(['5 more', 'Measuring…']);
  expect(rows.at(-1)).toMatchObject({ opens: null, bytes: undefined });
});

test('a folder that is open in two places has rows of its own in each', () => {
  const shared = { path: '/a', name: 'a', bytes: 5, isRoot: false, inside: null, alsoIn: [] };
  const project = (id: string) => ({ id, name: id, status: null, bytes: 5, ringBytes: 5, folders: [shared, { ...shared, path: '/a/x' }] });
  const open = new Set(['project:p1', 'project:p2', 'dir:/a', 'dir:/a/x']);
  const dirs = new Map([
    ['/a', ready([{ path: '/a/x', name: 'x', bytes: 5, isDir: true }])],
    ['/a/x', ready([{ ...entry, path: '/a/x/y' }])],
  ]);
  const rows = diskSliceRows({ kind: 'other-projects', projects: [project('p1'), project('p2')] }, { open, dirs, mount: '/' }) ?? [];
  expect(rows).toHaveLength(12);
  expect(new Set(rows.map((row) => row.key)).size).toBe(12);
});
