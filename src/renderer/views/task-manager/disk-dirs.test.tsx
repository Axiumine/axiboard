// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders opened in the disk legend: read once, kept, read again on request.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DiskDirs, dirOfRow, isDirOpen } from './disk-dirs';

type Ask = ConstructorParameters<typeof DiskDirs>[0];
type Answer = Awaited<NonNullable<ReturnType<Ask>>>;

const entry = { path: '/a/x', name: 'x', bytes: 5, isDir: false };

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
afterEach(() => { vi.useRealTimers(); });

function dirs(ask: Ask) {
  const changed = vi.fn();
  return { dirs: new DiskDirs(ask, changed), changed };
}

/** An answer the test gives when it chooses. */
function pending() {
  let give!: (answer: Answer) => void;
  const promise = new Promise<Answer>((resolve) => { give = resolve; });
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
  expect(state(d, '/a')).toEqual({ status: 'ready', entries: [entry], others: { count: 2, bytes: 9 }, at: 1_000_000 });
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
  await d.load('/a', true);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(ask).toHaveBeenLastCalledWith('/a', true);
  vi.setSystemTime(1_000_000 + 11 * 60 * 1000);
  await d.load('/a');
  expect(ask).toHaveBeenCalledTimes(3);
  expect(ask).toHaveBeenLastCalledWith('/a', false);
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
  const rereading = d.load('/a', true);
  expect(state(d, '/a')).toMatchObject({ status: 'loading', entries: [entry] });
  third.give({ ok: true, entries: [entry] });
  await rereading;
  expect(state(d, '/a')?.status).toBe('ready');
});

test('a folder forgotten while it is read stays forgotten', async () => {
  const wait = pending();
  const { dirs: d, changed } = dirs(() => wait.promise);
  const reading = d.load('/a');
  await d.refresh(() => false);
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
  await d.refresh(dir => dir === '/open');
  expect(ask).toHaveBeenCalledWith('/open', true);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(state(d, '/closed')).toBeUndefined();
  expect(changed).toHaveBeenCalledTimes(3);
});

test('a legend row opens a folder: its own, or the disk under "Other files"', () => {
  expect(dirOfRow('dir:/work/demo', '/')).toBe('/work/demo');
  expect(dirOfRow('disk:other-files', '/')).toBe('/');
  expect(dirOfRow('disk:other-files', null)).toBeNull();
  expect(dirOfRow('disk:project:p1', '/')).toBeNull();
});

test('a folder is open when its row is, or when it is the disk and "Other files" is', () => {
  expect(isDirOpen(new Set(['dir:/work/demo']), '/work/demo', '/')).toBe(true);
  expect(isDirOpen(new Set(['disk:other-files']), '/', '/')).toBe(true);
  expect(isDirOpen(new Set(['disk:other-files']), '/work/demo', '/')).toBe(false);
  expect(isDirOpen(new Set(), '/', '/')).toBe(false);
});
