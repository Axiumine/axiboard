// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { addLocalOpened, copyFileName, loadLocalOpened, LOCAL_OPENED_PREF, MAX_LOCAL_OPENED, removeLocalOpened, saveLocalOpened, type LocalOpened } from '../local-opened';

const mockPrefs: Record<string, unknown> = {};
jest.mock('@/store/prefs', () => ({
  loadPrefs: () => mockPrefs,
  savePrefs: (patch: Record<string, unknown>) => Object.assign(mockPrefs, patch),
}));
jest.mock('expo-file-system', () => ({ File: class {}, Directory: class {}, Paths: { document: { uri: 'doc' } } }));

const entry = (uri: string, at = '2026-12-08T10:00:00.000Z'): LocalOpened => ({ uri, name: 'notes.md', openedAt: at, bookmark: null, persisted: false, copy: `doc/opened/${uri.length}.md` });

describe('the files opened on this phone', () => {
  it('opening the same uri again moves it to the top', () => {
    let list = addLocalOpened([], entry('content://a/1'));
    list = addLocalOpened(list, entry('content://a/2'));
    list = addLocalOpened(list, entry('content://a/1', '2026-12-08T11:00:00.000Z'));
    expect(list.map((e) => e.uri)).toEqual(['content://a/1', 'content://a/2']);
    expect(list[0].openedAt).toBe('2026-12-08T11:00:00.000Z');
  });

  it(`the history keeps the ${MAX_LOCAL_OPENED} most recent`, () => {
    let list: LocalOpened[] = [];
    for (let i = 0; i <= MAX_LOCAL_OPENED; i++) list = addLocalOpened(list, entry(`content://a/${i}`));
    expect(list).toHaveLength(MAX_LOCAL_OPENED);
    expect(list.some((e) => e.uri === 'content://a/0')).toBe(false);
    expect(removeLocalOpened(list, `content://a/${MAX_LOCAL_OPENED}`)).toHaveLength(MAX_LOCAL_OPENED - 1);
  });

  it('the copy name is stable for a uri', () => {
    expect(copyFileName('content://a/1', 'notes.md')).toBe(copyFileName('content://a/1', 'notes.md'));
    expect(copyFileName('content://a/1', 'notes.md')).not.toBe(copyFileName('content://a/2', 'notes.md'));
    expect(copyFileName('content://a/1', 'a/b:c.md')).toMatch(/^[0-9a-f]{8}-a_b_c\.md$/);
  });

  it('invalid saved entries are dropped', () => {
    mockPrefs[LOCAL_OPENED_PREF] = [entry('content://a/1'), { uri: 3 }, 'x', { ...entry('content://a/2'), openedAt: 'not a date' }];
    expect(loadLocalOpened().map((e) => e.uri)).toEqual(['content://a/1']);
    saveLocalOpened([entry('content://a/3')]);
    expect(loadLocalOpened().map((e) => e.uri)).toEqual(['content://a/3']);
  });
});
