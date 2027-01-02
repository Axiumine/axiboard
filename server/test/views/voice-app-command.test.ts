// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands of the app the voice asks for: what does each here, what there is nothing to do it on, and that nothing
// begins past its time, with a dialog open or with something not saved.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, type ReactNode } from 'react';
import type { LiveState } from '@axiboard/shared/session-rows';
import type { AppCommand, ProjectTab } from '../../../src/common/shortcuts/app-commands';
import { PROJECT_TABS } from '../../../src/common/shortcuts/app-commands';
import type { ViewTarget } from '../../src/ui/contract';
import type { LiveSessions } from '../../src/ui/live-sessions';
import type { Command } from '../../src/ui/palette-model';
import { useVcs } from '../../src/views/git/vcs';
import { runAsked, TABS, type Here } from '../../src/views/voice/app-command';
import { ALL_VIEWS } from '../../src/views/index';
import { createFakeLink, type Answers } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';
import { PROJECT } from './fixtures';

const session = (sessionId: string, type = 'session') => ({ sessionId, projectPath: PROJECT.root, type });
const running: LiveState = { busy: false, attention: false, exited: false, starting: false };
const DATA: LiveSessions = {
  projects: [{ ...PROJECT, folders: [{ path: '/work/attached', mode: 'in-place' }] }],
  folders: [{ folder: '-work-harbor', projectPath: PROJECT.root, sessions: [session('live'), session('other'), session('stopped'), session('shell', 'terminal')] }],
  live: { live: running, other: { ...running, exited: true } },
  notices: { ready: new Set(), attention: new Set() },
  confirmations: [],
  loading: false,
  error: null,
  reload: () => undefined,
};

const ANSWERS: Answers = {
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-activity-settings': { view: true, index: true },
  'get-project-tree': { projects: DATA.projects },
  'get-session-states': [
    { sessionId: 'just-started', exited: false },
    { sessionId: 'just-ended', exited: true },
  ],
};

interface Setup {
  readonly target?: ViewTarget;
  readonly offered?: readonly string[];
  readonly answers?: Answers;
  readonly data?: LiveSessions;
  readonly more?: Partial<Here>;
}

function setup({ target = {}, offered = [], answers = {}, data = DATA, more = {} }: Setup = {}) {
  const ran: string[] = [];
  const opened: [string, ViewTarget][] = [];
  const link = createFakeLink({ ...ANSWERS, ...answers });
  const commands: Command[] = offered.map((id) => ({ id, label: id, group: 'App', run: () => ran.push(id) }));
  const here: Here = { link, data, target, commands, open: (viewId, at) => opened.push([viewId, at]), isBusy: false, canRead: () => true, ...more };
  const run = (asked: AppCommand, until = Date.now() + 1000): Promise<boolean> => runAsked({ ...asked, until }, () => here);
  return { run, ran, opened, link };
}

const command = (id: Extract<AppCommand, { kind: 'command' }>['id']): AppCommand => ({ kind: 'command', id });

test('a command runs what is offered by its id, and nothing else', async () => {
  const { run, ran } = setup({ offered: ['new-menu', 'session-window', 'detach-sidebar', 'voice'] });
  assert.equal(await run(command('new-menu')), true);
  assert.equal(await run(command('voice')), true);
  assert.equal(await run(command('session-window')), false);
  assert.equal(await run(command('detach-sidebar')), false);
  assert.equal(await run(command('rename')), false);
  assert.deepEqual(ran, ['new-menu', 'voice']);
});

test('nothing begins past its time, nor with a dialog open or something not saved', async () => {
  const late = setup({ offered: ['new-menu'] });
  assert.equal(await late.run(command('new-menu'), Date.now() - 1), false);
  const busy = setup({ offered: ['new-menu'], more: { isBusy: true } });
  assert.equal(await busy.run(command('new-menu')), false);
  assert.deepEqual([...late.ran, ...busy.ran], []);
  // Looked at again once the project has said what it has: a dialog may have come meanwhile.
  let isBusy = false;
  const opened: string[] = [];
  const link = createFakeLink({
    'get-project-vcs': () => {
      isBusy = true;
      return { ok: true, git: true };
    },
  });
  const done = await runAsked({ kind: 'project', projectId: 'p1', tab: 'git', until: Date.now() + 1000 }, () => ({ link, data: DATA, target: {}, commands: [], open: (viewId) => opened.push(viewId), isBusy, canRead: () => true }));
  assert.deepEqual([done, opened], [false, []]);
});

test('each of the project’s tabs opens its view, which needs what that view needs', async () => {
  for (const tab of PROJECT_TABS) {
    const view = ALL_VIEWS.find((one) => one.id === TABS[tab].viewId);
    assert.equal(TABS[tab].needs, view?.needs, tab);
  }
  const { run, opened } = setup({ answers: { 'get-project-vcs': { ok: true, git: true, hg: true } } });
  for (const tab of PROJECT_TABS) assert.equal(await run({ kind: 'project', projectId: 'p1', tab }), true, tab);
  assert.deepEqual(
    opened,
    PROJECT_TABS.map((tab) => [TABS[tab].viewId, { projectId: 'p1' }]),
  );
});

/** What the Git views of the project read. */
function Reading(): ReactNode {
  return createElement('text', null, `reads ${useVcs('p1').vcs}.`);
}

test('the Git tab and the Mercurial tab of a project that has both open on the one asked for', async () => {
  const answers: Answers = { 'get-project-vcs': { ok: true, git: true, hg: true } };
  const { run } = setup({ answers });
  for (const tab of ['hg', 'git', 'hg'] as const) {
    assert.equal(await run({ kind: 'project', projectId: 'p1', tab }), true);
    const screen = await renderInShell(createElement(Reading), createHosts(createFakeLink(answers), 'git.changes', {}), { width: 40, height: 4 });
    const frame = await screen.frame();
    assert.ok(frame.includes(`reads ${tab}.`), frame);
    await screen.destroy();
  }
});

test('a project opens on its Overview, and a tab asked with no project named is of the one in front', async () => {
  const { run, opened } = setup({ target: { projectId: 'p1' } });
  assert.equal(await run({ kind: 'project', projectId: 'p1' }), true);
  assert.equal(await run({ kind: 'tab', tab: 'plan' }), true);
  assert.equal(await run(command('project-todos')), true);
  assert.deepEqual(
    opened.map(([viewId]) => viewId),
    ['overview.main', 'plan.plan', 'plan.todos'],
  );
  assert.equal(await run({ kind: 'project', projectId: 'gone' }), false);
  assert.equal(await setup().run({ kind: 'tab', tab: 'plan' }), false);
});

test('a tab the project has not, or whose view is not offered, is nothing to do', async () => {
  const none = (tab: ProjectTab, answers: Answers = {}): Promise<boolean> => setup({ answers }).run({ kind: 'project', projectId: 'p1', tab });
  assert.equal(await none('hg'), false);
  assert.equal(await none('git', { 'get-project-vcs': { ok: true, git: false, hg: true } }), false);
  assert.equal(await none('git', { 'get-project-vcs': { ok: false } }), true);
  assert.equal(await none('hg', { 'get-project-vcs': { ok: false } }), false);
  assert.equal(await none('activity', { 'get-activity-settings': { view: false, index: true } }), false);
  assert.equal(await none('activity', { 'get-activity-settings': { error: 'no' } }), false);
  const without = setup({ more: { link: createFakeLink({}, { missing: ['get-project-vcs', 'get-activity-settings', 'get-merge-queue'] }) } });
  assert.equal(await without.run({ kind: 'project', projectId: 'p1', tab: 'git' }), true);
  assert.equal(await without.run({ kind: 'project', projectId: 'p1', tab: 'hg' }), false);
  assert.equal(await without.run({ kind: 'project', projectId: 'p1', tab: 'activity' }), true);
  assert.equal(await without.run({ kind: 'project', projectId: 'p1', tab: 'queue' }), false);
});

test('a running session opens on its terminal, a stopped agent on its messages, a stopped terminal not at all', async () => {
  const { run, opened } = setup();
  assert.equal(await run({ kind: 'session', sessionId: 'live' }), true);
  assert.equal(await run({ kind: 'session', sessionId: 'stopped' }), true);
  assert.equal(await run({ kind: 'session', sessionId: 'shell' }), false);
  assert.equal(await run({ kind: 'session', sessionId: 'unknown' }), false);
  assert.deepEqual(opened, [
    ['terminal.live', { sessionId: 'live' }],
    ['sessions.chat', { sessionId: 'stopped' }],
  ]);
});

test('a session the lists here do not have yet is asked of the engine, and opens on its terminal while it runs', async () => {
  const { run, opened, link } = setup();
  assert.equal(await run({ kind: 'session', sessionId: 'just-started' }), true);
  assert.equal(await run({ kind: 'session', sessionId: 'just-ended' }), false);
  assert.deepEqual(opened, [['terminal.live', { sessionId: 'just-started' }]]);
  // One that is known to run is not asked about.
  assert.equal(await run({ kind: 'session', sessionId: 'live' }), true);
  assert.equal(link.callsOf('get-session-states').length, 2);
  const odd = setup({ answers: { 'get-session-states': null } });
  assert.equal(await odd.run({ kind: 'session', sessionId: 'just-started' }), false);
});

test('the previous and the next session are asked for only where there is another one running', async () => {
  const two: LiveSessions = { ...DATA, live: { live: running, other: running } };
  const offered = ['previous-session', 'next-session'];
  const alone = setup({ offered, target: { sessionId: 'live' } });
  assert.equal(await alone.run(command('next-session')), false);
  const more = setup({ offered, target: { sessionId: 'live' }, data: two });
  assert.equal(await more.run(command('next-session')), true);
  assert.equal(await more.run(command('previous-session')), true);
  assert.deepEqual(more.ran, ['next-session', 'previous-session']);
});

test('a file of one of the project’s folders opens in its editor', async () => {
  const { run, opened } = setup();
  assert.equal(await run({ kind: 'file', projectId: 'p1', folder: '/work/attached', path: 'src/a.ts' }), true);
  assert.equal(await run({ kind: 'file', projectId: 'p1', folder: '/elsewhere', path: 'a' }), false);
  assert.equal(await run({ kind: 'file', projectId: 'gone', folder: PROJECT.root, path: 'a' }), false);
  assert.deepEqual(opened, [['files.editor', { projectId: 'p1', folder: '/work/attached', focusOn: { path: 'src/a.ts' } }]]);
});

test('a page of Settings is its command, with Settings alone for none', async () => {
  const { run, ran } = setup({ offered: ['settings', 'settings:voice'] });
  assert.equal(await run({ kind: 'settings' }), true);
  assert.equal(await run({ kind: 'settings', page: 'voice' }), true);
  assert.equal(await run({ kind: 'settings', page: 'editor' }), false);
  assert.deepEqual(ran, ['settings', 'settings:voice']);
});

test('the prompt improver is run once the session’s terminal is on screen', async () => {
  let looks = 0;
  const { run, ran, opened } = setup({ target: { sessionId: 'live' }, offered: ['improve-prompt'], more: { canRead: () => (looks += 1) > 2 } });
  assert.equal(await run(command('improve-prompt')), true);
  assert.deepEqual([opened, ran, looks], [[['terminal.live', { sessionId: 'live' }]], ['improve-prompt'], 3]);
  // One whose prompt never reads is run after a moment: the improver then says why.
  const never = setup({ target: { sessionId: 'live' }, offered: ['improve-prompt'], more: { canRead: () => false } });
  assert.equal(await never.run(command('improve-prompt')), true);
  assert.deepEqual(never.ran, ['improve-prompt']);
  const nothing: readonly Setup[] = [{ target: {} }, { target: { sessionId: 'stopped' } }, { target: { sessionId: 'live' }, offered: [] }];
  for (const more of nothing) {
    const none = setup({ offered: ['improve-prompt'], ...more });
    assert.equal(await none.run(command('improve-prompt')), false);
    assert.deepEqual(none.opened, []);
  }
});
