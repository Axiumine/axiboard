// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop palette's Git commands of the project in front, and what Changes does when one asks it to.
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { App, createAppHosts } from '../../src/ui/app';
import type { ViewDefinition } from '../../src/ui/contract';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { GitFront } from '../../src/views/git/front';
import { VIEWS as GIT } from '../../src/views/git/index';
import { createDemoLink } from '../support/demo-data';
import type { Answers } from '../support/fake-link';
import { draw } from '../support/harness';
import { createHosts, renderInShell } from '../support/render-view';
import { PROJECT } from './fixtures';
import { keys, open, repository } from './git-fixtures';

const Nothing = (): null => null;
const front = GIT.find((one) => one.id === 'git.changes')?.front;
const VIEWS: readonly ViewDefinition[] = [
  { id: 'git.changes', title: 'Changes', scope: 'project', component: Nothing, ...(front ? { front } : {}) },
  { id: 'worktrees.list', title: 'Worktrees', scope: 'project', component: Nothing },
];

const APP = repository();
const LIB = repository({ path: '/work/lib', branch: 'dev' });
const BRANCHES = {
  local: [
    { name: 'main', head: 'a', upstream: '' },
    { name: 'feat', head: 'b', upstream: '' },
  ],
  remote: [],
  checkedOut: {},
  defaultBranch: 'main',
  mainBranch: 'main',
};
const METHODS: readonly RemoteMethod[] = ['get-project-git-info', 'run-git-graph-action', 'pull-project-git-branch', 'list-worktree-branches'];

async function show(answers: Answers = {}) {
  const link = createDemoLink();
  const given: Answers = { 'get-project-git-info': { repositories: [APP, repository({ path: '/work/plain', git: false })] }, 'run-git-graph-action': {}, 'pull-project-git-branch': {}, 'list-worktree-branches': BRANCHES, ...answers };
  for (const method of METHODS.filter((one) => one in given)) link.answer(method, given[method]);
  const hosts = createAppHosts(VIEWS);
  const screen = await draw(<App link={link} views={VIEWS} hosts={hosts} quit={() => undefined} />, { width: 120, height: 30 });
  const commandOf = (id: string) =>
    hosts.commands.offered
      .get()
      .flat()
      .find((one) => one.id === id);
  const run = async (id: string): Promise<void> => {
    await screen.run(() => hosts.navigation.navigation.open('git.changes', { projectId: 'notes' }));
    const command = commandOf(id) ?? assert.fail(`not offered: ${id}`);
    await screen.run(command.run);
  };
  const asked = () => hosts.dialogs.asked.get()[0];
  const reply = (value: string | null): Promise<void> =>
    screen.run(() => {
      const dialog = asked();
      if (dialog?.kind === 'pick') dialog.answer(value);
    });
  const sent = () => link.callsOf('run-git-graph-action').map(([, ...rest]) => rest);
  const place = () => hosts.navigation.places.get().top;
  return { ...screen, link, commandOf, run, asked, reply, sent, place };
}

test('with one repository they act on it at once, and say how it went', async () => {
  const shell = await show();
  assert.equal(shell.commandOf('git:pull'), undefined);
  await shell.run('git:pull');
  assert.equal(shell.commandOf('git:pull')?.group, 'Git · field-notes');
  assert.match(await shell.frame(), /work\/app: pulled\./);
  await shell.run('git:fetch');
  assert.match(await shell.frame(), /work\/app: fetched\./);
  assert.deepEqual(shell.link.callsOf('pull-project-git-branch'), [['notes', '/work/app', 'main']]);
  assert.deepEqual(shell.sent(), [['/work/app', 'fetchAllRemotes', { prune: false, pruneTags: false }]]);
  shell.link.answer('pull-project-git-branch', { ok: false, error: 'no remote' });
  await shell.run('git:pull');
  assert.match(await shell.frame(), /no remote/);
  await shell.destroy();
});

test('with the side bar on another project a new worktree is of that one, and the rest of the one on screen', async () => {
  const first = { ...PROJECT, id: 'one', name: 'First' };
  const second = { ...PROJECT, id: 'two', name: 'Second' };
  const data: LiveSessions = { projects: [first, second], folders: [], live: {}, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => undefined };
  const hosts = createHosts(createDemoLink(), 'git.changes', {});
  const groupsOf = async (projectId: string): Promise<(string | undefined)[]> => {
    const screen = await renderInShell(<GitFront target={{ projectId: first.id }} where={{ projectId }} data={data} />, hosts);
    const offered = hosts.stores.commands.offered.get().flat();
    const groups = ['git:commit', 'git:worktree'].map((id) => offered.find((one) => one.id === id)?.group);
    await screen.destroy();
    return groups;
  };
  assert.deepEqual(await groupsOf(second.id), [`Git · ${first.name}`, `Git · ${second.name}`]);
  // Where the user is in no project there is no worktree to make.
  assert.deepEqual(await groupsOf(''), [`Git · ${first.name}`, undefined]);
});

test('what has a dialog opens in Changes on the repository, and a new worktree in Worktrees', async () => {
  const shell = await show();
  for (const act of ['commit', 'push', 'branch', 'stash']) {
    await shell.run(`git:${act}`);
    assert.deepEqual([shell.place().viewId, shell.place().target.folder, shell.place().target.focusOn], ['git.changes', '/work/app', { act, repo: '/work/app' }]);
  }
  await shell.run('git:worktree');
  assert.deepEqual([shell.place().viewId, shell.place().target.focusOn], ['worktrees.list', { create: '/work/app' }]);
  await shell.destroy();
});

test('a branch is switched to once picked, and with several repositories one is asked first', async () => {
  const shell = await show({ 'get-project-git-info': { repositories: [APP, LIB] } });
  await shell.run('git:switch');
  assert.equal(shell.asked()?.title, 'Switch branch…');
  await shell.reply('/work/app');
  const dialog = shell.asked();
  assert.deepEqual(dialog?.kind === 'pick' && dialog.choices.map((choice) => choice.title), ['feat']);
  await shell.reply('feat');
  assert.deepEqual(shell.sent(), [['/work/app', 'checkoutBranchImmediate', { name: 'feat' }]]);
  await shell.run('git:switch');
  await shell.reply('/work/lib');
  await shell.reply(null);
  await shell.run('git:switch');
  await shell.reply(null);
  assert.equal(shell.sent().length, 1);
  await shell.destroy();
});

test('a repository on no branch, whose commit the computer does not say, is acted on the same', async () => {
  const bare: Repository = { path: '/work/app', mode: 'in-place', git: true };
  const shell = await show({ 'get-project-git-info': { repositories: [bare, LIB] } });
  await shell.run('git:pull');
  await shell.reply('/work/app');
  assert.deepEqual(shell.link.callsOf('pull-project-git-branch'), [['notes', '/work/app', 'HEAD']]);
  await shell.destroy();
  for (const act of ['branch', 'stash']) {
    const opened = await open('git.changes', answers({ 'get-project-git-info': { repositories: [bare] } }), { target: { projectId: `bare-${act}`, focusOn: { act, repo: '/work/app' } } });
    assert.match(await keys(opened), /Create Branch|Stash uncommitted changes/);
    await opened.destroy();
  }
});

test('a project with no repository, or one that cannot be read, says so', async () => {
  const none = await show({ 'get-project-git-info': {} });
  await none.run('git:pull');
  assert.match(await none.frame(), /This project has no Git repository/);
  await none.destroy();
  const refused = await show({ 'get-project-git-info': { error: 'no such project' } });
  await refused.run('git:pull');
  assert.match(await refused.frame(), /Git: no such project/);
  await refused.destroy();
});

const answers = (extra: Answers = {}): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repository({ head: 'abcdef1234567890' })] },
  'get-git-graph-remotes': { remotes: [{ name: 'origin' }] },
  'get-git-graph-global-preferences': { preferences: {} },
  ...extra,
});

const asked = (act: string, repo = '/work/app') => open('git.changes', answers(), { target: { projectId: `asked-${act}-${repo.length}`, folder: repo, focusOn: { act, repo } } });

test('Changes opens the commit panel, or the dialog, that was asked for', async () => {
  for (const [act, said] of [
    ['commit', /Commit/],
    ['push', /Push Branch main/],
    ['branch', /Create Branch/],
    ['stash', /Stash uncommitted changes/],
  ] as const) {
    const opened = await asked(act);
    assert.match(await keys(opened), said);
    await opened.destroy();
  }
});

test('nothing is done on another repository than the one asked for, and nothing for what is not known', async () => {
  const gone = await asked('push', '/work/gone');
  assert.match(await gone.see(), /That repository is not in this project any more/);
  assert.equal(gone.link.callsOf('get-git-graph-remotes').length, 0);
  await gone.destroy();
  const unknown = await asked('nothing');
  assert.doesNotMatch(await unknown.see(), /Push Branch|Create Branch|Stash uncommitted/);
  await unknown.destroy();
});
