// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions tab lists and in which order: the choices and how they are saved, the filters, the sorts, the cut into
// "shown" and "+ N older", and the one flat list. Pure functions, no window.
import { expect, test } from 'vitest';
import * as list from './session-list';
import type { RenderItem } from './session-list';
import type { SidebarSession } from './types';
import { unchecked } from '../../../../testing/stand-in';

const DAY = 86400000;
const NOW = Date.UTC(2026, 0, 31);
const session = (id: string, daysAgo: number, extra: Partial<SidebarSession> = {}): SidebarSession => ({
  sessionId: id,
  modified: new Date(NOW - daysAgo * DAY).toISOString(),
  ...extra,
});
const item = (id: string, daysAgo: number, extra: Partial<RenderItem> = {}): RenderItem => ({
  sortTime: NOW - daysAgo * DAY,
  pinned: false,
  running: false,
  element: { id },
  ...extra,
});
const ids = (items: RenderItem[]): string[] => items.map((i) => i.element.id);

function memory(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

test("the status and pinned choices come from the shared model and the order choices are the list's own", () => {
  expect(list.sessionStatusFilters().map(([value]) => value)).toContain('running');
  expect(list.sessionPinFilters().map(([value]) => value)).toContain('pinned');
  expect(list.sessionListLazyConstants.SESSION_STATUS_FILTERS()).toBe(list.sessionStatusFilters());
  expect(list.sessionListLazyConstants.SESSION_PIN_FILTERS()).toBe(list.sessionPinFilters());
  expect(list.sessionListChoices('order')).toBe(list.SESSION_ORDERS);
  expect(list.sessionListChoices('status')).toBe(list.sessionStatusFilters());
  expect(list.sessionListChoices('pinned')).toBe(list.sessionPinFilters());
  expect(list.sessionListChoices('toString')).toEqual([]);
  expect(list.sessionListChoices('nothing')).toEqual([]);
});

test('a saved choice is kept when still offered, else the default', () => {
  expect(list.validSessionListChoice('order', 'priority')).toBe('priority');
  expect(list.validSessionListChoice('order', 'oldest')).toBe('recent');
  expect(list.validSessionListChoice('status', null)).toBe('all');
  expect(list.validSessionListChoice('pinned', 'pinned')).toBe('pinned');
});

test('the four choices are read from storage, with defaults for what is missing or stale, or when storage throws', () => {
  expect(list.loadSessionListPrefs(memory())).toEqual(list.SESSION_LIST_DEFAULTS);
  const saved = memory({ 'sessions.status': 'running', 'sessions.pinned': 'bogus', 'sessions.order': 'priority', 'sessions.groupByFolders': '1' });
  expect(list.loadSessionListPrefs(saved)).toEqual({ status: 'running', pinned: 'all', order: 'priority', groupByFolders: true });
  const broken = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {},
  };
  expect(list.loadSessionListPrefs(broken)).toEqual(list.SESSION_LIST_DEFAULTS);
});

test('the choices are saved, and a storage that throws changes nothing', () => {
  const storage = memory();
  list.saveSessionListPrefs(storage, { status: 'stopped', pinned: 'pinned', order: 'priority', groupByFolders: true });
  expect([...storage.store.entries()]).toEqual([
    [list.SESSION_LIST_STORAGE_KEYS.status, 'stopped'],
    [list.SESSION_LIST_STORAGE_KEYS.pinned, 'pinned'],
    [list.SESSION_LIST_STORAGE_KEYS.order, 'priority'],
    [list.SESSION_LIST_STORAGE_KEYS.groupByFolders, '1'],
  ]);
  list.saveSessionListPrefs(storage, { ...list.SESSION_LIST_DEFAULTS });
  expect(storage.store.get(list.SESSION_LIST_STORAGE_KEYS.groupByFolders)).toBe('0');
  expect(() =>
    list.saveSessionListPrefs(
      {
        getItem: () => null,
        setItem: () => {
          throw new Error('full');
        },
      },
      list.SESSION_LIST_DEFAULTS,
    ),
  ).not.toThrow();
});

test('only the status and pinned choices count as a filter', () => {
  expect(list.sessionFiltersActive(list.SESSION_LIST_DEFAULTS)).toBe(false);
  expect(list.sessionFiltersActive({ ...list.SESSION_LIST_DEFAULTS, order: 'priority', groupByFolders: true })).toBe(false);
  expect(list.sessionFiltersActive({ ...list.SESSION_LIST_DEFAULTS, status: 'running' })).toBe(true);
  expect(list.sessionFiltersActive({ ...list.SESSION_LIST_DEFAULTS, pinned: 'pinned' })).toBe(true);
});

test('the sessions that pass the status and pinned choices', () => {
  const sessions = [session('a', 1, { starred: 1 }), session('b', 2), session('c', 3, { starred: 1 })];
  const probes = { isRunning: (id: string) => id !== 'b', needsInput: (id: string) => id === 'c' };
  const pick = (status: string, pinned: string) => list.filterSessionsByPrefs(sessions, { ...list.SESSION_LIST_DEFAULTS, status, pinned }, probes).map((s) => s.sessionId);
  expect(pick('all', 'all')).toEqual(['a', 'b', 'c']);
  expect(pick('running', 'all')).toEqual(['a', 'c']);
  expect(pick('attention', 'all')).toEqual(['c']);
  expect(pick('stopped', 'all')).toEqual(['b']);
  expect(pick('all', 'pinned')).toEqual(['a', 'c']);
  expect(pick('all', 'unpinned')).toEqual(['b']);
});

test('sessions sort by time alone, or with running and pinned first; the list given is left as it was', () => {
  const sessions = [session('old', 9), session('new', 1), session('pinned', 5, { starred: 1 }), session('busy', 7)];
  const running = (id: string) => id === 'busy';
  expect(list.sortSessionsByOrder(sessions, 'recent', running).map((s) => s.sessionId)).toEqual(['new', 'pinned', 'busy', 'old']);
  expect(list.sortSessionsByOrder(sessions, 'priority', running).map((s) => s.sessionId)).toEqual(['busy', 'pinned', 'new', 'old']);
  expect(sessions.map((s) => s.sessionId)).toEqual(['old', 'new', 'pinned', 'busy']);
});

test('render items sort by the chosen order when asked to, or when there is no earlier order', () => {
  const items = [item('a', 5), item('b', 1, { running: true }), item('c', 9, { pinned: true }), item('d', 2)];
  expect(ids(list.orderRenderItems(items, { order: 'recent', resort: true }))).toEqual(['b', 'd', 'a', 'c']);
  expect(ids(list.orderRenderItems(items, { order: 'priority', resort: true }))).toEqual(['b', 'c', 'd', 'a']);
  expect(ids(list.orderRenderItems(items, { order: 'recent', previousIds: null }))).toEqual(['b', 'd', 'a', 'c']);
  expect(ids(list.orderRenderItems(items, { order: 'priority' }))).toEqual(['b', 'c', 'd', 'a']);
  expect(ids(items)).toEqual(['a', 'b', 'c', 'd']);
});

test('with an earlier order, rows keep their places and the new ones go on top, newest first', () => {
  const items = [item('a', 5), item('b', 1), item('n1', 3), item('c', 9), item('n2', 2)];
  expect(ids(list.orderRenderItems(items, { order: 'recent', previousIds: ['c', 'a', 'b', 'gone'] }))).toEqual(['n2', 'n1', 'c', 'a', 'b']);
  expect(ids(list.orderRenderItems([item('x', 1)], { order: 'recent', previousIds: [] }))).toEqual(['x']);
});

test('the list is cut into what shows and the "+ N older" rest: running and pinned always show', () => {
  const items = [item('run', 90, { running: true }), item('pin', 80, { pinned: true }), item('a', 1), item('b', 2), item('c', 3), item('old', 40)];
  const cut = list.truncateRenderItems(items, { showAll: false, visibleCount: 4, maxAgeDays: 30, now: NOW });
  expect(ids(cut.visible)).toEqual(['run', 'pin', 'a', 'b']);
  expect(ids(cut.older)).toEqual(['c', 'old']);
  // Running and pinned rows take places too.
  expect(ids(list.truncateRenderItems(items, { showAll: false, visibleCount: 2, maxAgeDays: 30, now: NOW }).visible)).toEqual(['run', 'pin']);
  expect(list.truncateRenderItems(items, { showAll: true, visibleCount: 0, maxAgeDays: 0 })).toEqual({ visible: items, older: [] });
});

test('a list with nothing to show shows its older rows; an empty one stays empty; the default time is now', () => {
  const stale = [item('x', 90), item('y', 100)];
  const cut = list.truncateRenderItems(stale, { showAll: false, visibleCount: 5, maxAgeDays: 30, now: NOW });
  expect(ids(cut.visible)).toEqual(['x', 'y']);
  expect(cut.older).toEqual([]);
  expect(list.truncateRenderItems([], { showAll: false, visibleCount: 5, maxAgeDays: 30 })).toEqual({ visible: [], older: [] });
  const fresh = [{ ...item('f', 0), sortTime: Date.now() }];
  expect(ids(list.truncateRenderItems(fresh, { showAll: false, visibleCount: 1, maxAgeDays: 1 }).visible)).toEqual(['f']);
});

test("a folder's label for a row of the flat list", () => {
  expect(list.sessionFolderLabel(null)).toBe('');
  expect(list.sessionFolderLabel(undefined)).toBe('');
  expect(list.sessionFolderLabel('/home/u/repo/.claude/worktrees/feat-x')).toBe('repo/feat-x');
  expect(list.sessionFolderLabel('/home/u/repo/.claude/worktrees/feat-x/')).toBe('repo/feat-x');
  expect(list.sessionFolderLabel('/.claude/worktrees/solo')).toBe('worktrees/solo');
  expect(list.sessionFolderLabel('//.claude/worktrees/x')).toBe('//x');
  expect(list.sessionFolderLabel('/home/u/repo', 'Demo project')).toBe('Demo project');
  expect(list.sessionFolderLabel('/home/u/repo/.claude/worktrees/w', 'Demo')).toBe('repo/w');
  expect(list.sessionFolderLabel('/home/u/repo')).toBe('u/repo');
  expect(list.sessionFolderLabel('C:\\Users\\u\\repo')).toBe('u/repo');
  expect(list.sessionFolderLabel('/')).toBe('');
});

test('the flat list is one folder of every session once, each with the place it lives', () => {
  const folders = [
    { projectPath: '/a', sessions: [session('s1', 1), session('s2', 2)] },
    { projectPath: '/b', sessions: [session('s2', 2), session('s3', 3)] },
  ];
  const flat = list.flatSessionsFolder(folders, (path) => `label${path}`);
  expect(flat.projectPath).toBe(list.FLAT_SESSIONS_KEY);
  expect(flat.sessions.map((s) => s.sessionId)).toEqual(['s1', 's2', 's3']);
  expect([...unchecked<Map<string, string>>(flat.folderLabels)]).toEqual([
    ['s1', 'label/a'],
    ['s2', 'label/a'],
    ['s3', 'label/b'],
  ]);
  expect(list.flatSessionsFolder([], () => '').sessions).toEqual([]);
});
