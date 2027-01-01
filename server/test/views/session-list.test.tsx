// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions list: its rows, its filters, its search, and the view with a fake engine.
import { viewIn } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Session } from '@axiboard/shared/remote/dto';
import { VIEWS } from '../../src/views/sessions/index';
import type { ViewDefinition } from '../../src/ui/contract';
import { STATE_MARKS } from '../../src/ui/sidebar-model';
import { DEFAULT_CHOICES, listChoices, listPreference } from '../../src/views/sessions/list-choices';
import { chipsOfList, namesOf, resetFilters, settingsOfList } from '../../src/views/sessions/list-filter';
import { isRunning, movedPinned, sessionList, type ListFacts, type ListOptions, type RowExtras } from '../../src/views/sessions/list-model';
import { listRow, markOf, rowDetail } from '../../src/views/sessions/list-rows';
import { createFakeLink } from '../support/fake-link';
import { answer, pause, titleOfDialog } from './screen';
import { ago, choicesOf, DAYS, listEngine, session } from './support/lists';
import { fakeDialogs } from './support/fakes';
import { renderView } from './support/screens';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);
const NOW = Date.now();
const live = { busy: false, attention: false, exited: false, starting: false };

const sessions: Session[] = [
  session('a', 'Alpha', { modified: ago(60), starred: 1, projectId: 'p1', trackId: 't1' }),
  session('b', 'Beta', { modified: ago(120), projectId: 'p1', agentId: 'ag', agentName: 'Reviewer', messageCount: 12, scheduleId: 's1' }),
  session('c', 'Gamma', { projectPath: '/code/api', modified: ago(DAYS), runtime: 'codex', archived: 1 }),
  session('d', 'Delta', { projectPath: '/code/api', modified: ago(30), launchedBy: 'a', squadName: 'dev' }),
  session('e1', 'Export', { projectPath: '/code/api', modified: ago(10), slug: 'export' }),
  session('e2', 'Export before', { projectPath: '/code/api', modified: ago(20), slug: 'export' }),
  session('old', 'Old', { projectPath: '/code/api', modified: ago(10 * DAYS) }),
];

const facts: ListFacts = {
  projects: [{ id: 'p1', name: 'Web', root: '/code/web' }],
  live: { a: { ...live, busy: true, busySince: NOW - 44_000 }, b: { ...live, quiet: { workingSince: NOW - 600_000, since: NOW - 600_000 } } },
  notices: { ready: new Set(['b', 'd']), attention: new Set() },
  reviewing: new Set(),
  launches: new Map(sessions.map((one) => [one.sessionId, one])),
  later: { c: { until: '2999-12-25T09:00:00Z', note: '' } },
  pullRequests: { a: [{ url: 'u', repo: 'o/r', number: 7, title: '', isDraft: false, review: null, checks: null, state: 'OPEN', readAt: NOW }] },
};

const all = { ...DEFAULT_CHOICES.view, showArchived: true };
const options: ListOptions = { inProject: false, searchIds: null, now: NOW };
const keys = (more: Partial<ListOptions> = {}, shown = all): string[] => sessionList(sessions, shown, facts, { ...options, ...more }).rows.map((row) => row.key);

test('a row for each session, one for each closed conversation, and those set aside under Later', () => {
  assert.deepEqual(keys(), ['g:__all__', 'a', 'e1', 'd', 'b', 'old', 'g:later', 'c']);
  const list = sessionList(sessions, all, facts, options);
  assert.equal(list.running, 2);
  assert.deepEqual(
    list.found.map((one) => one.sessionId),
    ['a', 'b'],
  );
  assert.deepEqual(keys({ searchIds: new Set(['c']) }), ['c']);
  assert.deepEqual(keys({ open: new Set(['earlier:e1']) }).slice(2, 4), ['e1', 'e2']);
  assert.deepEqual(keys({ collapsed: ['__all__'] }), ['g:__all__', 'g:later', 'c']);
  assert.deepEqual(keys({ leftOut: new Set(['a', 'e1', 'e2', 'd', 'b', 'old']) }), ['g:later', 'c']);
});

test('old closed sessions wait behind "+ N older" until asked for', () => {
  const limits = { visibleCount: 2, maxAgeDays: 3 };
  assert.deepEqual(keys({ limits }), ['g:__all__', 'a', 'e1', 'd', 'b', 'older:__all__', 'g:later', 'c']);
  assert.deepEqual(keys({ limits, open: new Set(['older:__all__']) }), ['g:__all__', 'a', 'e1', 'd', 'b', 'older:__all__', 'old', 'g:later', 'c']);
});

test('several agents, places and the tracks', () => {
  assert.deepEqual(keys({ agents: ['ag'] }), ['b']);
  assert.deepEqual(keys({ places: [{ kind: 'project', id: 'p1' }] }), ['a', 'b']);
  assert.deepEqual(keys({ places: [{ kind: 'folder', path: '/code/web' }] }), ['a', 'b']);
  const tracked = keys({ tracks: new Map([['t1', 'API']]) });
  assert.deepEqual(tracked.slice(0, 2), ['g:t1', 'a']);
  assert.ok(tracked.includes('g:general'));
  // A second draw keeps the places it is given.
  const first = sessionList(sessions, all, facts, options);
  assert.deepEqual(keys({ order: first.places.order, groups: first.places.groups }), keys());
});

test('in a project the pinned ones come first, and move among themselves', () => {
  const own = sessions.slice(0, 2);
  const list = sessionList(own, all, facts, { ...options, inProject: true });
  assert.deepEqual(
    list.rows.map((row) => row.key),
    ['g:pinned', 'a', 'g:__all__', 'b'],
  );
  assert.equal(movedPinned(list.rows, 'a', 1), null);
  assert.equal(movedPinned(list.rows, 'b', 1), null);
  const two = sessionList([...own, session('p', 'Pinned too', { starred: 1, pinRank: 5, projectId: 'p1', modified: ago(1) })], all, facts, { ...options, inProject: true });
  const ids = movedPinned(two.rows, 'a', two.rows[1]?.key === 'a' ? 1 : -1);
  assert.equal(ids?.length, 2);
  assert.equal(sessionList([], all, facts, { ...options, inProject: true }).rows.length, 0);
  // Pinned whatever the grouping; what is set aside stays under Later.
  const byCli = sessionList([...own, session('w', 'Waits', { projectId: 'p1' })], { ...all, group: { by: 'cli' } }, { ...facts, later: { w: { until: '2999-01-01T00:00:00Z', note: '' } } }, { ...options, inProject: true });
  assert.deepEqual(
    byCli.rows.map((row) => row.key),
    ['g:pinned', 'a', 'g:claude', 'b', 'g:later', 'w'],
  );
});

const extras: RowExtras = {
  conflicts: {
    a: [
      { file: 'orders.ts', path: '/code/web/orders.ts', by: 'Refactor', how: 'changed' },
      { file: 'x.ts', path: '/code/web/x.ts', by: 'Other', how: 'claimed' },
    ],
    b: [{ file: 'y.ts', path: '/code/web/y.ts', by: 'Fix', how: 'changed' }],
  },
  memory: new Map([['a', 3 * 1024 * 1024]]),
  branches: { '/code/api': 'feat/x' },
  continued: new Set(['e1', 'd']),
  messages: true,
};

test('a row says the facts of its session, and keeps those that matter most where it is narrow', () => {
  const rich = { ...facts, extras };
  const detail = (id: string, from: ListFacts = rich): string => {
    const one = sessions.find((found) => found.sessionId === id);
    assert.ok(one);
    return rowDetail(one, from, { now: NOW });
  };
  assert.match(detail('a'), /#7 · .*⇆ orders\.ts also changed by Refactor \+1 · 3 MB · .*working 44s/);
  assert.match(detail('b'), /◇ Reviewer .*◷ scheduled .*⇆ y\.ts also changed by Fix · 12 msgs .*not read/);
  assert.match(detail('c'), /later: .*archived .*⎇ feat\/x/);
  assert.match(detail('d'), /↳ Alpha · dev/);
  assert.match(detail('e1'), /Continued/);
  assert.doesNotMatch(detail('b', facts), /msgs/);
  const [first] = sessions;
  assert.ok(first);
  const narrow = rowDetail(first, rich, { now: NOW, room: 40 });
  assert.ok(narrow.length <= 40 && narrow.includes('working'), narrow);
  // Where not even one fact fits, what the session is stays.
  assert.match(rowDetail(first, rich, { now: NOW, room: 3 }), /^Claude · web · working/);
  // In the list of every session a row names its project, unless its folder says the same.
  const owners: ListFacts = { ...facts, projects: [{ id: 'p1', name: 'Harbor', root: '/code/web' }], extras: { ...extras, owners: true } };
  assert.match(detail('a', owners), /Harbor/);
  assert.doesNotMatch(detail('e1', owners), /Harbor/);
  assert.doesNotMatch(detail('a', { ...owners, projects: facts.projects }), /Web/);
});

test('"+ N older" stands for the earlier sessions of a conversation too, and a filter shows them all', () => {
  const limits = { visibleCount: 1, maxAgeDays: 3 };
  const rows = sessionList(sessions, all, facts, { ...options, limits }).rows;
  const older = rows.find((row) => row.kind === 'older');
  assert.ok(older?.kind === 'older');
  assert.equal(listRow(older, facts, NOW).title, `+ ${older.group.older.length} older`);
  const slugged = [session('n', 'New', { modified: ago(1) }), session('o1', 'Old', { modified: ago(9 * DAYS), slug: 's' }), session('o2', 'Older', { modified: ago(10 * DAYS), slug: 's' })];
  const behind = sessionList(slugged, all, facts, { ...options, limits }).rows.find((row) => row.kind === 'older');
  assert.deepEqual(behind?.kind === 'older' ? behind.group.older.map((one) => one.sessionId) : [], ['o1', 'o2']);
  assert.ok(!keys({ limits, places: [{ kind: 'folder', path: '/code/api' }] }).some((key) => key.startsWith('older:')));
  assert.ok(!keys({ limits, agents: ['ag'] }).some((key) => key.startsWith('older:')));
});

test('a row says its state in words and marks, and the rows that hide say what they hide', () => {
  const list = sessionList(sessions, all, facts, { ...options, limits: { visibleCount: 2, maxAgeDays: 3 }, open: new Set(['earlier:e1']) });
  const rows = Object.fromEntries(list.rows.map((row) => [row.key, listRow(row, facts, NOW)]));
  // The star is drawn apart from the name, in the colour of its pin.
  assert.equal(rows['a']?.title, 'Alpha');
  assert.match(rows['a'].pin ?? '', /^#/);
  assert.equal(rows['b']?.pin, undefined);
  assert.equal(rows['a'].mark, '●');
  assert.match(rows['e1']?.detail ?? '', /\+1 earlier/);
  assert.equal(rows['e2']?.indent, 2);
  assert.equal(rows['g:__all__']?.mark, '▸');
  assert.equal(rows['older:__all__']?.title, '+ 1 older');
  // One sign for one state, the side bar's.
  for (const state of ['attention', 'busy', 'subagent', 'unread', 'running', 'idle'] as const) assert.equal(markOf(state), STATE_MARKS[state]);
  const hidden = sessionList(sessions, all, facts, { ...options, limits: { visibleCount: 2, maxAgeDays: 3 }, open: new Set(['older:__all__']), collapsed: ['later'] });
  assert.deepEqual(
    hidden.rows.filter((row) => row.kind !== 'session').map((row) => [listRow(row, facts, NOW).title, listRow(row, facts, NOW).mark]),
    [
      ['Now (5)', '▸'],
      ['- hide older', undefined],
      ['Later (1)', '▹'],
    ],
  );
  assert.equal(isRunning({ live: { z: { ...live, exited: true } } }, 'z'), false);
});

test('choices of any shape are read as ones the list can use', () => {
  assert.equal(listChoices(null), undefined);
  const read = listChoices({ agents: ['x', 2], places: [{ kind: 'folder', path: '/a' }, 'odd'], messages: 99, where: 'first', byTrack: true, collapsed: 'no' });
  assert.deepEqual([read?.agents, read?.places, read?.messages, read?.where, read?.byTrack, read?.collapsed], [['x'], [{ kind: 'folder', path: '/a' }], 20, 'first', true, []]);
  assert.deepEqual(listChoices({})?.places, []);
});

test('"Filter & view" picks several CLIs, agents and places, and each filter is a chip that takes it off', async () => {
  const names = namesOf(sessions, facts.projects);
  const settings = (choices = DEFAULT_CHOICES, inProject = false) => Object.fromEntries(settingsOfList(choices, names, inProject).map((setting) => [setting.title, setting]));
  assert.deepEqual(Object.keys(settings()), ['Group by', 'Sort by', 'Order', 'Status', 'Pinned', 'Period', 'Place', 'Agent', 'CLI', 'Closed sessions', 'Archived sessions']);
  const tracked = await settings()['Group by']?.ask(fakeDialogs('track'));
  assert.equal(tracked?.byTrack, true);
  assert.equal(settings(tracked)['Group by']?.now, 'Track');
  assert.equal((await settings()['Group by']?.ask(fakeDialogs('folder')))?.view.group.by, 'folder');
  assert.equal((await settings()['Group by']?.ask(fakeDialogs('odd')))?.view.group.by, 'none');
  assert.equal(await settings()['Group by']?.ask(fakeDialogs(null)), null);
  assert.equal((await settings()['Status']?.ask(fakeDialogs('running')))?.view.filters.status, 'running');
  // Each pick puts one in or takes it out, until "Done".
  const clis = await settings()['CLI']?.ask(fakeDialogs('claude', 'codex', 'claude', 'done'));
  assert.deepEqual(clis?.view.filters.clis, ['codex']);
  assert.deepEqual((await settings(clis)['CLI']?.ask(fakeDialogs('all')))?.view.filters.clis, []);
  const places = await settings()['Place']?.ask(fakeDialogs('project:p1', 'folder:/code/api'));
  assert.deepEqual(places?.places, [
    { kind: 'project', id: 'p1' },
    { kind: 'folder', path: '/code/api' },
  ]);
  assert.match(settings(places)['Place']?.now ?? '', /Project: Web, Folder/);
  assert.equal(settings(DEFAULT_CHOICES, true)['Place']?.now, 'All folders');
  const gone = { ...DEFAULT_CHOICES, places: [{ kind: 'folder' as const, path: '/gone' }], agents: ['lost'] };
  assert.match(settings(gone)['Place']?.now ?? '', /\/gone/);
  assert.equal(settings(gone)['Agent']?.now, 'Agent');
  const both = { ...gone, places: [{ kind: 'project' as const, id: 'p1' }, ...gone.places] };
  assert.equal(settings(both)['Place']?.now, 'Project: Web, /gone');
  assert.deepEqual((await settings(gone)['Agent']?.ask(fakeDialogs('lost')))?.agents, []);
  assert.deepEqual(
    chipsOfList(gone, names).map((chip) => chip.label),
    ['/gone', 'Agent'],
  );
  assert.deepEqual(chipsOfList(gone, names)[0]?.off.places, []);
  assert.deepEqual(chipsOfList(gone, names)[1]?.off.agents, []);
  const filtered = { ...DEFAULT_CHOICES, agents: ['ag'], view: { ...DEFAULT_CHOICES.view, filters: { status: 'running' as const, pinned: 'pinned' as const, period: '7d' as const, clis: ['codex' as const], place: null } } };
  const chips = chipsOfList(filtered, names);
  assert.deepEqual(
    chips.map((chip) => chip.label),
    ['Open', 'Pinned', 'Last week', 'Codex', 'Reviewer'],
  );
  assert.deepEqual(
    chips.slice(0, 4).map((chip) => chipsOfList(chip.off, names).length),
    [4, 4, 4, 4],
  );
  assert.deepEqual(chipsOfList(resetFilters(filtered), names), []);
  assert.deepEqual(chipsOfList((await settings(filtered)['Reset filters']?.ask(fakeDialogs())) ?? filtered, names), []);
  assert.ok(!('Agent' in Object.fromEntries(settingsOfList(DEFAULT_CHOICES, namesOf([], []), false).map((setting) => [setting.title, 1]))));
  // A grouping that is not offered here shows what it is.
  assert.equal(settings({ ...DEFAULT_CHOICES, view: { ...DEFAULT_CHOICES.view, group: { by: 'project' } } }, true)['Group by']?.now, 'project');
});

test('the list opens a session, its menu and a new one, and shows the earlier and the older', async () => {
  const link = listEngine();
  const screen = await renderView(view('sessions.list'), {}, link, { width: 140, height: 30 });
  assert.match(await screen.frame(), /5 sessions · 1 running|6 sessions · 1 running/);
  assert.match(await screen.frame(), /Alpha[\s\S]*Shell[\s\S]*Gamma[\s\S]*Beta[\s\S]*\+ 1 older/);
  await screen.press('return');
  assert.equal(screen.place().viewId, 'terminal.live');
  await screen.press('down', 'down', 'return');
  assert.equal(screen.place().viewId, 'sessions.chat');
  await screen.press('right');
  assert.match(await screen.frame(), /Gamma before/);
  await screen.press('left');
  assert.doesNotMatch(await screen.frame(), /Gamma before/);
  await screen.press('.');
  assert.equal(titleOfDialog(screen), 'Gamma');
  assert.ok(['earlier', 'archive-conversation', 'copy-id'].every((id) => choicesOf(screen).includes(id)));
  await answer(screen, 'earlier');
  assert.match(await screen.frame(), /Gamma before/);
  await screen.press('down', '.');
  assert.equal(titleOfDialog(screen), 'Gamma before');
  await answer(screen, null);
  await screen.press('return');
  assert.equal(screen.place().target.sessionId, 'g2');
  await screen.press('up', '.');
  await answer(screen, 'archive-conversation');
  assert.deepEqual(link.callsOf('archive-session'), [
    ['g', 1],
    ['g2', 1],
  ]);
  await screen.press('end', 'return');
  assert.match(await screen.frame(), /- hide older[\s\S]*Zed/);
  await screen.press('return');
  assert.doesNotMatch(await screen.frame(), /Zed/);
  await screen.press('.');
  assert.match(await screen.frame(), /Archive all 1 older session\?/);
  await answer(screen, true);
  assert.deepEqual(link.callsOf('archive-session').at(-1), ['z', 1]);
  await screen.press('s', 'n');
  assert.equal(screen.place().viewId, 'sessions.new');
});

test('the search filters as it is written, and its results can be left out and stopped', async () => {
  const link = listEngine(undefined, { search: (_type: unknown, query: unknown) => (query === 'zzz' ? [{ id: 'b' }, { id: 7 }, {}] : []) });
  const screen = await renderView(view('sessions.list'), {}, link, { width: 140, height: 30 });
  await screen.press('f');
  await screen.type('Alp');
  assert.match(await screen.frame(), /with "Alp" in their titles or messages/);
  assert.doesNotMatch(await screen.frame(), /Beta/);
  await pause(screen);
  assert.deepEqual(link.callsOf('search').at(-1), ['session', 'Alp', false]);
  await screen.press('return');
  await screen.press('down', 'x');
  assert.match(await screen.frame(), /1 left out/);
  await screen.press('r');
  assert.match(await screen.frame(), /Alpha/);
  await screen.press('shift+x');
  assert.match(await screen.frame(), /Stop 1 running session matching "Alp"\?/);
  await answer(screen, false);
  assert.deepEqual(link.callsOf('stop-session'), []);
  await screen.press('shift+x');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('stop-session'), [['a']]);
  await screen.press('down', '.');
  assert.ok(choicesOf(screen).includes('leave-out'));
  await answer(screen, 'leave-out');
  assert.match(await screen.frame(), /1 left out/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /with "Alp"/);
  await screen.press('f');
  await screen.type('zzz');
  await pause(screen);
  assert.match(await screen.frame(), /Beta/);
  await screen.press('escape');
});

test('an earlier session of a conversation is left out of a search by itself', async () => {
  const link = listEngine();
  const screen = await renderView(view('sessions.list'), {}, link, { width: 140, height: 30 });
  await screen.press('f');
  await screen.type('Gamma');
  await screen.press('return', 'home', 'right', 'down', '.');
  assert.equal(titleOfDialog(screen), 'Gamma before');
  await answer(screen, 'leave-out');
  const frame = await screen.frame();
  assert.match(frame, /1 left out[\s\S]*Gamma/);
  assert.doesNotMatch(frame, /Gamma before/);
});

test('in a project the sessions can be grouped by their track', async () => {
  const link = listEngine([session('a', 'Alpha', { projectId: 'p1', trackId: 't1' }), session('b', 'Beta', { projectId: 'p1', modified: ago(60) })]);
  const screen = await renderView(view('sessions.project'), { projectId: 'p1' }, link, { width: 120, height: 30 });
  await screen.run(() => screen.hosts.stores.preferences.set(listPreference(true), { ...DEFAULT_CHOICES, byTrack: true }));
  assert.match(await screen.frame(), /API \(1\)[\s\S]*Alpha[\s\S]*General \(1\)[\s\S]*Beta/);
});

test('Tab chooses where the search looks: the titles, or some of the messages', async () => {
  const link = listEngine(undefined, { search: () => Promise.reject(new Error('no index')), 'search-sessions': ['b', 7] });
  const screen = await renderView(view('sessions.list'), {}, link, { width: 140, height: 30 });
  await screen.press('f', 'tab');
  assert.equal(titleOfDialog(screen), 'Search in');
  await answer(screen, 'titles');
  await screen.type('Alp');
  await pause(screen);
  assert.deepEqual(link.callsOf('search').at(-1), ['session', 'Alp', true]);
  assert.match(await screen.frame(), /in their titles/);
  await screen.press('tab');
  await answer(screen, 'first');
  await answer(screen, '2');
  await pause(screen);
  assert.deepEqual(link.callsOf('search-sessions').at(-1), ['Alp', { which: 'first', n: 2 }]);
  await screen.press('tab');
  await answer(screen, null);
  await screen.press('escape');
});

test('"v" chooses the view, its chips take a filter off, and the groups fold', async () => {
  const link = listEngine();
  const screen = await renderView(view('sessions.list'), {}, link, { width: 140, height: 30 });
  await screen.press('v');
  await answer(screen, 'Status');
  await answer(screen, 'running');
  assert.match(await screen.frame(), /\[Open ×\]/);
  await screen.click('[Open ×]');
  assert.doesNotMatch(await screen.frame(), /\[Open ×\]/);
  await screen.press('v');
  await answer(screen, 'Status');
  await answer(screen, 'running');
  await screen.press('shift+v');
  assert.doesNotMatch(await screen.frame(), /\[Open ×\]/);
  await screen.press('v');
  await answer(screen, 'Status');
  await answer(screen, 'running');
  await screen.press('v');
  // It has no value to say beside its title.
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.equal(asked?.kind === 'pick' ? asked.choices.at(-1)?.title : '', 'Reset filters');
  await answer(screen, 'Reset filters');
  assert.doesNotMatch(await screen.frame(), /\[Open ×\]/);
  await screen.press('v', 'escape');
  await screen.press('v');
  await answer(screen, 'Group by');
  await answer(screen, 'folder');
  assert.match(await screen.frame(), /▸ Web \(2\)/);
  await screen.press('home', 'left');
  assert.match(await screen.frame(), /▹ Web \(2\)/);
  assert.doesNotMatch(await screen.frame(), /Alpha/);
  await screen.press('right');
  assert.match(await screen.frame(), /Alpha/);
  await screen.press('return');
  assert.doesNotMatch(await screen.frame(), /Alpha/);
  await screen.press('return');
  assert.match(await screen.frame(), /Alpha/);
});

test("a folder's group has the desktop's actions", async () => {
  const link = listEngine();
  const screen = await renderView(view('sessions.list'), {}, link, { width: 140, height: 30 });
  await screen.run(() => screen.hosts.stores.preferences.set(listPreference(false), { ...DEFAULT_CHOICES, view: { ...DEFAULT_CHOICES.view, group: { by: 'folder' } } }));
  await screen.press('home', '.');
  assert.equal(titleOfDialog(screen), 'code/web');
  assert.deepEqual(choicesOf(screen), ['new-here', 'new-usual', 'tasks', 'schedules', 'new-schedule', 'folder-settings', 'archive-all', 'web', 'add-folder', 'hide']);
  await answer(screen, 'archive-all');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('stop-session'), [['a']]);
  assert.deepEqual(link.callsOf('archive-session'), [
    ['a', 1],
    ['b', 1],
  ]);
  await screen.press('.');
  await answer(screen, 'hide');
  await answer(screen, false);
  await screen.press('.');
  await answer(screen, 'hide');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('remove-project'), [['/code/web']]);
  await screen.press('.');
  await answer(screen, 'add-folder');
  await answer(screen, 'here');
  assert.deepEqual(link.callsOf('add-project'), [['/code']]);
  await screen.press('.');
  await answer(screen, 'add-folder');
  await answer(screen, null);
  assert.equal(link.callsOf('add-project').length, 1);
  for (const [id, viewId] of [
    ['new-here', 'sessions.new'],
    ['tasks', 'tasks.list'],
    ['schedules', 'schedules.project'],
    ['new-schedule', 'schedules.edit-project'],
    ['folder-settings', 'settings.folder'],
  ] as const) {
    await screen.press('.');
    await answer(screen, id);
    assert.equal(screen.place().viewId, viewId);
  }
  await screen.press('.');
  await answer(screen, 'new-usual');
  assert.deepEqual(link.callsOf('launch-session'), [[{ mode: 'new', projectPath: '/code/web', projectId: 'p1', runtime: 'codex' }]]);
});

test('in a project the pinned move by shift and an arrow, and the last message of a closed one shows', async () => {
  const pinned = [session('a', 'Alpha', { projectId: 'p1', starred: 1, pinRank: 0 }), session('b', 'Beta', { projectId: 'p1', starred: 1, pinRank: 1, modified: ago(9) })];
  const long = Array.from({ length: 40 }, (_, at) => `row ${at + 1} of the answer`).join('\n\n');
  const link = listEngine(pinned, { 'get-session-previews': { b: long } });
  const screen = await renderView(view('sessions.project'), { projectId: 'p1' }, link, { width: 100, height: 20 });
  await screen.press('down', 'shift+down');
  assert.deepEqual(link.callsOf('set-pinned-order'), [[['b', 'a']]]);
  await screen.press('down', 'shift+up');
  const frame = await screen.frame();
  assert.match(frame, /row 1 of the answer[\s\S]*row 2 of the answer[\s\S]*row 3 of the answer/);
  assert.doesNotMatch(frame, /row 4 of the answer/);
  await screen.press('n');
  assert.deepEqual(screen.place().target, { projectId: 'p1' });
});

test('nothing to list, a failed read and an engine that lacks what the rows read', async () => {
  const empty = await renderView(view('sessions.list'), {}, listEngine([]));
  assert.match(await empty.frame(), /No sessions/);
  await empty.press('.', 'return', 'f');
  await empty.type('x');
  assert.match(await empty.frame(), /No session matches the search/);
  await empty.press('escape', 'escape');
  await empty.destroy();
  const broken = createFakeLink({}, { missing: ['get-sessions-later', 'get-session-pull-requests', 'list-pending-diffs', 'get-changed-sessions', 'get-file-conflicts', 'get-process-usage', 'get-global-settings'] });
  const failed = await renderView(view('sessions.list'), {}, broken);
  assert.match(await failed.frame(), /Error: No answer for get-project/);
});

test("a project's group has the project's actions, and a group of another kind only folds", async () => {
  const link = listEngine(undefined, { search: null });
  const screen = await renderView(view('sessions.list'), {}, link, { width: 140, height: 30 });
  const groupBy = (by: 'project' | 'cli') => screen.run(() => screen.hosts.stores.preferences.set(listPreference(false), { ...DEFAULT_CHOICES, view: { ...DEFAULT_CHOICES.view, group: { by } } }));
  await groupBy('project');
  await screen.press('home', '.');
  assert.ok(choicesOf(screen).includes('project'));
  await answer(screen, null);
  await groupBy('cli');
  await screen.press('home', '.');
  assert.equal(titleOfDialog(screen), undefined);
  // An index that answers no list finds by title alone.
  await screen.press('f');
  await screen.type('Beta');
  await pause(screen);
  assert.match(await screen.frame(), /Beta/);
  await screen.press('escape');
});

test('what a narrow row has no room for stands under the list', async () => {
  const link = listEngine([session('a', 'Alpha', { agentId: 'ag', agentName: 'A reviewer with a very long name', scheduleId: 's' })]);
  const screen = await renderView(view('sessions.list'), {}, link, { width: 60, height: 20 });
  await screen.press('down');
  assert.match((await screen.frame()).replace(/\s+/g, ' '), /A reviewer with a very long name .*scheduled/);
});
