// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Pull, push, fetch and the menu of a row in the Changes view.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Answers } from '../support/fake-link';
import { DIFF, graphData, keys, open, repository, type Opened, DIFF_ID, VERSION } from './git-fixtures';

const answers = (extra: Answers = {}, repo = repository()): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repo] },
  'get-project-git-diff': { ok: true, diff: DIFF, diffId: DIFF_ID },
  'pull-project-git-branch': { ok: true },
  'get-project-git-graph': graphData(),
  'get-git-graph-remotes': { remotes: [{ name: 'origin' }] },
  'get-git-graph-repo-config': { config: { fetchAndPrune: true } },
  'run-git-graph-action': { ok: true },
  'cancel-git-graph-action': null,
  'stage-project-git-files': { ok: true },
  ...extra,
});

const view = (extra: Answers = {}, repo = repository()): Promise<Opened> => open('git.changes', answers(extra, repo));

const actions = (opened: Opened): unknown[] => opened.link.callsOf('run-git-graph-action').map((call) => [call[2], call[3]]);

test('pulls, pushes after the Push Branch dialog and fetches as the settings say', async () => {
  const opened = await view();
  await keys(opened, 'p');
  assert.equal(opened.link.callsOf('pull-project-git-branch')[0]?.[2], 'main');
  assert.match(await keys(opened, 'shift+p'), /Push Branch main/);
  await keys(opened, 'ctrl+s');
  await keys(opened, 'f');
  assert.deepEqual(actions(opened), [
    ['pushBranch', { remotes: ['origin'], branch: 'main', setUpstream: true, force: 'none' }],
    ['fetchAllRemotes', { prune: true, pruneTags: false }],
  ]);
  await opened.destroy();
});

test('says why a pull or a push did not go through', async () => {
  const opened = await view({ 'pull-project-git-branch': { error: 'diverged' }, 'get-git-graph-remotes': {}, 'get-project-git-graph': graphData({ refs: null }), 'get-git-graph-repo-config': () => Promise.reject(new Error('gone')) });
  assert.match(await keys(opened, 'p'), /diverged/);
  assert.match(await keys(opened, 'shift+p'), /no remote/);
  await keys(opened, 'f');
  assert.deepEqual(actions(opened), [['fetchAllRemotes', { prune: false, pruneTags: false }]]);
  await opened.destroy();
});

test('a push whose remotes cannot be read says why', async () => {
  const opened = await view({ 'get-git-graph-remotes': { error: 'broken config' } });
  assert.match(await keys(opened, 'shift+p'), /Push: broken config/);
  assert.equal(actions(opened).length, 0);
});

test('a push that failed says all that its hook said, not only the end the engine keeps', async () => {
  const said = Array.from({ length: 30 }, (_, at) => `hook line ${at}.`);
  const opened: Opened = await view({
    'run-git-graph-action': () => {
      for (const text of said) opened.link.emit('git-graph-action-progress', { folderPath: '/work/app', actionId: 'pushBranch', text });
      return { error: said.slice(-10).join('\n') };
    },
  });
  await keys(opened, 'shift+p');
  // The end first, as the desktop says it; the page keys go on to the whole.
  assert.match(await keys(opened, 'ctrl+s'), /Error: hook line 20\./);
  // A line of one digit is not among the ten of the end.
  assert.match(await keys(opened, 'pagedown', 'pagedown', 'pagedown'), /hook line \d\./);
  await opened.destroy();
});

test('a detached checkout has nothing to push', async () => {
  const opened = await view({}, repository({ detached: true }));
  assert.match(await keys(opened, 'shift+p'), /No branch is checked out/);
  await opened.destroy();
});

test('shows what runs, lets it be cancelled, and runs one thing at a time', async () => {
  let finish: ((value: unknown) => void) | undefined;
  const opened = await view({ 'pull-project-git-branch': () => new Promise((resolve) => (finish = resolve)) });
  assert.match(await keys(opened, 'p'), /Pull…/);
  await opened.run(() => {
    opened.link.emit('git-graph-action-progress', { folderPath: '/work/app', actionId: 'pullCurrentBranch', text: 'Receiving 50%' });
    opened.link.emit('git-graph-action-progress', { folderPath: '/elsewhere', actionId: 'pullCurrentBranch', text: 'other' });
    opened.link.emit('git-graph-action-progress');
  });
  assert.match(await opened.see(), /Pull… Receiving 50%/);
  assert.match(await keys(opened, 'p'), /Wait for Pull/);
  await keys(opened, 'x');
  assert.deepEqual(opened.link.callsOf('cancel-git-graph-action')[0]?.slice(1), ['/work/app', 'pullCurrentBranch']);
  await opened.run(() => finish?.({ ok: true }));
  assert.doesNotMatch(await opened.see(), /Receiving/);
  await keys(opened, 'x');
  assert.equal(opened.link.callsOf('cancel-git-graph-action').length, 1);
  await opened.destroy();
});

test('the menu of a repository commits, pulls, pushes, fetches and opens its history', async () => {
  const opened = await view();
  const menu = await keys(opened, '.');
  assert.match(menu, /History/);
  await keys(opened, 'down', 'return');
  assert.equal(opened.link.callsOf('pull-project-git-branch').length, 1);
  await keys(opened, '.', 'down', 'down', 'return', 'ctrl+s');
  await keys(opened, '.', 'down', 'down', 'down', 'return');
  assert.equal(actions(opened).length, 2);
  await keys(opened, '.', 'down', 'down', 'down', 'down', 'return');
  assert.equal(opened.place().viewId, 'git.graph');
  assert.match(await keys(opened, '.', 'return'), /Commit/);
  await opened.destroy();
});

test('the menu of a file stages it, edits it, picks its lines and discards it', async () => {
  const opened = await view({ 'read-project-git-edit-file': { ok: true, content: 'body', version: VERSION } });
  await keys(opened, 'down', 'down', 'down', 'down', '.', 'return');
  assert.deepEqual(opened.link.callsOf('stage-project-git-files')[0]?.slice(2), [['src/b.ts'], true]);
  assert.match(await keys(opened, '.', 'down', 'down', 'down', 'return'), /pick|\[ \]/);
  await keys(opened, 'escape');
  assert.match(await keys(opened, '.', 'down', 'down', 'down', 'down', 'return'), /body/);
  await keys(opened, 'escape');
  assert.match(await keys(opened, '.', 'down', 'return'), /Discard/);
  await keys(opened, 'n', '.', 'escape', 'h');
  assert.equal(opened.place().viewId, 'git.graph');
  await opened.destroy();
});

test('the menu of a section and a folder', async () => {
  const opened = await view();
  await keys(opened, 'down', '.');
  await keys(opened, 'escape', 't', 'down', '.', 'return');
  assert.equal(opened.link.callsOf('stage-project-git-files').length, 1);
  await opened.destroy();
});

test('shift+o and the menu open a terminal of the repository, and the menu its impact', async () => {
  const launched = { 'launch-session': { ok: true, sessionId: 't1' }, 'get-knowledge-status': { ok: true } };
  const keyed = await view(launched);
  await keys(keyed, 'shift+o');
  assert.match(JSON.stringify(keyed.link.callsOf('launch-session')[0]), /"projectPath":"\/work\/app"/);
  await keyed.destroy();
  const chosen = await view(launched);
  await keys(chosen, '.');
  await chosen.type('Open a Terminal');
  await keys(chosen, 'return');
  assert.equal(chosen.place().viewId, 'terminal.live');
  await chosen.destroy();
  const impact = await view(launched);
  await keys(impact, '.');
  await impact.type('Impact of the uncommitted');
  await keys(impact, 'return');
  assert.deepEqual(impact.place().target.focusOn, { tab: 'impact', against: 'uncommitted' });
  await impact.destroy();
});

test('with several repositories, a push says which one it is of', async () => {
  const opened = await view({ 'get-project-git-info': { repositories: [repository(), repository({ path: '/work/lib' })] } });
  assert.match(await keys(opened, 'shift+p'), /Push Branch main \(work\/app\)/);
  await opened.destroy();
});

test('a cancel the computer refuses is left at that', async () => {
  const opened = await view({ 'pull-project-git-branch': () => new Promise(() => undefined), 'cancel-git-graph-action': () => Promise.reject(new Error('too late')) });
  assert.match(await keys(opened, 'p', 'x'), /Pull…/);
  await opened.destroy();
});

test('a repository that is not git has no menu and nothing to pull', async () => {
  const opened = await view({}, repository({ git: false }));
  await keys(opened, '.', 'p', 'shift+p', 'f');
  assert.equal(opened.link.callsOf('pull-project-git-branch').length + actions(opened).length, 0);
  await keys(opened, 'down', '.', 'i', 'l', 'e', 's', 'a');
  assert.equal(opened.link.callsOf('stage-project-git-files').length, 0);
  await opened.destroy();
});
