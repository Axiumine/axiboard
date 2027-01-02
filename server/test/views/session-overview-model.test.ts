// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview without its screen: the choices it keeps, what it remembers, the dock, the layouts of the cards,
// the search and "Filter & view".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Session } from '@axiboard/shared/remote/dto';
import { defaults } from '@axiboard/shared/session-view-model';
import { layoutsIn } from '../../src/ui/pane-layouts';
import { createPreferences } from '../../src/ui/preferences';
import { dockedIds, docking, rekeyDocks, splitInDock, undocking } from '../../src/views/session-overview/dock';
import { askPage, chipsOf, pageSettings, resorts, type Names } from '../../src/views/session-overview/filters';
import { arrange, neighbor, type Grid } from '../../src/views/session-overview/layout';
import { markRestarting } from '../../../src/common/restarting';
import { pageMemory, rekeyPages, releaseEnded, resort, showSession, shownSession, startedOnPage } from '../../src/views/session-overview/memory';
import { emptyText, isGrouped, pageSessions, type Item, type Shown } from '../../src/views/session-overview/model';
import { DEFAULT_PAGE, pagePrefs, prefsOf, type PagePrefs } from '../../src/views/session-overview/prefs';
import { askWhere, foundBy } from '../../src/views/session-overview/search';
import { addChoices, askAdd, askSplit, splitChoices } from '../../src/views/terminal/pane-split';
import { afterStart, askedOptions } from '../../src/views/terminal/after-start';
import { forgetEnded, launchOf, noteLaunch, rekeyLaunch, rememberLaunch } from '../../src/views/terminal/launch-memory';
import { createFakeLink } from '../support/fake-link';
import { fakeDialogs, fakeNavigation } from './support/fakes';

const session = (sessionId: string, extra: Partial<Session> = {}): Session => ({ sessionId, projectPath: '/work/app', ...extra });

test('the choices of a page are read from what is kept, and what is none of them is the default', () => {
  assert.equal(pagePrefs('x'), undefined);
  assert.deepEqual(pagePrefs({}), DEFAULT_PAGE);
  const read = pagePrefs({ view: { includeClosed: true }, mode: 'rows', cols: 99, rows: 0, collapsed: ['a', 3], where: 'last', messages: 'many', dock: { split: 'row', ratio: 0.5, a: { session: 's1' }, b: { cards: true } } });
  assert.deepEqual([read?.view.includeClosed, read?.mode, read?.cols, read?.rows, read?.collapsed, read?.where, read?.messages, dockedIds(read?.dock ?? null)], [true, 'rows', 8, 1, ['a'], 'last', 1, ['s1']]);
  assert.notEqual(prefsOf('all').key, prefsOf('p1').key);
  assert.equal(prefsOf('p1').key, prefsOf('p2').key);
});

test('a page remembers its cards by scope, and they follow a session that got another id', () => {
  const preferences = createPreferences(null);
  const page = pageMemory(preferences, 'all');
  assert.equal(pageMemory(preferences, 'all'), page);
  assert.notEqual(pageMemory(preferences, 'p1'), page);
  page.places.order = new Map([['g', ['old', 'other']]]);
  page.places.held.set('old', session('old'));
  page.state.set((was) => ({ ...was, maximized: 'old', leftOut: new Set(['old']), search: { query: 'q', ids: new Set(['old']) } }));
  startedOnPage(preferences, 'all', 'old');
  rekeyPages(preferences, 'old', 'new');
  const state = page.state.get();
  assert.deepEqual([state.front, state.maximized, [...state.leftOut], [...(state.search?.ids ?? [])]], ['new', null, ['new'], ['new']]);
  assert.deepEqual([page.places.order.get('g'), page.places.held.get('new')?.sessionId, [...page.places.newIds]], [['new', 'other'], 'new', ['new']]);
  const drawn = state.drawn;
  resort(page);
  assert.deepEqual([page.places.order, page.places.groups, page.state.get().drawn], [undefined, undefined, drawn + 1]);
  startedOnPage(preferences, 'p1', 's');
  assert.equal(pageMemory(preferences, 'p1').state.get().search, null);
  rekeyPages(preferences, 'nobody', 'x');
});

test('the session in front of the page on screen is said, and taken back', () => {
  const preferences = createPreferences(null);
  showSession(preferences, 's1');
  assert.equal(shownSession(preferences), 's1');
  showSession(preferences, null);
  assert.equal(shownSession(preferences), undefined);
});

test('sessions are docked beside the cards, split there, taken out, and keep their pane through a rename', () => {
  const one = docking(null, 's1');
  assert.deepEqual([dockedIds(one), dockedIds(docking(one, 's1')), undocking(one, 's1')], [['s1'], ['s1'], null]);
  const preferences = createPreferences(null);
  splitInDock(preferences, 'all', { beside: 's1', added: 's2', side: 'down' });
  assert.deepEqual(dockedIds(preferences.get(prefsOf('all')).dock), ['s1', 's2']);
  rekeyDocks(preferences, 's2', 's9');
  assert.deepEqual(dockedIds(preferences.get(prefsOf('all')).dock), ['s1', 's9']);
  assert.deepEqual(dockedIds(preferences.get(prefsOf('p1')).dock), []);
});

test('the sessions of a page are those read and those it holds; a project has those filed in it and those of its folder', () => {
  const projects = [{ id: 'p', name: 'P', root: '/r/p' }];
  const held = new Map([
    ['gone', session('gone', { projectId: 'p' })],
    ['a', session('a')],
  ]);
  const read = [session('a'), session('b', { projectId: 'p' }), session('c', { projectPath: '/r/p/app' })];
  const ids = (projectId: string | null) => pageSessions(read, held, projectId, projects).map((one) => one.sessionId);
  assert.deepEqual(
    [ids(null), ids('p')],
    [
      ['a', 'b', 'c', 'gone'],
      ['b', 'c', 'gone'],
    ],
  );
});

test('the page says why it shows no session, in the desktop words', () => {
  const view = defaults();
  assert.equal(emptyText(view, true), 'No session matches the search.');
  assert.equal(emptyText(view, false), 'No open sessions.');
  assert.equal(emptyText({ ...view, includeClosed: true }, false), 'No sessions.');
  assert.equal(emptyText({ ...view, filters: { ...view.filters, status: 'running' } }, false), 'No open session matches the filters.');
  assert.equal(emptyText({ ...view, includeClosed: true, filters: { ...view.filters, pinned: 'pinned' } }, false), 'No session matches the filters.');
  assert.deepEqual([isGrouped(view, []), isGrouped({ ...view, group: { by: 'folder' } }, [])], [false, true]);
});

/** A group of `count` cards, named after it; collapsed, its heading alone. */
function group(key: string, count: number, folded = false): Shown {
  const items: Item[] = [];
  const shown: Shown = { key, label: key, kind: 'other', count, older: 0, folded, items };
  if (folded) items.push({ kind: 'folded', key: `folded:${key}`, group: shown });
  else items.push(...Array.from({ length: count }, (_, at): Item => ({ kind: 'older', key: `${key}${at}`, group: shown })));
  return shown;
}

const grid = (more: Partial<Grid> = {}): Grid => ({ mode: 'grid-fit', cols: 2, rows: 2, grouped: false, ...more });
const size = { width: 81, height: 20 };
const placed = (cells: ReturnType<typeof arrange>['cells']) => cells.map(({ item, x, y, width, height }) => `${item.key} ${x},${y} ${width}x${height}`);

test('the fitted grid has pages, and shows the one with the card in front', () => {
  const groups = [group('a', 5)];
  const first = arrange(groups, grid(), { size, at: { front: 'a0', offset: 0 } });
  assert.deepEqual(placed(first.cells), ['a0 0,0 40x10', 'a1 41,0 40x10', 'a2 0,10 40x10', 'a3 41,10 40x10']);
  assert.deepEqual([first.page, first.pages, first.next, first.previous, first.back], [0, 2, 'a4', null, null]);
  const second = arrange(groups, grid(), { size, at: { front: 'a4', offset: 0 } });
  assert.deepEqual([placed(second.cells), second.page, second.next, second.previous, second.back], [['a4 0,0 40x10'], 1, null, 'a0', 'a3']);
  // With nothing of it in front, the page stays where it was, within those there are.
  assert.equal(arrange(groups, grid(), { size, at: { front: null, offset: 7 } }).page, 1);
  assert.deepEqual([neighbor(first, 'a0', 'right'), neighbor(first, 'a1', 'left'), neighbor(first, 'a0', 'down'), neighbor(first, 'a2', 'up')], ['a1', 'a0', 'a2', 'a0']);
  assert.deepEqual([neighbor(first, 'a1', 'right'), neighbor(second, 'a4', 'left'), neighbor(first, 'a0', 'up'), neighbor(first, 'nobody', 'up')], ['a4', 'a3', null, 'a0']);
});

test('headings take a line each and the grouped cards share the rest; a collapsed group is its heading', () => {
  const made = arrange([group('a', 2), group('b', 3, true), group('c', 1)], grid({ grouped: true }), { size, at: { front: 'a0', offset: 0 } });
  assert.deepEqual(placed(made.cells), ['a0 0,1 40x8', 'a1 41,1 40x8', 'folded:b 0,9 81x1', 'c0 0,11 40x8']);
  assert.deepEqual(
    made.headings.map(({ group: heading, y }) => `${heading.key} ${y}`),
    ['a 0', 'c 10'],
  );
  assert.deepEqual([neighbor(made, 'a1', 'down'), neighbor(made, 'folded:b', 'down')], ['folded:b', 'c0']);
});

test('a card is never smaller than a program takes: fewer are shown instead', () => {
  const small = arrange([group('a', 3)], grid({ cols: 8, rows: 6 }), { size: { width: 30, height: 7 }, at: { front: 'a0', offset: 0 } });
  assert.deepEqual([placed(small.cells), small.pages], [['a0 0,0 30x7'], 3]);
  const tiny = arrange([group('a', 2)], grid(), { size: { width: 10, height: 3 }, at: { front: 'a0', offset: 0 } });
  assert.equal(tiny.cells.length, 1);
  assert.equal(arrange([group('a', 2)], grid(), { size: { width: 0, height: 20 }, at: { front: null, offset: 0 } }).cells.length, 0);
  assert.equal(neighbor(arrange([], grid(), { size, at: { front: null, offset: 0 } }), 'a0', 'up'), null);
});

test('the layouts that go down scroll to keep the card in front, and leave no room empty at the end', () => {
  const groups = [group('a', 7)];
  const down = grid({ mode: 'grid-down' });
  const shown = (front: string | null, offset: number) => {
    const made = arrange(groups, down, { size, at: { front, offset } });
    return [made.offset, made.cells.map((cell) => cell.item.key).join(' '), made.next, made.previous];
  };
  assert.deepEqual(shown('a0', 0), [0, 'a0 a1 a2 a3', 'a4', 'a0']);
  assert.deepEqual(shown('a6', 0), [2, 'a4 a5 a6', 'a6', 'a0']);
  assert.deepEqual(shown('a2', 2), [1, 'a2 a3 a4 a5', 'a6', 'a0']);
  assert.deepEqual(shown(null, 9), [2, 'a4 a5 a6', 'a6', 'a0']);
  const rows = arrange(groups, grid({ mode: 'rows' }), { size, at: { front: 'a0', offset: 0 } });
  assert.deepEqual(placed(rows.cells), ['a0 0,0 81x10', 'a1 0,10 81x10']);
  assert.deepEqual([neighbor(rows, 'a0', 'right'), neighbor(rows, 'a1', 'down')], [null, 'a2']);
});

test('the layouts that go across fill columns and scroll sideways', () => {
  const groups = [group('a', 5)];
  const across = grid({ mode: 'grid-across' });
  const first = arrange(groups, across, { size, at: { front: null, offset: 0 } });
  assert.deepEqual(placed(first.cells), ['a0 0,0 40x10', 'a1 0,10 40x10', 'a2 41,0 40x10', 'a3 41,10 40x10']);
  assert.deepEqual([first.next, first.previous], ['a4', 'a0']);
  assert.deepEqual([neighbor(first, 'a0', 'right'), neighbor(first, 'a0', 'down'), neighbor(first, 'a2', 'down')], ['a2', 'a1', 'a3']);
  assert.equal(arrange(groups, across, { size, at: { front: 'a4', offset: 0 } }).offset, 1);
  const columns = arrange(groups, grid({ mode: 'columns', cols: 3 }), { size: { width: 62, height: 20 }, at: { front: 'a0', offset: 2 } });
  assert.deepEqual([placed(columns.cells), columns.offset], [['a0 0,0 20x20', 'a1 21,0 20x20', 'a2 42,0 20x20'], 0]);
  assert.equal(arrange([], across, { size, at: { front: null, offset: 0 } }).cells.length, 0);
});

const NAMES: Names = { projects: [['p', 'Shop']], folders: [['/work/app', 'work/app']], agents: [{ id: 'r', title: 'Reviewer' }] };

const filtered = (filters: Partial<PagePrefs['view']['filters']>): PagePrefs['view'] => ({ ...defaults(), filters: { ...defaults().filters, ...filters } });

test('each filter that hides sessions is a chip that takes it off', () => {
  const view = filtered({ status: 'running', pinned: 'pinned', clis: ['codex', 'claude'], period: 'today', place: { kind: 'folder', path: '/work/app' }, agent: 'r' });
  const chips = chipsOf(view, NAMES);
  assert.deepEqual(
    chips.map((chip) => chip.label),
    ['Open', 'Pinned', 'Codex', 'Claude Code', 'Today', 'work/app', 'Reviewer'],
  );
  assert.deepEqual(chips[2]?.off.filters.clis, ['claude']);
  assert.equal(chips[6]?.off.filters.agent, undefined);
  assert.equal(chips[5]?.off.filters.place, null);
  const named = (filters: Partial<PagePrefs['view']['filters']>) => chipsOf(filtered(filters), NAMES).map((chip) => chip.label);
  assert.deepEqual([named({ place: { kind: 'project', id: 'p' } }), named({ place: { kind: 'project', id: 'x' } }), named({ agent: 'x' }), named({})], [['Shop'], ['Project'], ['Agent'], []]);
});

test('"Filter & view" sets the place and the grid, and puts them back', async () => {
  const ask = async (prefs: PagePrefs, ...script: unknown[]) => askPage(fakeDialogs(...script), prefs, { names: NAMES, inProject: false });
  assert.equal((await ask(DEFAULT_PAGE, 'Columns', '3'))?.cols, 3);
  assert.equal((await ask(DEFAULT_PAGE, 'Rows', '4'))?.rows, 4);
  assert.equal((await ask(DEFAULT_PAGE, 'Layout', 'columns'))?.mode, 'columns');
  assert.deepEqual((await ask(DEFAULT_PAGE, 'Place', 'project:p'))?.view.filters.place, { kind: 'project', id: 'p' });
  assert.deepEqual((await ask(DEFAULT_PAGE, 'Place', 'folder:/work/app'))?.view.filters.place, { kind: 'folder', path: '/work/app' });
  assert.equal((await ask({ ...DEFAULT_PAGE, view: filtered({ place: { kind: 'folder', path: '/work/app' } }) }, 'Place', 'all'))?.view.filters.place, null);
  assert.equal((await ask(DEFAULT_PAGE, 'Status', 'running'))?.view.filters.status, 'running');
  const changed: PagePrefs = { ...DEFAULT_PAGE, view: filtered({ status: 'running' }), cols: 5, mode: 'rows' };
  assert.equal((await ask(changed, 'Reset filters'))?.view.filters.status, 'all');
  assert.deepEqual([(await ask(changed, 'Reset view'))?.cols, (await ask(changed, 'Reset view'))?.mode], [2, 'grid-fit']);
  assert.equal(await ask(DEFAULT_PAGE, null), null);
  assert.equal(await ask(DEFAULT_PAGE, 'Columns', null), null);
  assert.deepEqual(
    pageSettings({ ...DEFAULT_PAGE, view: filtered({ place: { kind: 'project', id: 'p' } }) }, NAMES, true)
      .find((one) => one.title === 'Place')
      ?.choices.map((choice) => choice.title),
    ['All folders', 'Folder: work/app'],
  );
  assert.equal((await ask(DEFAULT_PAGE, 'Layout', 'nothing'))?.mode, 'grid-fit');
});

test('a new filter, sort, grouping or more sessions put the cards in order again', () => {
  const view = defaults();
  assert.equal(resorts(view, view), false);
  assert.equal(resorts(view, { ...view, sort: { by: 'name', dir: 'desc' } }), true);
  assert.equal(resorts(view, { ...view, includeClosed: true }), true);
  assert.equal(resorts(view, { ...view, showArchived: true }), true);
  assert.equal(resorts({ ...view, includeClosed: true }, view), false);
});

test('where the search looks is asked, and how many of the first or the last messages', async () => {
  const asked = async (...script: unknown[]) => askWhere(fakeDialogs(...script), DEFAULT_PAGE);
  assert.equal(await asked(null), undefined);
  assert.deepEqual(await asked('titles'), { where: 'titles', messages: 1 });
  assert.deepEqual(await asked('all'), { where: 'all', messages: 1 });
  assert.deepEqual(await asked('first', '4'), { where: 'first', messages: 4 });
  assert.deepEqual(await asked('last', 'x'), { where: 'last', messages: 1 });
  assert.equal(await asked('last', null), undefined);
});

test('the search finds by title and folder, and by the messages from three characters', async () => {
  const sessions = [session('a', { name: 'Tide table' }), session('b', { projectPath: '/work/tides' }), session('c')];
  const searched = { sessions, projects: [], messages: 2 };
  const link = createFakeLink({ 'search-sessions': ['c', 7], 'search-session-ids': ['a'] });
  const found = async (query: string, where: 'titles' | 'all', from = link) => [...(await foundBy(from, query, { ...searched, where }))];
  assert.deepEqual(await found('tide', 'titles'), ['a', 'b']);
  assert.deepEqual(await found('tide', 'all'), ['a', 'b', 'c']);
  assert.deepEqual(await found('ti', 'all'), ['a', 'b']);
  assert.deepEqual(link.callsOf('search-sessions'), [['tide', { which: 'all', n: 2 }]]);
  assert.deepEqual(await found('zzz', 'all', createFakeLink({ 'search-session-ids': ['a'] }, { missing: ['search-sessions'] })), ['a']);
  assert.deepEqual(await found('zzz', 'all', createFakeLink({ 'search-sessions': 'no list' })), []);
  assert.deepEqual(await found('zzz', 'all', createFakeLink({})), []);
});

test('the launch of a session is kept, follows it, and is let go once it is taken off ended', async () => {
  const preferences = createPreferences(null);
  rememberLaunch(preferences, 'a', { model: 'x', worktree: true });
  rekeyLaunch(preferences, 'a', 'b');
  rekeyLaunch(preferences, 'nobody', 'c');
  assert.deepEqual([launchOf(preferences, 'b'), launchOf(preferences, 'c')], [{ model: 'x' }, undefined]);
  const link = createFakeLink({ 'get-session-states': [{ sessionId: 'on' }, { sessionId: 'off', exited: true }] }, { computer: { 'get-session-launch': { options: { model: 'y' } }, 'forget-session-launch': null } });
  await noteLaunch(link, preferences, 'd');
  assert.deepEqual(launchOf(preferences, 'd'), { model: 'y' });
  link.answer('get-session-launch', null);
  await noteLaunch(link, preferences, 'e');
  assert.equal(launchOf(preferences, 'e'), undefined);
  for (const id of ['on', 'off', 'gone']) await forgetEnded(link, id);
  assert.deepEqual(link.callsOf('forget-session-launch'), [['off'], ['gone']]);
  await forgetEnded(createFakeLink({}), 'off');
});

test('the New session form of a split puts the session beside; of a page, goes back to it', () => {
  const preferences = createPreferences(null);
  const navigation = fakeNavigation();
  assert.equal(afterStart(navigation, preferences, {}), navigation);
  assert.deepEqual([askedOptions({}), askedOptions({ focusOn: { options: '{"model":"x"}' } }), askedOptions({ focusOn: { options: '7' } })], [{}, { model: 'x' }, {}]);
  afterStart(navigation, preferences, { focusOn: { beside: 's1', side: 'down' } }).open('terminal.live', { sessionId: 's2' });
  assert.deepEqual(navigation.opened, [{ viewId: 'terminal.live', target: { sessionId: 's2' } }]);
  assert.ok(layoutsIn(preferences).layoutOf('s2'));
  const back = afterStart(navigation, preferences, { focusOn: { beside: 's1', dock: 'all', stay: 'all' } });
  back.open('terminal.live', { sessionId: 's3' });
  assert.deepEqual([navigation.closed(), dockedIds(preferences.get(prefsOf('all')).dock), pageMemory(preferences, 'all').state.get().front], [1, ['s1', 's3'], 's3']);
  back.open('sessions.list', {});
  assert.equal(navigation.opened.length, 2);
  // One there was no room for beside the others is shown alone.
  afterStart(navigation, preferences, { focusOn: { beside: 's2', side: 'maximized' } }).open('terminal.live', { sessionId: 's4' });
  assert.deepEqual(navigation.opened.at(-1), { viewId: 'terminal.live', target: { sessionId: 's4', focusOn: { split: 'maximize' } } });
});

const CLIS = [
  { id: 'claude', label: 'Claude Code', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: false },
];
const FOLDER = '/work/app';
const STATES = [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's3' }, { sessionId: 'gone', exited: true }];
const FOLDERS = [{ folder: '-work-app', projectPath: FOLDER, sessions: ['s1', 's2', 's3'].map((id) => session(id, { projectId: 'p' })) }];

test('a split starts a session like this one, another CLI, a terminal or a configured one', () => {
  const folders = [
    { path: FOLDER, hint: '' },
    { path: '/work/docs', hint: 'in work/docs' },
  ];
  assert.deepEqual(
    splitChoices(undefined, CLIS, folders).map(({ id, title }) => `${id}: ${title}`),
    ['like: Like this session', 'cli:claude: Claude Code', 'cli:codex: Codex', `terminal:${FOLDER}: Terminal`, 'terminal:/work/docs: Terminal', 'configure:claude: Claude Code, configure…', 'configure:codex: Codex, configure…'],
  );
  assert.equal(splitChoices({ sessionId: 't', projectPath: FOLDER, type: 'terminal' }, [], [])[0]?.detail, 'Terminal');
});

test('add to split offers the open sessions of the project, or all for a session of none', () => {
  assert.deepEqual(addChoices(null, [], { shown: [], projectId: undefined }), []);
  const ids = (projectId: string | undefined) => addChoices(STATES, FOLDERS, { shown: ['s1'], projectId }).map(({ id }) => id);
  assert.deepEqual(
    [ids('p'), ids(undefined)],
    [
      ['s2', 's3'],
      ['s2', 's3'],
    ],
  );
});

test('add to split offers those that only their folder puts in the project too', () => {
  const folders = [{ folder: '-work-app', projectPath: FOLDER, sessions: [session('s2'), session('s3', { projectPath: '/elsewhere' })] }];
  const projects = [{ id: 'p', name: 'App', root: FOLDER }];
  assert.deepEqual(
    addChoices(STATES, folders, { shown: ['s1'], projectId: 'p', projects }).map(({ id }) => id),
    ['s2'],
  );
});

test('an end the user asked for lets a card go; one that died, or a restart, keeps it', () => {
  const preferences = createPreferences(null);
  const { places } = pageMemory(preferences, 'all');
  places.held.set('a', session('a'));
  places.held.set('t', session('t', { type: 'terminal' }));
  const died = { exitCode: 1, signal: undefined, userStopped: false };
  const stopped = { exitCode: 0, signal: 'SIGHUP', userStopped: true };
  releaseEnded(preferences, 'a', died);
  releaseEnded(preferences, 'nobody', stopped);
  const done = markRestarting('a');
  releaseEnded(preferences, 'a', stopped);
  assert.deepEqual([...places.held.keys()], ['a', 't']);
  done();
  releaseEnded(preferences, 'a', stopped);
  releaseEnded(preferences, 't', died);
  assert.deepEqual([...places.held.keys()], []);
  // Resumed with options, a session keeps its place: it is not a new one.
  afterStart(fakeNavigation(), preferences, { focusOn: { resume: 's3', stay: 'all' } }).open('terminal.live', { sessionId: 's3' });
  assert.deepEqual([pageMemory(preferences, 'all').places.newIds.size, pageMemory(preferences, 'all').state.get().front], [0, 's3']);
});

test('a place or an agent that no session has now is still offered, or said', async () => {
  const gone = filtered({ place: { kind: 'folder', path: '/work/gone' }, agent: 'x' });
  const place = pageSettings({ ...DEFAULT_PAGE, view: gone }, NAMES, false).find((one) => one.title === 'Place');
  assert.deepEqual(place?.choices.at(-1), { id: 'folder:/work/gone', title: 'Folder: /work/gone' });
  const other = pageSettings({ ...DEFAULT_PAGE, view: filtered({ place: { kind: 'project', id: 'x' } }) }, NAMES, false).find((one) => one.title === 'Place');
  assert.deepEqual(other?.choices.at(-1), { id: 'project:x', title: 'Project: Project' });
  const dialogs = fakeDialogs(null);
  await askPage(dialogs, { ...DEFAULT_PAGE, view: gone }, { names: NAMES, inProject: false });
  assert.match(JSON.stringify(dialogs.asked[0]?.asked), /Agent: x/);
});

test('a split of a card set up in the form comes back to its page, and one started takes the track', async () => {
  const beside = session('s1', { projectId: 'p', trackId: 'tr' });
  const link = createFakeLink({ 'get-projects': [{ folder: '-work-app', projectPath: FOLDER, sessions: [beside] }], 'get-harnesses': CLIS, 'get-project-tree': { projects: [] }, 'get-session-states': STATES, 'launch-session': { sessionId: 'n' } });
  const navigation = fakeNavigation();
  const shell = { link, navigation, dialogs: fakeDialogs('configure:codex', 'like', null), keysFree: true, showKeys: () => () => undefined };
  const preferences = createPreferences(null);
  const asked = { title: 'Split', beside: 's1', target: {}, side: 'right' as const, dock: 'all' };
  assert.equal(await askSplit(shell, preferences, asked), null);
  assert.deepEqual(navigation.opened[0]?.target.focusOn, { runtime: 'codex', beside: 's1', side: 'right', options: JSON.stringify({ worktree: false }), dock: 'all', stay: 'all' });
  assert.deepEqual(await askSplit(shell, preferences, asked), { sessionId: 'n', projectId: 'p', folder: FOLDER });
  assert.deepEqual(link.callsOf('launch-session'), [[{ mode: 'new', projectPath: FOLDER, projectId: 'p', trackId: 'tr', runtime: 'claude' }]]);
  assert.equal(await askAdd(shell, { shown: ['s1'], target: {} }), null);
  assert.deepEqual(addChoices([{ sessionId: 'ghost' }], [], { shown: [], projectId: undefined }), [{ id: 'ghost', title: 'ghost' }]);
});
