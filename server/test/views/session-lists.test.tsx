// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start page, the search of the projects, who launched whom, and the menus of a folder.
import { viewIn } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import type { Project } from '@axiboard/shared/remote/dto';
import { App, createAppHosts } from '../../src/ui/app';
import { VIEWS } from '../../src/views/sessions/index';
import { DEFAULT_CHOICES, listPreference } from '../../src/views/sessions/list-choices';
import { kinItems, kinOf } from '../../src/views/sessions/session-kin';
import { archiveOlder, placeItems } from '../../src/views/sessions/place-menu';
import { projectMenuOf } from '../../src/views/sessions/project-menu';
import { VIEWS as CARDS } from '../../src/views/session-overview/index';
import { VIEWS as TERMINAL } from '../../src/views/terminal/index';
import { draw } from '../support/harness';
import { renderInShell } from '../support/render-view';
import { answer, pause, titleOfDialog } from './screen';
import { fakeDeps } from './support/fakes';
import { ago, choicesOf, DAYS, listEngine, session } from './support/lists';
import { renderView } from './support/screens';

test('the start page offers the latest sessions with what each waits for, and the two ways to start', async () => {
  const sessions = [
    session('a', 'Alpha', { projectId: 'p1' }),
    session('b', 'Beta', { projectPath: '/', modified: ago(20) }),
    session('t', 'Shell', { type: 'terminal', modified: ago(30) }),
    session('g', 'Gamma', { modified: ago(40) }),
    session('o', 'Fifth', { modified: ago(50) }),
    session('x', 'Archived', { archived: 1 }),
    session('n', 'Undated', { modified: '' }),
  ];
  const link = listEngine(sessions, {
    'get-session-states': [
      { sessionId: 'a', busy: true },
      { sessionId: 'g', attention: true },
    ],
    'get-session-notices': { ready: ['b'], attention: [] },
  });
  const screen = await renderView(viewIn(VIEWS, 'sessions.start'), {}, link, { width: 120, height: 30 });
  const frame = await screen.frame();
  assert.match(frame, /Pick up where you left off[\s\S]*Gamma.*Answer · Web · waits for your answer[\s\S]*Alpha.*Open · Web · working[\s\S]*Beta.*Read · finished[\s\S]*Shell.*Open · Web · closed/);
  assert.doesNotMatch(frame, /Fifth|Archived|Undated/);
  assert.match(frame, /Start something[\s\S]*\+ New session[\s\S]*\+ New project/);
  // The cursor starts on the first of the latest, which "." has the menu of.
  assert.ok(screen.hints().some((hint) => hint.label === 'menu'));
  await screen.press('up', 'return');
  assert.equal(screen.place().viewId, 'terminal.live');
  await screen.press('down', 'return');
  await screen.press('down', 'return');
  assert.equal(screen.place().viewId, 'sessions.chat');
  await screen.click('Pick up');
  await screen.press('down', '.');
  await screen.press('end', 'return');
  assert.equal(screen.place().viewId, 'projects.new');
  await screen.press('up', 'return');
  assert.equal(screen.place().viewId, 'sessions.new');
  await screen.press('n', 'p');
  assert.equal(screen.place().viewId, 'projects.new');
});

test('with Later turned off, no menu of the list offers it', async () => {
  const link = listEngine(undefined, { 'get-sessions-later': { isOn: false, bySession: {} } });
  const screen = await renderView(viewIn(VIEWS, 'sessions.list'), {}, link, { width: 120, height: 30 });
  await screen.press('.');
  assert.ok(choicesOf(screen).includes('rename'));
  assert.ok(!choicesOf(screen).includes('later'));
  await answer(screen, null);
  await screen.destroy();
});

test('the start page resumes a closed one, and with no session it offers to start alone', async () => {
  const link = listEngine([session('z', 'Zed', { modified: ago(9) }), session('y', 'Yak', { modified: ago(30) })], { 'get-session-states': [{ sessionId: 'y' }] });
  const screen = await renderView(viewIn(VIEWS, 'sessions.start'), {}, link, { width: 100, height: 20 });
  assert.match(await screen.frame(), /Yak.*Open · Web · open/);
  await screen.press('return');
  assert.deepEqual(link.callsOf('launch-session'), [[{ mode: 'resume', sessionId: 'z' }]]);
  await screen.destroy();
  const empty = await renderView(viewIn(VIEWS, 'sessions.start'), {}, listEngine([]), { width: 100, height: 20 });
  assert.doesNotMatch(await empty.frame(), /Pick up/);
  await empty.press('.', 'return');
  assert.equal(empty.place().viewId, 'sessions.new');
  await empty.destroy();
  const broken = await renderView(viewIn(VIEWS, 'sessions.start'), {}, listEngine([], { 'get-projects': () => Promise.reject(new Error('database is closed')) }));
  assert.match(await broken.frame(), /Error: database is closed/);
});

test('one at work that says no start of its turn keeps the time of its last message', async () => {
  const link = listEngine([session('z', 'Zed', { modified: ago(9) }), session('y', 'Yak', { modified: ago(30) })], { 'get-session-states': [{ sessionId: 'y', busy: true }] });
  const screen = await renderView(viewIn(VIEWS, 'sessions.start'), {}, link, { width: 100, height: 20 });
  assert.match(await screen.frame(), /Zed[\s\S]*Yak.*Open · Web · working/);
});

test('one that goes to work while the start page is on screen comes first, by the start of its turn', async () => {
  const link = listEngine([session('z', 'Zed', { modified: ago(9) }), session('y', 'Yak', { modified: ago(30) })], { 'get-session-states': [{ sessionId: 'y' }] });
  const screen = await renderView(viewIn(VIEWS, 'sessions.start'), {}, link, { width: 100, height: 20 });
  assert.match(await screen.frame(), /Zed[\s\S]*Yak/);
  await screen.run(() => link.emit('cli-busy-state', 'y', true));
  assert.match(await screen.frame(), /Yak.*Open · Web · working[\s\S]*Zed/);
});

test('the search of the projects lists the sessions that match under each, to leave out or stop', async () => {
  const sessions = [session('a', 'Alpha', { projectId: 'p1' }), session('b', 'Beta', { projectId: 'p1' })];
  const link = listEngine(sessions);
  const screen = await renderView(viewIn(VIEWS, 'sessions.projects'), {}, link, { width: 120, height: 30 });
  await screen.press('f');
  await screen.type('Alp');
  await pause(screen);
  assert.match(await screen.frame(), /Web[\s\S]*Alpha/);
  assert.doesNotMatch(await screen.frame(), /Beta/);
  await screen.press('tab');
  assert.equal(titleOfDialog(screen), 'Search in');
  await answer(screen, 'titles');
  await screen.press('tab');
  await answer(screen, null);
  await screen.press('return');
  await screen.press('down', 'return');
  assert.equal(screen.place().viewId, 'terminal.live');
  await screen.press('.');
  await screen.press('shift+x');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('stop-session'), [['a']]);
  await screen.press('x');
  assert.doesNotMatch(await screen.frame(), /Alpha/);
  await screen.press('r');
  assert.match(await screen.frame(), /Alpha/);
  await screen.press('home', '.');
  assert.equal(titleOfDialog(screen), 'Web');
  await answer(screen, null);
  await screen.press('x');
  assert.match(await screen.frame(), /Nothing found/);
  await screen.press('escape');
  assert.match(await screen.frame(), /\[WE\] Web/);
  await screen.press('f', 'escape');
});

const launcher = session('a', 'Lead', { squadName: 'lead' });
const child = session('b', 'Worker', { launchedBy: 'a', squadName: 'dev' });
const next = session('c', 'Continued one');
const launches = new Map([launcher, child, next].map((one) => [one.sessionId, one]));

test('the menu of a session opens who launched it, whom it launched, what it continues and its squad', async () => {
  const known = { launches, handoffs: { c: { from: ['gone', 'a'], title: 'Lead' } }, running: (id: string) => id === 'a' };
  assert.deepEqual(kinItems(fakeDeps(), launcher, undefined), []);
  const deps = fakeDeps({}, ['b'], { computer: { 'get-squad-story': { file: '/code/story.md' } } });
  const items = (of: typeof launcher) => kinItems(deps, of, kinOf(of, known));
  assert.deepEqual(
    items(launcher).map((item) => item.id),
    ['open-launched', 'squad-messages'],
  );
  assert.deepEqual(
    items(child).map((item) => [item.id, item.detail]),
    [
      ['open-launcher', 'Lead'],
      ['squad-messages', undefined],
    ],
  );
  assert.deepEqual(
    items(next).map((item) => item.id),
    ['open-previous'],
  );
  await items(next)[0]?.run();
  await items(launcher)[0]?.run();
  await items(launcher)[1]?.run();
  assert.deepEqual(deps.navigation.opened, [
    { viewId: 'terminal.live', target: { sessionId: 'a' } },
    { viewId: 'sessions.chat', target: { sessionId: 'b' } },
    { viewId: 'files.session-file', target: { sessionId: 'a', focusOn: { filePath: '/code/story.md', panel: '1' } } },
  ]);
  const none = fakeDeps({}, [null], { computer: { 'get-squad-story': { error: 'This session is not in a squad.' } } });
  await kinItems(none, launcher, kinOf(launcher, known))[0]?.run();
  await kinItems(none, launcher, kinOf(launcher, known))[1]?.run();
  assert.deepEqual([none.navigation.opened, none.dialogs.notices], [[], ['This session is not in a squad.']]);
});

test('a launched session is offered with its name in the squad, when it has one', async () => {
  const solo = session('d', 'Solo', { launchedBy: 'a' });
  const deps = fakeDeps();
  await kinItems(deps, launcher, kinOf(launcher, { launches: new Map([launcher, child, solo].map((one) => [one.sessionId, one])), handoffs: {}, running: () => false }))[0]?.run();
  assert.deepEqual(deps.dialogs.asked[0]?.asked['choices'], [
    { id: 'b', title: 'Worker', detail: 'dev' },
    { id: 'd', title: 'Solo' },
  ]);
});

test('"New session like" in a project goes by the session used last, dated or not', () => {
  const sessions = [session('u', 'Undated', { modified: '' }), session('m', 'Made', { modified: '', created: ago(30) }), session('l', 'Last', { modified: ago(5) })];
  const project: Project = { id: 'p1', name: 'Web', root: '/w', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions };
  const items = projectMenuOf(fakeDeps(), project, { live: {}, git: true, now: Date.now() });
  assert.equal(items.find((item) => item.id === 'new-like')?.title, 'New session like “Last”');
  assert.ok(!projectMenuOf(fakeDeps(), { ...project, sessions: [] }, { live: {}, git: true, now: Date.now() }).some((item) => item.id === 'new-like'));
  // One with no message yet counts from when it was made.
  const made = projectMenuOf(fakeDeps(), { ...project, sessions: [...sessions, session('j', 'Just made', { modified: '', created: ago(1) })] }, { live: {}, git: true, now: Date.now() });
  assert.equal(made.find((item) => item.id === 'new-like')?.title, 'New session like “Just made”');
});

test('a folder offers what it can: no project, a worktree, an engine that lacks things', async () => {
  const deps = fakeDeps({}, [], { missing: ['list-schedules', 'set-folder-settings', 'list-project-tasks'] });
  const asked = { path: '/w/.claude/worktrees/x', sessions: [session('t', 'Shell', { type: 'terminal' })], live: {} };
  assert.deepEqual(
    placeItems(deps, asked).map((item) => item.title),
    ['New session here…', 'New session, as usual', 'Copy the repository’s web address', 'Add a folder to the list…', 'Hide worktree…'],
  );
  await placeItems(deps, asked)
    .find((item) => item.id === 'web')
    ?.run();
  assert.match(deps.dialogs.notices.at(-1) ?? '', /no web page/);
  await placeItems(deps, asked).at(-1)?.run();
  assert.match(deps.dialogs.asked[0]?.title ?? '', /^Hide worktree /);
  const full = fakeDeps({ 'get-harnesses': [], 'launch-session': { sessionId: 'n' } }, [true], { computer: { 'remove-project': null } });
  const items = placeItems(full, { path: '/w/q', sessions: [], live: {} });
  for (const id of ['new-here', 'schedules', 'new-schedule', 'folder-settings', 'new-usual', 'hide']) await items.find((item) => item.id === id)?.run();
  assert.deepEqual(
    full.navigation.opened.map((one) => one.viewId),
    ['sessions.new', 'schedules.all', 'schedules.edit', 'settings.folder', 'terminal.live'],
  );
  assert.deepEqual(full.link.callsOf('launch-session'), [[{ mode: 'new', projectPath: '/w/q', runtime: 'claude' }]]);
  assert.deepEqual(full.link.callsOf('remove-project'), [['/w/q']]);
  const project: Project = { id: 'p1', name: 'Web', root: '/w', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] };
  const ofProject = placeItems(full, { path: '/w', projectId: 'p1', project, sessions: [], live: {} });
  assert.deepEqual(ofProject.map((item) => item.id).slice(-2), ['add-folder', 'project']);
  // With nothing left to archive, nothing is asked.
  await archiveOlder(full, [session('gone', 'Gone', { archived: 1 })], {});
  assert.equal(full.dialogs.asked.filter((one) => one.kind === 'confirm').length, 1);
});

test('in the program a folder of the side bar has its actions, and its older sessions theirs', async () => {
  const views = [...TERMINAL, ...VIEWS];
  const link = listEngine([session('f', 'Free', { projectPath: '/code/free' }), session('o', 'Older free', { projectPath: '/code/free', modified: ago(9 * DAYS) }), session('x', 'Put away', { projectPath: '/code/free', archived: 1 })], { 'get-session-states': [] });
  const hosts = createAppHosts(views);
  const screen = await draw(<App link={link} views={views} hosts={hosts} quit={() => undefined} />, { width: 140, height: 30 });
  await screen.rightClick('code/free');
  assert.equal(hosts.dialogs.asked.get()[0]?.title, 'code/free');
  await screen.press('escape');
  await screen.run(() => hosts.commands.openMenu({ focusOn: { older: 'o' } }));
  assert.equal(hosts.dialogs.asked.get()[0]?.title, 'Archive all 1 older session?');
  await screen.press('escape');
  assert.deepEqual(link.callsOf('archive-session'), []);
  // One a search found may be archived: its menu is there all the same.
  await screen.run(() => hosts.commands.openMenu({ sessionId: 'x' }));
  assert.equal(hosts.dialogs.asked.get()[0]?.title, 'Put away');
  await screen.press('escape');
  await screen.run(() => hosts.commands.openMenu({ sessionId: 'nobody' }));
  assert.deepEqual(hosts.dialogs.asked.get(), []);
  await screen.destroy();
});

test('opened from an Overview widget, the list shows the step it counted, with the other steps folded', async () => {
  const link = listEngine([session('a', 'Alpha', { projectId: 'p1' }), session('b', 'Beta', { projectId: 'p1', modified: ago(60) })]);
  const screen = await renderView(viewIn(VIEWS, 'sessions.project'), { projectId: 'p1', focusOn: { next: 'idle', closed: '1' } }, link, { width: 120, height: 30 });
  const frame = await screen.frame();
  assert.match(frame, /▹ Working \(1\)[\s\S]*▸ Idle \(1\)[\s\S]*Beta/);
  assert.doesNotMatch(frame, /Alpha/);
  await screen.destroy();
  const plain = await renderView(viewIn(VIEWS, 'sessions.project'), { projectId: 'p1', focusOn: {} }, link, { width: 120, height: 30 });
  assert.match(await plain.frame(), /Alpha[\s\S]*Beta/);
});

test('on a page of cards, "new session like this one" stays on the page', async () => {
  const views = [...TERMINAL, ...VIEWS, ...CARDS];
  const answers = { 'attach-terminal': { seq: 0 }, 'detach-terminal': true, 'fit-terminal': null, 'unfit-terminal': null, 'set-viewing': true, 'launch-session': { sessionId: 'n1' }, 'get-active-sessions': ['a'] };
  const link = listEngine([session('a', 'Alpha', { projectId: 'p1', runtime: 'claude' })], answers);
  const hosts = createAppHosts(views, undefined, { viewId: 'session-overview.all', target: {} });
  const screen = await draw(<App link={link} views={views} hosts={hosts} quit={() => undefined} />, { width: 140, height: 30 });
  // The program opens with the keyboard on the side bar: only a page that has it says which session is in front.
  await screen.press('tab');
  await screen.press('ctrl+]', 'd');
  assert.deepEqual(link.callsOf('launch-session'), [[{ mode: 'new', projectPath: '/code/web', projectId: 'p1', runtime: 'claude' }]]);
  assert.equal(hosts.navigation.places.get().top.viewId, 'session-overview.all');
  await screen.destroy();
});

test('"Archive all" is of every session of the folder, whatever the list shows, and a folder of no project has its tasks', async () => {
  const link = listEngine();
  const screen = await renderView(viewIn(VIEWS, 'sessions.list'), {}, link, { width: 140, height: 30 });
  const running: typeof DEFAULT_CHOICES.view = { ...DEFAULT_CHOICES.view, group: { by: 'folder' }, filters: { ...DEFAULT_CHOICES.view.filters, status: 'running' } };
  await screen.run(() => screen.hosts.stores.preferences.set(listPreference(false), { ...DEFAULT_CHOICES, view: running }));
  await screen.press('home', '.');
  await answer(screen, 'archive-all');
  assert.equal(titleOfDialog(screen), 'Archive all 2 sessions in code/web?');
  await answer(screen, false);
  await screen.run(() => screen.hosts.stores.preferences.set(listPreference(false), { ...DEFAULT_CHOICES, view: { ...DEFAULT_CHOICES.view, group: { by: 'folder' } } }));
  // The head of Web, its two sessions, then the head of the other folder.
  await screen.press('home', 'down', 'down', 'down', '.');
  assert.equal(titleOfDialog(screen), 'code/api');
  await answer(screen, 'tasks');
  assert.equal(screen.place().viewId, 'tasks.folder');
});

test('Escape clears the filter of the list first, then ends the search', async () => {
  const link = listEngine();
  const screen = await renderView(viewIn(VIEWS, 'sessions.list'), {}, link, { width: 140, height: 30 });
  await screen.press('f');
  await screen.type('a');
  await screen.press('return', '/');
  await screen.type('Beta');
  await screen.press('escape');
  assert.match(await screen.frame(), /with "a" in their/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /with "a" in their/);
});

test('a widget is followed once: coming back keeps what was chosen since, and a read that fails marks nothing', async () => {
  const link = listEngine([session('a', 'Alpha', { projectId: 'p1' })], { 'get-file-conflicts': { error: 'not now' } });
  link.answer('get-handoffs', { error: 'not now' });
  const target = { projectId: 'p1', focusOn: { next: 'idle' } };
  const screen = await renderView(viewIn(VIEWS, 'sessions.project'), target, link, { width: 120, height: 30 });
  assert.match(await screen.frame(), /Working \(1\)/);
  await screen.run(() => screen.hosts.stores.preferences.set(listPreference(true), DEFAULT_CHOICES));
  await screen.destroy();
  const View = viewIn(VIEWS, 'sessions.project').component;
  const again = await renderInShell(createElement(View, { target, focused: true }), screen.hosts, { width: 120, height: 30 });
  assert.doesNotMatch(await again.frame(), /Working \(1\)/);
  await again.destroy();
});

test('a file two sessions changed is marked when the edits are indexed or a turn ends, what comes together read once', async (t) => {
  const link = listEngine([session('a', 'Alpha', { projectId: 'p1' })]);
  const screen = await renderView(viewIn(VIEWS, 'sessions.project'), { projectId: 'p1' }, link, { width: 140, height: 30 });
  assert.doesNotMatch(await screen.frame(), /also changed by/);
  const by = (name: string): unknown => ({ a: [{ file: 'orders.ts', path: '/code/web/orders.ts', by: name, how: 'changed' }] });
  const reads = (): number => link.callsOf('get-file-conflicts').length;
  const first = reads();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  link.answer('get-file-conflicts', by('Refactor'));
  // A burst, as many sessions make it: one read, a moment after the first.
  await screen.run(() => {
    link.emit('activity-changed', null);
    link.emit('cli-busy-state', 'a', false);
    link.emit('cli-busy-state', 'b', false);
  });
  await screen.run(() => t.mock.timers.tick(1999));
  assert.equal(reads(), first);
  await screen.run(() => t.mock.timers.tick(1));
  assert.equal(reads(), first + 1);
  assert.match(await screen.frame(), /orders\.ts also changed by Refactor/);
  link.answer('get-file-conflicts', by('Review'));
  await screen.run(() => link.emit('cli-busy-state', 'a', true));
  await screen.run(() => t.mock.timers.tick(2000));
  assert.equal(reads(), first + 1);
  await screen.run(() => link.emit('cli-busy-state', 'b', false));
  await screen.run(() => t.mock.timers.tick(2000));
  assert.match(await screen.frame(), /orders\.ts also changed by Review/);
  await screen.destroy();
});
