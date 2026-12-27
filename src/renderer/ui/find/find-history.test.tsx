// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the find bars remember (find-history.ts): read once from localStorage by kind, whatever is stored there, and kept short.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const KEY = 'editorFindHistory:find';

/** A fresh copy of the module: the lists it read stay in it. */
async function load() {
  vi.resetModules();
  return import('./find-history');
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

test('a list that is stored is read once, without what is not text', async () => {
  localStorage.setItem(KEY, JSON.stringify(['one', 2, null, 'three']));
  const { readHistory } = await load();
  expect(readHistory('find')).toEqual(['one', 'three']);
  localStorage.setItem(KEY, '[]');
  expect(readHistory('find')).toEqual(['one', 'three']);
});

test('what is stored but is not a list, or cannot be read, is an empty list', async () => {
  localStorage.setItem(KEY, '{"a":1}');
  const { readHistory } = await load();
  expect(readHistory('find')).toEqual([]);
  localStorage.setItem('editorFindHistory:replace', '{not json');
  expect(readHistory('replace')).toEqual([]);
  expect(readHistory('never-stored')).toEqual([]);
});

test('a value goes to the end once, is kept, and the list has a limit', async () => {
  const { HISTORY_LIMIT, pushHistory, readHistory } = await load();
  pushHistory('find', '');
  expect(localStorage.getItem(KEY)).toBeNull();
  pushHistory('find', 'a');
  pushHistory('find', 'b');
  pushHistory('find', 'a');
  expect(readHistory('find')).toEqual(['b', 'a']);
  expect(JSON.parse(localStorage.getItem(KEY) ?? '[]')).toEqual(['b', 'a']);
  for (let i = 0; i < HISTORY_LIMIT + 5; i++) pushHistory('find', `v${i}`);
  expect(readHistory('find')).toHaveLength(HISTORY_LIMIT);
  expect(readHistory('find').at(-1)).toBe(`v${HISTORY_LIMIT + 4}`);
});

test('a page that cannot store keeps the list in memory', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
  const { pushHistory, readHistory } = await load();
  pushHistory('find', 'kept');
  expect(readHistory('find')).toEqual(['kept']);
});
