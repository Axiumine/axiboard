// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a commit in the History, and the keys that act on its repository.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Answers } from '../support/fake-link';
import { graphData, keys, open, repository, type Opened } from './git-fixtures';

const answers = (extra: Answers = {}): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repository()] },
  'get-project-git-graph': graphData(),
  'get-git-graph-repo-config': { config: {} },
  'get-git-graph-global-preferences': {},
  'get-git-graph-remotes': { remotes: [{ name: 'origin' }] },
  'run-git-graph-action': { ok: true },
  'pull-project-git-branch': { ok: true },
  'create-git-graph-archive': { ok: true, absPath: '/work/Downloads/main.zip' },
  'get-git-graph-tag-details': { ok: true, tag: { tagger: 'Ann', email: 'ann@example.com', date: '2026-12-01T10:00:00Z', message: 'Release\n', commitHash: 'f'.repeat(40) } },
  'get-git-graph-compare-detail': { ok: true },
  ...extra,
});

const view = (extra: Answers = {}, options = {}): Promise<Opened> => open('git.graph', answers(extra), options);

/** Opens the menu of the merge commit and picks the entry whose title matches. */
async function choose(opened: Opened, title: string): Promise<string> {
  await keys(opened, 'escape', '.');
  await opened.type(title);
  return keys(opened, 'return');
}

const toMerge = (opened: Opened): Promise<string> => keys(opened, 'down', 'down');

const actions = (opened: Opened): unknown[] => opened.link.callsOf('run-git-graph-action').map((call) => call[2]);

test('makes a branch after asking its name, and leaves it without one', async () => {
  const opened = await view();
  await toMerge(opened);
  assert.match(await choose(opened, 'New branch here'), /Create Branch/);
  await opened.type('topic');
  // The name, then the other options: the first line sends it.
  assert.match(await keys(opened, 'return'), /\[ \] Check out/);
  await keys(opened, 'return');
  assert.match(JSON.stringify(opened.link.callsOf('run-git-graph-action')[0]?.[3]), /"name":"topic"/);
  await choose(opened, 'New branch here');
  await keys(opened, 'escape');
  assert.equal(actions(opened).length, 1);
  await opened.destroy();
});

test('asks before what cannot be undone', async () => {
  const opened = await view();
  await toMerge(opened);
  assert.match(await choose(opened, 'Delete tag v1'), /\[ \] Also delete this tag on the remote/);
  assert.match(await keys(opened, 'return'), /Delete tag v1\?/);
  await keys(opened, 'n');
  assert.equal(actions(opened).length, 0);
  await choose(opened, 'Delete tag v1');
  await keys(opened, 'return', 'y');
  assert.deepEqual(actions(opened), ['deleteTag']);
  await opened.destroy();
});

test('a branch not merged offers to force its deletion, and a refusal is said', async () => {
  let asked = 0;
  const refusal = { error: 'not fully merged' };
  const inTurn = [refusal, { ok: true }, refusal, refusal];
  const opened = await view({ 'run-git-graph-action': () => inTurn[asked++] });
  // The commit of the branch feat.
  await keys(opened, 'down', 'down', 'down');
  await choose(opened, 'Delete feat');
  assert.match(await keys(opened, 'return', 'y'), /Force delete anyway/);
  await keys(opened, 'y');
  assert.deepEqual(actions(opened), ['deleteBranch', 'deleteBranch']);
  await choose(opened, 'Delete feat');
  await keys(opened, 'return', 'y');
  assert.match(await keys(opened, 'n'), /not fully merged/);
  await opened.destroy();
});

test('makes an archive in the format chosen', async () => {
  const opened = await view();
  await toMerge(opened);
  assert.match(await choose(opened, 'Create archive of main'), /zip/);
  assert.match(await keys(opened, 'return'), /main\.zip/);
  await choose(opened, 'Create archive of main');
  await keys(opened, 'escape');
  assert.equal(opened.link.callsOf('create-git-graph-archive').length, 1);
  await opened.destroy();
});

test('shows the details of a tag, or why it cannot', async () => {
  const opened = await view();
  await toMerge(opened);
  const details = await choose(opened, 'Tag v1: view details');
  assert.match(details, /Tagger: Ann <ann@example\.com>/);
  assert.match(details, /Release/);
  await keys(opened, 'return');
  await opened.destroy();
  const bare = await view({ 'get-git-graph-tag-details': { ok: true, tag: { tagger: 'Bo', email: null, date: null, message: ' ', commitHash: 'f'.repeat(40) } } });
  await toMerge(bare);
  assert.match(await choose(bare, 'Tag v1: view details'), /Tagger: Bo/);
  await bare.destroy();
  const failed = await view({ 'get-git-graph-tag-details': { error: 'no such tag' }, 'create-git-graph-archive': { ok: true } });
  await toMerge(failed);
  assert.match(await choose(failed, 'Tag v1: view details'), /no such tag/);
  await choose(failed, 'Create archive of v1');
  assert.match(await keys(failed, 'return'), /Downloads folder/);
  await failed.destroy();
});

test('copies a hash, ticks, and compares with the ticked commit', async () => {
  const opened = await view();
  await toMerge(opened);
  await choose(opened, 'Copy the commit hash');
  await choose(opened, 'Select or unselect');
  // Not `choose`: its escape would drop the tick.
  await keys(opened, 'down', '.');
  await opened.type('Compare with');
  await keys(opened, 'return');
  assert.equal(opened.link.callsOf('get-git-graph-compare-detail').length, 1);
  await opened.destroy();
});

test('pulls, pushes, fetches and opens the settings of the repository', async () => {
  const opened = await view();
  await keys(opened, 'p', 'shift+p', 'f', 'x');
  assert.equal(opened.link.callsOf('pull-project-git-branch').length, 1);
  assert.deepEqual(actions(opened), ['pushBranch', 'fetchAllRemotes']);
  await keys(opened, 's');
  assert.equal(opened.place().viewId, 'git.settings');
  await opened.destroy();
});

test('a menu with no remotes and no archive, on Mercurial', async () => {
  const opened = await view({ 'get-project-vcs': { ok: true, git: true, hg: true }, 'get-git-graph-remotes': () => Promise.reject(new Error('none')) }, { missing: ['create-git-graph-archive', 'get-git-graph-tag-details'] });
  await keys(opened, 'm');
  await toMerge(opened);
  const menu = await keys(opened, '.');
  assert.doesNotMatch(menu, /archive|Push tag/);
  await keys(opened, 'escape', 's', 'm');
  assert.equal(opened.place().viewId, 'git.graph');
  await opened.destroy();
});
