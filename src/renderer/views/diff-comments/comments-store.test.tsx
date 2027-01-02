// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the comments on a diff are kept: on the disk, by project, for every window, and what happens when the disk has
// something else or takes nothing.
// Run: npx vitest run src/renderer/views/diff-comments/comments-store.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { COMMENTS_MAX } from '../../../common/diff-comments';
import { commentsStore, forgetGoneProjects, resetStores, type KeptComment } from './comments-store';

const KEY = 'diffComments:p1';
const comment = (id: string, more: Partial<KeptComment> = {}): KeptComment => ({ id, repo: '/srv/shop', path: 'a.ts', where: 'unstaged', old: null, new: [3, 4], code: '+a\n+b', more: 0, before: null, after: 'c', text: `text of ${id}`, at: 1, ...more });
const ids = (projectId = 'p1'): string[] =>
  commentsStore(projectId)
    .list()
    .map((one) => one.id);
const onDisk = (): unknown => JSON.parse(localStorage.getItem(KEY) ?? 'null');
/** Another window writes: the value is on the disk, and this window is told. */
function elsewhere(value: string | null): void {
  if (value === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, value);
  window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: value }));
}

beforeEach(() => {
  localStorage.clear();
  resetStores();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const PROOF = { base: 'aaaaaaa', file: 'bbbbbbb', at: 3, up: ['a'], down: [], within: ['f() {'], hasAdded: true, isAtAlone: true, isSole: false };

test('a comment is there after the window was closed and opened again', () => {
  const named = { ...PROOF, head: { names: ['[a]'], isReached: true, moved: [] } };
  const kept = comment('one', { nth: [1, 3], beyond: 2, from: 'b.ts', draft: 'half a', put: { sessionId: 's1', title: 'Fix the cart', at: 5 }, proof: named });
  expect(commentsStore('p1').save(kept)).toBe(true);
  resetStores();
  expect(commentsStore('p1').list()).toEqual([kept]);
  expect(ids('p2')).toEqual([]);
});

test('a comment is changed in its place, and taken away', () => {
  const store = commentsStore('p1');
  store.save(comment('one'));
  store.save(comment('two'));
  store.save(comment('one', { text: 'new words' }));
  expect(store.list().map((one) => one.text)).toEqual(['new words', 'text of two']);
  store.remove('one');
  expect(ids()).toEqual(['two']);
  store.remove('two');
  // Nothing is left behind once there is nothing to keep.
  expect(localStorage.getItem(KEY)).toBeNull();
});

test('a comment is marked with the prompt it is in, as it is now, and not when it is gone', () => {
  const store = commentsStore('p1');
  store.save(comment('one'));
  store.save(comment('two'));
  store.mark('one', { sessionId: 's1', title: 'Fix the cart', at: 7 });
  store.mark('gone', { sessionId: 's1', title: 'Fix the cart', at: 7 });
  expect(store.list()).toEqual([comment('one', { put: { sessionId: 's1', title: 'Fix the cart', at: 7 } }), comment('two')]);
});

test('whoever listens is told of a change here and in another window', () => {
  const store = commentsStore('p1');
  const heard = vi.fn();
  const stop = store.subscribe(heard);
  store.save(comment('one'));
  expect(heard).toHaveBeenCalledTimes(1);
  elsewhere(JSON.stringify([comment('one'), comment('two')]));
  expect(heard).toHaveBeenCalledTimes(2);
  expect(ids()).toEqual(['one', 'two']);
  window.dispatchEvent(new StorageEvent('storage', { key: 'another' }));
  expect(heard).toHaveBeenCalledTimes(2);
  // The whole storage was cleared: no key is named.
  localStorage.clear();
  window.dispatchEvent(new StorageEvent('storage', { key: null }));
  expect(ids()).toEqual([]);
  stop();
  store.save(comment('three'));
  expect(heard).toHaveBeenCalledTimes(3);
});

test('a change starts from what is on the disk now, which another window may have just written', () => {
  const store = commentsStore('p1');
  store.save(comment('one'));
  localStorage.setItem(KEY, JSON.stringify([comment('one'), comment('two')]));
  store.save(comment('three'));
  expect(ids()).toEqual(['one', 'two', 'three']);
});

test('what is no list of comments is read as what can be read of it', () => {
  for (const broken of ['{', '7', 'null', '{"a":1}']) {
    elsewhere(broken);
    expect(ids(), broken).toEqual([]);
  }
  const wrong = [
    null,
    7,
    {},
    { ...comment('x'), id: 7 },
    { ...comment('x'), where: 'commit' },
    { ...comment('x'), nth: 1 },
    { ...comment('x'), nth: null },
    { ...comment('x'), beyond: 0.5 },
    { ...comment('x'), beyond: '1' },
    { ...comment('x'), new: [1] },
    { ...comment('x'), old: null, new: null },
    { ...comment('x'), more: 'a' },
    { ...comment('x'), before: 7 },
    { ...comment('x'), at: null },
    { ...comment('x'), from: 7 },
    { ...comment('x'), draft: 7 },
    { ...comment('x'), put: { sessionId: 's' } },
    { ...comment('x'), put: { sessionId: 's', title: 't' } },
    { ...comment('x'), put: 7 },
    { ...comment('x'), proof: 7 },
    { ...comment('x'), proof: { ...PROOF, base: 7 } },
    { ...comment('x'), proof: { ...PROOF, at: 1.5 } },
    { ...comment('x'), proof: { ...PROOF, up: [7] } },
    { ...comment('x'), proof: { ...PROOF, within: 'a' } },
    { ...comment('x'), proof: { ...PROOF, isSole: 'no' } },
    { ...comment('x'), proof: { ...PROOF, head: 7 } },
    { ...comment('x'), proof: { ...PROOF, head: { names: [7], isReached: true, moved: [] } } },
    { ...comment('x'), proof: { ...PROOF, head: { names: [], isReached: 'yes', moved: [] } } },
    { ...comment('x'), proof: { ...PROOF, head: { names: [], isReached: true } } },
  ];
  elsewhere(JSON.stringify([...wrong, comment('good'), comment('branch', { where: 'branch' })]));
  expect(ids()).toEqual(['good', 'branch']);
});

test('what this version does not know, as a later one may write, is kept as it is through every change', () => {
  const later = { ...comment('later'), where: 'commit', base: 'main' };
  elsewhere(JSON.stringify([later, comment('one'), 7]));
  const store = commentsStore('p1');
  expect(ids()).toEqual(['one']);
  store.save(comment('two'));
  expect(ids()).toEqual(['one', 'two']);
  expect(onDisk()).toEqual([comment('one'), comment('two'), later, 7]);
  // While the disk takes nothing too.
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  store.save(comment('three'));
  full.mockRestore();
  store.remove('two');
  expect(onDisk()).toEqual([comment('one'), comment('three'), later, 7]);
  // The last one this version knows is not the last one there is.
  store.remove('one');
  store.remove('three');
  expect(ids()).toEqual([]);
  expect(onDisk()).toEqual([later, 7]);
});

test('when the disk takes nothing the comments stay on screen, it is said, and they are written once it does', () => {
  const store = commentsStore('p1');
  store.save(comment('one'));
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  store.save(comment('two'));
  store.save(comment('three'));
  expect(ids()).toEqual(['one', 'two', 'three']);
  expect(store.problem()).toMatch(/not saved/);
  // What another window writes meanwhile does not take them away.
  window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
  expect(ids()).toEqual(['one', 'two', 'three']);
  full.mockRestore();
  store.remove('two');
  expect(store.problem()).toBe('');
  expect(onDisk()).toEqual([comment('one'), comment('three')]);
});

test('a window that cannot read its storage starts with no comment', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError');
  });
  expect(ids()).toEqual([]);
});

test('a project has so many comments and no more; those there can still be changed', () => {
  localStorage.setItem(KEY, JSON.stringify(Array.from({ length: COMMENTS_MAX }, (_, i) => comment(`c${i}`))));
  const store = commentsStore('p1');
  expect(store.save(comment('more'))).toBe(false);
  expect(store.list()).toHaveLength(COMMENTS_MAX);
  expect(store.save(comment('c0', { text: 'new words' }))).toBe(true);
  store.remove('c0');
  expect(store.save(comment('more'))).toBe(true);
});

test('the comments of projects that are gone are taken away, asking for the projects only when there may be some', async () => {
  const projects = vi.fn<() => Promise<{ id: string }[] | null>>();
  localStorage.setItem(KEY, '[]');
  localStorage.setItem('other', 'x');
  await forgetGoneProjects('p1', projects);
  expect(projects).not.toHaveBeenCalled();
  for (const id of ['p2', 'p3']) localStorage.setItem(`diffComments:${id}`, '[]');
  // A list that could not be read, or that has not the project on screen, says nothing of the others.
  projects
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce([{ id: 'p2' }])
    .mockRejectedValueOnce(new Error('no'));
  for (let i = 0; i < 3; i++) await forgetGoneProjects('p1', projects);
  expect(localStorage).toHaveLength(4);
  projects.mockResolvedValueOnce([{ id: 'p1' }, { id: 'p3' }]);
  await forgetGoneProjects('p1', projects);
  expect(new Set(Object.keys(localStorage))).toEqual(new Set([KEY, 'diffComments:p3', 'other']));
  projects.mockClear();
  await forgetGoneProjects('p1', projects);
  expect(projects).not.toHaveBeenCalled();
});
