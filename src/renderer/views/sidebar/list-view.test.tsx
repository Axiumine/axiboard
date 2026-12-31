// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The choices of the one list, the headings of all the sessions, and the switch over the lists.
import { beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { setProjectWindowInfo } from '../../app/shell/window-mode';
import { wireListSwitch } from '../../app/shell/list-switch';
import { ListSwitch } from '../../app/shell/ListSwitch';
import { app } from '../../app/shell/state';
import { mountIsland } from '../../app/mount';
import { groupAllSessions } from '../projects/drawers-model';
import { setListEnv } from '../projects/list-env';
import type { ListEnv } from '../projects/list-env';
import { emptyProjects, listState, setListState, shownView } from './list-view';
import { underHeadings } from './sessions/headings';
import { tabFigures } from './tab-figures';

const session = (sessionId: string, extra: object = {}) => unchecked<never>({ sessionId, modified: new Date().toISOString(), ...extra });
const titles = (groups: { title: string; sessions: unknown[] }[]) => groups.map((group) => [group.title, group.sessions.length]);

beforeEach(() => {
  localStorage.clear();
  setListEnv(
    unchecked<ListEnv>({
      attentionSessions: new Set(['b']),
      activePtyIds: new Set(),
      sessionBusyState: new Map<string, boolean>(),
      sessionSubagentState: new Map<string, boolean>(),
      sessionState: () => 'idle',
      groupState: () => 'idle',
      currentLaunchIndex: () => ({}),
      launchGroupOf: () => ({ key: 'user', label: 'You', last: false }),
    }),
  );
});

test('a choice is kept, and a store that refuses it changes nothing else', () => {
  setListState({ view: 'sessions', showsEmpty: false });
  expect(JSON.parse(must(localStorage.getItem('sidebar.list')))).toMatchObject({ view: 'sessions', showsEmpty: false });
  expect(shownView()).toBe('sessions');
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
  setListState({ view: 'projects' });
  expect(listState.get().view).toBe('projects');
  set.mockRestore();
});

test('the pinned sessions stand first and the archived last, whatever the grouping', () => {
  const all = [session('a', { starred: 1 }), session('b'), session('c', { archived: 1 })];
  expect(titles(groupAllSessions(all, 'track', () => 'General'))).toEqual([
    ['Pinned', 1],
    ['General', 1],
    ['Archived', 1],
  ]);
  expect(titles(groupAllSessions(all, 'time', () => ''))).toEqual([
    ['Pinned', 1],
    ['Now', 1],
    ['Archived', 1],
  ]);
  for (const mode of ['state', 'next', 'launcher']) expect(groupAllSessions(all, mode, () => '').length).toBeGreaterThan(1);
});

test('rows and groups of rows stand under the heading of their group, in its order', () => {
  const row = (id: string) => unchecked<never>({ kind: 'session', id, session: { sessionId: id } });
  const slug = unchecked<never>({ kind: 'slug', id: 'slug', ordered: [{ session: { sessionId: 'x' } }, { session: { sessionId: 'y', starred: 1 } }] });
  const grouping = () => [
    { title: 'Pinned', sessions: [{ sessionId: 'y' }] },
    { title: 'Today', sessions: [{ sessionId: 'a' }, { sessionId: 'b' }] },
  ];
  const { items, headings } = underHeadings([row('a'), row('lost'), slug, row('b')], grouping);
  expect(items.map((item) => item.id)).toEqual(['slug', 'a', 'b', 'lost']);
  expect(headings).toEqual({ slug: { title: 'Pinned', count: 1 }, a: { title: 'Today', count: 2 } });
});

test('the switch changes the view and the choices, and shows the counts', () => {
  document.body.innerHTML = '<div id="sidebar"><div id="sidebar-content"></div><div id="projects-content"></div><div id="session-filters"></div><div id="host"></div></div>';
  mountIsland(must(document.getElementById('host')), <ListSwitch />, { sync: true });
  const click = (selector: string) => must(document.querySelector<HTMLElement>(selector)).click();
  Object.assign(app, { activeTab: 'projects', showArchived: false, sessionListPrefs: { status: 'all', pinned: 'all', order: 'recent', groupByFolders: false } });
  setListState({ view: 'projects', showsEmpty: true, filtersOpen: false });
  const redraw = vi.fn();
  const newSession = vi.fn();
  wireListSwitch({ redraw, newSession });
  click('[data-view="sessions"]');
  expect(redraw).toHaveBeenCalledTimes(1);
  expect(must(document.getElementById('sidebar')).classList.contains('all-sessions')).toBe(true);
  click('#list-filters-btn');
  expect(must(document.getElementById('session-filters')).style.display).toBe('');
  expect(redraw).toHaveBeenCalledTimes(1);
  click('#empty-projects-toggle');
  expect(listState.get().showsEmpty).toBe(false);
  expect(redraw).toHaveBeenCalledTimes(2);
  click('#new-session-btn');
  expect(newSession).toHaveBeenCalled();
  emptyProjects.set(2);
  tabFigures.set({ files: '5', plans: '12' });
  expect(document.getElementById('empty-projects-count')?.textContent).toBe('2');
  expect(document.getElementById('plans-switch-count')?.textContent).toBe('12');
  click('[data-view="projects"]');
  expect(must(document.getElementById('sidebar-content')).style.display).toBe('none');
  emptyProjects.set(0);
  expect(document.getElementById('empty-projects-count')?.textContent).toBe('');
});

test('a group of rows with no pinned one goes by its first, and an empty one stands last without a heading', () => {
  const slug = (id: string, ...rows: string[]) => unchecked<never>({ kind: 'slug', id, ordered: rows.map((sessionId) => ({ session: { sessionId } })) });
  const { items, headings } = underHeadings([slug('empty'), slug('two', 'x', 'y')], () => [{ title: 'Today', sessions: [{ sessionId: 'x' }] }]);
  expect(items.map((item) => item.id)).toEqual(['two', 'empty']);
  expect(Object.keys(headings)).toEqual(['two']);
});

test('the filters left open are open again at the next start, and words that are no choice are dropped', async () => {
  const load = async (saved: string) => {
    localStorage.setItem('sidebar.list', saved);
    vi.resetModules();
    return (await import('./list-view')).listState.get();
  };
  expect((await load('{"filtersOpen":true,"view":"sessions"}')).filtersOpen).toBe(true);
  expect(await load('not words')).toMatchObject({ filtersOpen: false, view: 'projects' });
});

test("a project's window has its list by project only, whatever was chosen", () => {
  setListState({ view: 'sessions' });
  setProjectWindowInfo({ projectId: 'p1' });
  expect(shownView()).toBe('projects');
  setProjectWindowInfo(null);
  expect(shownView()).toBe('sessions');
});
