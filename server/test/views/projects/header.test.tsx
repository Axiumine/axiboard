// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line over a project's views, the mark of what runs in it, its picture, and the tabs that fit it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project } from '@axiboard/shared/remote/dto';
import type { ViewDefinition, ViewProps } from '../../../src/ui/contract';
import { App, createAppHosts } from '../../../src/ui/app';
import type { LiveSessions } from '../../../src/ui/live-sessions';
import { folderBranch } from '../../../src/views/projects/folder-git';
import { ProjectHeader } from '../../../src/views/projects/header';
import { headerParts, statusOf, type HeaderFacts } from '../../../src/views/projects/header-model';
import { fittingTabs, orderedTabs } from '../../../src/views/projects/tabs';
import { VIEWS as SESSIONS } from '../../../src/views/sessions/index';
import { createFakeLink, type Answers, type FakeLink } from '../../support/fake-link';
import { draw, type Screen } from '../../support/harness';
import { png } from '../../support/png';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { viewIn } from '../support/pick';
import { answers, PROJECT } from './fixtures';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const schedule = { id: 's', name: 'Nightly', prompt: '', projectId: 'p1', trackId: null, cwd: null, every: 'day', atHour: 9, atMinute: 0, weekday: null, cron: null, cli: null, enabled: true, lastRunAt: null } as const;
const PICTURE = { icon: '1', dataUrl: `data:image/png;base64,${png(8, 8)}` };
const TASKS = {
  '/r/web': {
    tasks: [
      { label: 'dev', run: { running: true } },
      { label: 'off', run: null },
    ],
  },
  '/code/app': { tasks: [{ label: 'web', run: { running: true } }] },
  '/code/wt': {},
};

const liveOf = (projects: readonly Project[]): LiveSessions => ({ projects, folders: [], live: {}, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => undefined });

/** As a terminal that draws pictures: the next draw after a resize sees it. */
async function withPictures(screen: Screen, width: number): Promise<void> {
  Object.defineProperty(screen.setup.renderer, 'capabilities', { configurable: true, get: () => ({ kitty_graphics: true }) });
  await screen.resize(width, 30);
}

async function header(project: Project, more: Answers = {}, width = 160): Promise<Rendered & { link: FakeLink }> {
  const link = createFakeLink(answers(project, more), { computer: { 'list-tasks-for-projects': TASKS } });
  const hosts = createHosts(link, 'overview.main', { projectId: 'p1' });
  const screen = await renderInShell(<ProjectHeader target={{ projectId: 'p1' }} data={liveOf([project])} />, hosts, { width, height: 30 });
  return { ...screen, link };
}

test('the header names the project, its state, its folders, its note, its tasks and its schedules', async () => {
  const screen = await header({ ...PROJECT, hasNote: true, schedules: [schedule] });
  assert.match(await screen.frame(), /\[WE] Web · Active · app · main · ⎇ wt · feat · \+ folder · ✎ Note ● · ⚙ 2 tasks · ◷ 1 · \+ New session\s+⋯/);
  const places: readonly (readonly [string, string])[] = [
    ['Active', 'projects.settings'],
    ['✎ Note', 'sessions.note'],
    ['2 tasks', 'tasks.list'],
    ['◷ 1', 'schedules.project'],
    ['+ New session', 'sessions.new'],
    ['app · main', 'files.tree'],
  ];
  for (const [text, viewId] of places) {
    await screen.click(text);
    assert.equal(screen.place().viewId, viewId, text);
  }
  assert.deepEqual(screen.place().target, { projectId: 'p1', folder: '/code/app' });
  await screen.click('+ folder');
  assert.notEqual(screen.hosts.dialogs.notice.get(), null);
  // The name leads nowhere.
  await screen.click('[WE] Web');
  assert.equal(screen.place().viewId, 'files.tree');
  await screen.click('⋯');
  assert.equal(screen.hosts.dialogs.asked.get()[0]?.title, 'Web');
  await screen.press('escape');
  await screen.rightClick('[WE] Web');
  assert.equal(screen.hosts.dialogs.asked.get()[0]?.title, 'Web');
  await screen.press('escape');
  await screen.resize(40, 30);
  assert.match(await screen.frame(), /\[WE] Web.*⚙2.*⋯/);
  await screen.destroy();
});

test('its picture stands for its mark where the terminal draws pictures', async () => {
  const screen = await header({ ...PROJECT, icon: '1' }, { 'get-project-icon': PICTURE });
  assert.match(await screen.frame(), /\[▣] Web/);
  await withPictures(screen, 159);
  const drawn = await screen.frame();
  assert.match(drawn, /Web · Active/);
  assert.doesNotMatch(drawn, /\[▣]/);
  assert.deepEqual(screen.link.callsOf('get-project-icon'), [['p1']]);
  await screen.destroy();
});

test('no header for a project that is not listed', async () => {
  const hosts = createHosts(createFakeLink(), 'overview.main', {});
  const screen = await renderInShell(<ProjectHeader target={{ projectId: 'gone' }} data={liveOf([PROJECT])} />, hosts);
  assert.doesNotMatch(await screen.frame(), /Web/);
  await screen.destroy();
});

test('what the header says of a state, and of a folder', () => {
  assert.deepEqual(statusOf({ status: 'done', snoozedUntil: null }, NOW, false), { text: 'Done', tone: 'muted' });
  assert.equal(statusOf({ status: 'active', snoozedUntil: '2026-12-25T09:00:00Z' }, NOW, false).text, 'Snoozed');
  assert.equal(statusOf({ status: 'active', snoozedUntil: '2026-12-25T09:00:00Z' }, NOW, true).text, 'Active');
  const facts: HeaderFacts = {
    mark: '',
    name: 'Web',
    status: { text: 'Active', tone: 'ok' },
    state: 'busy',
    folders: [
      { path: '/code/plain', mode: 'in-place' },
      { path: '/code/bare', mode: 'worktree' },
    ],
    git: {},
    hasNote: false,
    tasks: 1,
    schedules: 0,
  };
  assert.deepEqual(
    headerParts(facts, 200).map((part) => part.text),
    ['Web', 'Active', '● working', 'plain', '⎇ bare', '+ folder', '✎ Note', '⚙ 1 task', '◷ Schedules', '+ New session'],
  );
  // With nothing to say the buttons are there all the same, and they go first where the line is narrow.
  const idle: HeaderFacts = { ...facts, state: 'idle', folders: [], tasks: 0 };
  assert.deepEqual(
    headerParts(idle, 200).map((part) => part.text),
    ['Web', 'Active', '+ folder', '✎ Note', '⚙ Tasks', '◷ Schedules', '+ New session'],
  );
  // Short, the button of the tasks says its word: a gear alone reads as settings.
  assert.deepEqual(
    headerParts(idle, 45).map((part) => part.text),
    ['Web', 'Active', '+ folder', '✎', 'Tasks', '+ New'],
  );
  assert.deepEqual(
    headerParts(idle, 40).map((part) => part.text),
    ['Web', 'Active', '+ folder', '✎', '+ New'],
  );
  // What a folder is called draws no control character.
  const hostile = headerParts({ ...idle, name: 'We\u001b[2Jb', folders: [{ path: '/code/a\u0007b', mode: 'in-place' }] }, 200);
  assert.deepEqual(
    hostile.slice(0, 3).map((part) => part.text),
    ['Web', 'Active', 'ab'],
  );
  assert.equal(folderBranch({ path: '/a', mode: 'in-place' }, { git: true }), '');
  assert.equal(folderBranch({ path: '/a', mode: 'in-place' }, { git: false }), '');
});

const body = ({ target }: ViewProps) => <text>{`body of ${target.projectId ?? 'all'}`}</text>;
const view = (id: string, title: string, scope: ViewDefinition['scope'] = 'project'): ViewDefinition => ({ id, title, scope, component: body });
const TABS = [view('sessions.project', 'Sessions'), view('git.changes', 'Changes'), view('github.pulls', 'Pulls'), view('gitlab.mrs', 'Merge requests'), view('activity.main', 'Activity'), view('overview.main', 'Overview')];

const store = { 'get-session-states': [], 'get-session-notices': {}, 'get-confirmations': [], 'get-projects': [], 'get-project-tree': { projects: [{ ...PROJECT, folders: [] }] } };

async function tabs(more: Answers, missing: readonly ('get-project-vcs' | 'get-project-forges' | 'get-activity-settings')[] = []) {
  const link = createFakeLink({ ...store, ...more }, { missing });
  const hosts = createAppHosts(TABS, undefined, { viewId: 'sessions.project', target: { projectId: 'p1' } });
  const screen = await draw(<App link={link} views={TABS} hosts={hosts} quit={() => undefined} />, { width: 140, height: 20 });
  const row = async (): Promise<string> => (await screen.frame()).split('\n').find((line) => line.includes('Overview')) ?? '';
  return { screen, link, hosts, row };
}

test('a project has only the tabs that fit it, in the order of the desktop', async () => {
  const bare = await tabs({ 'get-project-vcs': { ok: true, git: false, hg: false }, 'get-project-forges': { repositories: [] }, 'get-activity-settings': { index: true, view: false } });
  assert.match(await bare.row(), /Overview +Sessions *$/);
  // A project that gets a repository, on GitHub, has its tabs: a change of the sessions alone reads nothing again.
  bare.link.answer('get-project-vcs', { ok: true, git: true });
  bare.link.answer('get-project-forges', { repositories: [{ path: '/a', github: true, gitlab: false, otherHosts: [] }] });
  await bare.screen.run(() => bare.link.emit('projects-changed', 'sessions'));
  assert.doesNotMatch(await bare.row(), /Changes/);
  await bare.screen.run(() => bare.link.emit('projects-changed', 'project'));
  assert.match(await bare.row(), /Overview +Sessions +Changes +Pulls *$/);
  await bare.screen.destroy();
});

test('what is not answered is taken to fit', async () => {
  const all = /Overview +Sessions +Changes +Pulls +Merge requests +Activity/;
  const old = await tabs({}, ['get-project-vcs', 'get-project-forges', 'get-activity-settings']);
  assert.match(await old.row(), all);
  await old.screen.destroy();
  const asking = await tabs({ 'get-project-vcs': { ok: false }, 'get-project-forges': { repositories: [], isAsking: true }, 'get-activity-settings': { error: 'no' } });
  assert.match(await asking.row(), all);
  await asking.screen.destroy();
  const gitlab = await tabs({ 'get-project-vcs': { ok: true, hg: true }, 'get-project-forges': { repositories: [{ path: '/a', github: false, gitlab: true, otherHosts: [] }] }, 'get-activity-settings': { index: false, view: true } });
  assert.match(await gitlab.row(), /Overview +Sessions +Changes +Merge requests *$/);
  await gitlab.screen.destroy();
});

test('the tab on screen stays, and what is no project tab keeps its place', () => {
  const session = view('terminal.live', 'Terminal', 'session');
  assert.deepEqual(
    orderedTabs([session, view('tasks.list', 'Tasks'), view('plan.plan', 'Plan'), view('overview.main', 'Overview')]).map((one) => one.id),
    ['terminal.live', 'overview.main', 'plan.plan', 'tasks.list'],
  );
  const none = { git: false, github: false, gitlab: false, activity: false };
  assert.deepEqual(
    fittingTabs(TABS, none, 'github.pulls').map((one) => one.id),
    ['sessions.project', 'github.pulls', 'overview.main'],
  );
});

test('a project opens on its Overview, then on the view last used of it', async () => {
  const views = [viewIn(SESSIONS, 'sessions.projects'), ...TABS, { ...view('sessions.note', 'Note'), hidden: true }];
  const link = createFakeLink({ ...store, 'get-project-plan': { plan: { phases: [] }, todos: [] }, 'get-project-icon': PICTURE, 'get-project-tree': { projects: [{ ...PROJECT, folders: [], icon: '1' }] } }, { computer: { 'list-tasks-for-projects': TASKS } });
  const hosts = createAppHosts(views);
  const screen = await draw(<App link={link} views={views} hosts={hosts} quit={() => undefined} />, { width: 140, height: 30 });
  // The side bar's row says what runs, and the list's row too.
  assert.match(await screen.frame(), /▸ Web +⚙1/);
  assert.match(await screen.frame(), /\[▣] Web +⚙ 1 task running/);
  await screen.click('▸ Web');
  assert.match(await screen.frame(), /body of p1/);
  assert.equal(hosts.navigation.places.get().top.viewId, 'overview.main');
  await screen.click('Sessions');
  await screen.click('≡ Axiboard');
  await screen.click('▸ Web');
  assert.equal(hosts.navigation.places.get().top.viewId, 'sessions.project');
  // A view that is no tab, as the note, is not what the project opens on next.
  await screen.run(() => hosts.navigation.navigation.open('sessions.note', { projectId: 'p1' }));
  await screen.click('≡ Axiboard');
  await screen.click('▸ Web');
  assert.equal(hosts.navigation.places.get().top.viewId, 'sessions.project');
  await screen.click('≡ Axiboard');
  await withPictures(screen, 139);
  assert.match(await screen.frame(), /▸ .*Web +⚙1/);
  assert.doesNotMatch(await screen.frame(), /\[▣] Web/);
  await screen.destroy();
});
