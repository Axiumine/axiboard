// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a row of the History, its dialogs and the keys that act on its repository.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Answers } from '../support/fake-link';
import { commit, graphData, hashOf, keys, open, repository, type Opened } from './git-fixtures';

const answers = (extra: Answers = {}): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repository()] },
  'get-project-git-graph': graphData(),
  'get-git-graph-repo-config': { config: {} },
  'get-git-graph-global-preferences': {},
  'get-git-graph-remotes': { remotes: [{ name: 'origin', url: 'git@github.com:me/app.git' }] },
  'run-git-graph-action': { ok: true },
  'pull-project-git-branch': { ok: true },
  'create-git-graph-archive': { ok: true, absPath: '/work/Downloads/main.zip' },
  'get-git-graph-tag-details': { ok: true, tag: { tagger: 'Ann', email: 'ann@example.com', date: '2026-12-01T10:00:00Z', message: 'Release\n', commitHash: 'f'.repeat(40) } },
  'get-git-graph-compare-detail': { ok: true },
  'get-knowledge-status': { ok: true },
  'launch-session': { ok: true, sessionId: 't1' },
  'get-session-states': [{ sessionId: 't1' }],
  'terminal-input': null,
  ...extra,
});

const view = (extra: Answers = {}, options = {}): Promise<Opened> => open('git.graph', answers(extra), options);

/** Opens the menu of the row under the cursor and picks the entry whose title matches. */
async function choose(opened: Opened, title: string): Promise<string> {
  await keys(opened, '.');
  await opened.type(title);
  return keys(opened, 'return');
}

/** The rows: the uncommitted changes, the stash, then the commits merge, feat, main and root. */
const to = (opened: Opened, row: number): Promise<string> => keys(opened, ...Array.from({ length: row }, () => 'down'));

const STASH = 1;
const MERGE = 2;
const FEAT = 3;
const ROOT = 5;

const ran = (opened: Opened): unknown[] => opened.link.callsOf('run-git-graph-action').map((call) => [call[2], call[3]]);

test('makes a branch with the name and the fields of its dialog', async () => {
  const opened = await view();
  await to(opened, MERGE);
  assert.match(await choose(opened, 'Create Branch'), /Check out/);
  await opened.type('topic');
  await keys(opened, 'ctrl+s');
  assert.deepEqual(ran(opened), [['createBranch', { name: 'topic', commit: hashOf('merge'), checkOut: false }]]);
  await choose(opened, 'Create Branch');
  assert.match(await keys(opened, 'ctrl+s'), /Name is required/);
  await keys(opened, 'escape');
  assert.equal(ran(opened).length, 1);
  await opened.destroy();
});

test('asks before what cannot be undone', async () => {
  const opened = await view();
  await to(opened, MERGE);
  assert.match(await choose(opened, 'Tag v1: Delete Tag'), /Delete tag v1\?/);
  await keys(opened, 'ctrl+s', 'n');
  assert.equal(ran(opened).length, 0);
  await keys(opened, 'ctrl+s', 'y');
  assert.deepEqual(ran(opened), [['deleteTag', { name: 'v1', deleteOnRemotes: [] }]]);
  await opened.destroy();
});

test('a branch not merged offers to force its deletion', async () => {
  let asked = 0;
  const inTurn = [{ error: 'not fully merged' }, { ok: true }];
  const opened = await view({ 'run-git-graph-action': () => inTurn[asked++] });
  await to(opened, FEAT);
  await choose(opened, 'feat: Delete Branch');
  assert.match(await keys(opened, 'ctrl+s', 'y'), /Force delete anyway/);
  await keys(opened, 'y');
  assert.deepEqual(ran(opened), [
    ['deleteBranch', { name: 'feat', forceDelete: false, deleteOnRemotes: [] }],
    ['deleteBranch', { name: 'feat', forceDelete: true, deleteOnRemotes: [] }],
  ]);
  await opened.destroy();
});

test('merges a branch into the current one, and not when another was checked out meanwhile', async () => {
  const opened = await view();
  await to(opened, FEAT);
  assert.match(await choose(opened, 'feat: Merge into current branch'), /Merge into current branch main/);
  await keys(opened, 'ctrl+s');
  assert.deepEqual(ran(opened), [['merge', { ref: 'feat', refType: 'branch', noFastForward: true, noCommit: false, squash: false, squashMessageFormat: 'default' }]]);
  await choose(opened, 'feat: Merge into current branch');
  opened.link.answer('get-project-git-info', { repositories: [repository({ branch: 'other' })] });
  assert.match(await keys(opened, 'ctrl+s'), /checked-out branch is now 'other'/);
  assert.equal(ran(opened).length, 1);
  await opened.destroy();
});

test('puts an interactive rebase at the prompt of a new terminal, and runs nothing', async () => {
  const opened = await view({ 'run-git-graph-action': { ok: true, command: 'git rebase -i abc' } });
  await to(opened, ROOT);
  await choose(opened, 'Rebase current branch on this Commit');
  await keys(opened, 'down', 'space', 'ctrl+s');
  assert.equal(opened.link.callsOf('run-git-graph-action')[0]?.[2], 'rebaseInteractive');
  assert.match(JSON.stringify(opened.link.callsOf('launch-session')[0]), /"runtime":"terminal"/);
  assert.match(JSON.stringify(opened.link.callsOf('terminal-input')), /git rebase -i abc/);
  assert.doesNotMatch(JSON.stringify(opened.link.callsOf('terminal-input')), /\\r/);
  assert.equal(opened.place().viewId, 'terminal.live');
  await opened.destroy();
});

test('reverts a commit after a yes', async () => {
  const opened = await view();
  await to(opened, ROOT);
  assert.match(await choose(opened, 'Revert'), /Reverts this commit on top of the current branch/);
  await keys(opened, 'return');
  assert.deepEqual(ran(opened), [['revert', { commit: hashOf('root') }]]);
  await opened.destroy();
});

test('drops a commit with one child that is no merge, after a yes', async () => {
  const linear = graphData({ uncommitted: null, stashes: [], commits: [commit('c', ['b'], { isHead: true }), commit('b', ['a']), commit('a', [])] });
  const opened = await view({ 'get-project-git-graph': linear });
  await keys(opened, 'down');
  assert.match(await choose(opened, 'Drop'), /cannot be undone/);
  await keys(opened, 'y');
  assert.deepEqual(ran(opened), [['dropCommit', { commit: hashOf('b') }]]);
  await opened.destroy();
});

test('applies a stash, sending the hash that was shown', async () => {
  const opened = await view();
  await to(opened, STASH);
  assert.match(await choose(opened, 'Apply Stash'), /Reinstate Index/);
  await keys(opened, 'ctrl+s');
  assert.deepEqual(ran(opened), [['stashApply', { stashRef: 'stash@{0}', stashHash: hashOf('stash'), reinstateIndex: false }]]);
  await opened.destroy();
});

test('the uncommitted changes are cleaned, and their impact opened', async () => {
  const opened = await view();
  await choose(opened, 'Clean untracked files');
  assert.match(await keys(opened, 'ctrl+s'), /permanently deletes/);
  await keys(opened, 'y');
  assert.deepEqual(ran(opened), [['cleanUntracked', { removeDirectories: false }]]);
  await choose(opened, 'Impact of the uncommitted changes');
  assert.equal(opened.place().viewId, 'knowledge.graph');
  assert.deepEqual(opened.place().target.focusOn, { tab: 'impact', against: 'uncommitted' });
  await opened.destroy();
});

test('a remote branch is deleted after a yes', async () => {
  const opened = await view();
  await to(opened, MERGE);
  assert.match(await choose(opened, 'origin/main: Delete Remote Branch'), /Delete branch main on remote origin\?/);
  await keys(opened, 'y');
  assert.deepEqual(ran(opened), [['deleteRemoteBranch', { remote: 'origin', shortName: 'main' }]]);
  await opened.destroy();
});

test('an issue of a subject and a new pull request are shown as links to copy', async () => {
  const config = { issueLinking: { regex: 'commit (\\w+)', url: 'https://example.com/issues/$1' }, pullRequestProvider: { kind: 'github' } };
  const opened = await view({ 'get-git-graph-repo-config': { config } });
  await to(opened, MERGE);
  assert.match(await choose(opened, 'View Issue commit merge'), /https:\/\/example\.com\/issues\/merge/);
  assert.match(await keys(opened, 'return'), /clipboard|cannot copy/);
  assert.match(await choose(opened, 'main: Create Pull Request'), /github\.com\/me\/app\/compare\/main\.\.\.main/);
  await keys(opened, 'escape');
  await opened.destroy();
});

test('a new pull request and an issue of the project open in the views of its forge', async () => {
  const config = { issueLinking: { regex: 'commit (merge)', url: 'https://github.com/me/app/issues/5' }, pullRequestProvider: { kind: 'github' } };
  const forges = { repositories: [{ path: '/work/app', github: true, gitlab: false, otherHosts: [] }] };
  const opened = await view({ 'get-git-graph-repo-config': { config }, 'get-project-forges': forges });
  await to(opened, MERGE);
  await choose(opened, 'main: Create Pull Request');
  assert.equal(opened.place().viewId, 'github.pulls');
  assert.equal(opened.place().target.folder, '/work/app');
  assert.deepEqual(opened.place().target.focusOn, { new: '1', head: 'main', remote: 'origin' });
  await choose(opened, 'View Issue commit merge');
  assert.equal(opened.place().viewId, 'github.issues');
  assert.deepEqual(opened.place().target.focusOn, { number: '5', remote: 'origin' });
  await opened.destroy();
});

test('a repository that is not on the forge the setting names gives the address', async () => {
  const config = { pullRequestProvider: { kind: 'gitlab' } };
  const opened = await view({ 'get-git-graph-repo-config': { config }, 'get-project-forges': { repositories: [{ path: '/work/app', github: true, gitlab: false, otherHosts: [] }] } });
  await to(opened, MERGE);
  assert.match(await choose(opened, 'main: Create Pull Request'), /gitlab\.com\/me\/app/);
  assert.equal(opened.place().viewId, 'git.graph');
  await opened.destroy();
});

test('makes an archive in the format chosen, and shows the details of a tag', async () => {
  const opened = await view();
  await to(opened, MERGE);
  assert.match(await choose(opened, 'main: Create Archive'), /zip/);
  assert.match(await keys(opened, 'return'), /main\.zip/);
  await choose(opened, 'main: Create Archive');
  await keys(opened, 'escape');
  assert.equal(opened.link.callsOf('create-git-graph-archive').length, 1);
  const details = await choose(opened, 'Tag v1: View Details');
  assert.match(details, /Tagger: Ann <ann@example\.com>/);
  assert.match(details, /Release/);
  await keys(opened, 'return');
  await opened.destroy();
  const failed = await view({ 'get-git-graph-tag-details': { error: 'no such tag' }, 'create-git-graph-archive': { ok: true } });
  await to(failed, MERGE);
  assert.match(await choose(failed, 'Tag v1: View Details'), /no such tag/);
  await choose(failed, 'Tag v1: Create Archive');
  assert.match(await keys(failed, 'return'), /Downloads folder/);
  await failed.destroy();
});

test('copies a hash, ticks, and compares with the ticked commit', async () => {
  const opened = await view();
  await to(opened, MERGE);
  await choose(opened, 'Copy Commit Hash');
  await choose(opened, 'Select for Compare');
  await keys(opened, 'down');
  await choose(opened, 'Compare with');
  assert.equal(opened.link.callsOf('get-git-graph-compare-detail').length, 1);
  await opened.destroy();
});

test('pulls, pushes after the Push Branch dialog, fetches and opens the settings', async () => {
  const opened = await view();
  await keys(opened, 'p');
  assert.equal(opened.link.callsOf('pull-project-git-branch').length, 1);
  assert.match(await keys(opened, 'shift+p'), /Push Branch main/);
  assert.equal(ran(opened).length, 0);
  await keys(opened, 'ctrl+s', 'f', 'x');
  assert.deepEqual(ran(opened), [
    ['pushBranch', { remotes: ['origin'], branch: 'main', setUpstream: true, force: 'none' }],
    ['fetchAllRemotes', { prune: false, pruneTags: false }],
  ]);
  await keys(opened, 's');
  assert.equal(opened.place().viewId, 'git.settings');
  await opened.destroy();
});

test('with several repositories, p and shift+p ask which one', async () => {
  const loose = repository({ path: '/work/two', detached: true });
  delete loose.branch;
  const repos = [repository({ path: '/work/one' }), loose];
  const opened = await view({ 'get-project-git-info': { repositories: repos } });
  await keys(opened, 'o', 'down', 'return');
  assert.match(await keys(opened, 'p'), /Pull which repository\?[\s\S]*detached HEAD/);
  await keys(opened, 'escape');
  assert.equal(opened.link.callsOf('pull-project-git-branch').length, 0);
  await keys(opened, 'shift+p', 'up', 'return');
  assert.match(await opened.see(), /Push Branch main \(one\)|No branch is checked out/);
  await opened.destroy();
});

test('with several repositories and no row under the cursor, p still asks which one', async () => {
  const repos = [repository({ path: '/work/one' }), repository({ path: '/work/two' })];
  const opened = await view({ 'get-project-git-info': { repositories: repos }, 'get-project-git-graph': graphData({ commits: [], stashes: [], uncommitted: null }) });
  await keys(opened, 'o', 'down', 'return');
  assert.match(await keys(opened, 'p'), /Pull which repository\?/);
  await opened.destroy();
});

test('a no to the question runs nothing, and nor does a yes after another branch was checked out', async () => {
  const opened = await view();
  await to(opened, ROOT);
  await choose(opened, 'Revert');
  await keys(opened, 'escape');
  await choose(opened, 'Revert');
  opened.link.answer('get-project-git-info', { repositories: [repository({ branch: 'other' })] });
  assert.match(await keys(opened, 'return'), /checked-out branch is now 'other'/);
  assert.equal(ran(opened).length, 0);
  await opened.destroy();
});

test('the menu opens the impact since a commit, the Changes and a terminal of the repository', async () => {
  const since = await view();
  await to(since, MERGE);
  await choose(since, 'Impact of the changes since this Commit');
  assert.deepEqual(since.place().target.focusOn, { tab: 'impact', against: 'since', ref: hashOf('merge') });
  await since.destroy();
  const changes = await view();
  await choose(changes, 'Open in Changes');
  assert.equal(changes.place().viewId, 'git.changes');
  await changes.destroy();
  const terminal = await view();
  await choose(terminal, 'Open a Terminal for this Repository');
  assert.equal(terminal.place().viewId, 'terminal.live');
  await terminal.destroy();
});

test('a tag with little told of it still shows its commit', async () => {
  for (const tagger of ['Bo', '']) {
    const opened = await view({ 'get-git-graph-tag-details': { ok: true, tag: { tagger, email: null, date: null, message: ' ', commitHash: 'f'.repeat(40) } } });
    await to(opened, MERGE);
    assert.match(await choose(opened, 'Tag v1: View Details'), /Commit: ffffffffff/);
    await opened.destroy();
  }
});

test('with no commit and no repository there is no terminal to open', async () => {
  const opened = await view({ 'get-project-git-info': { repositories: [] } });
  await keys(opened, 'shift+o');
  assert.equal(opened.link.callsOf('launch-session').length, 0);
  await opened.destroy();
  const empty = await view({ 'get-project-git-graph': graphData({ commits: [], stashes: [], uncommitted: null }) });
  await keys(empty, 'shift+o', '.');
  assert.match(JSON.stringify(empty.link.callsOf('launch-session')[0]), /"projectPath":"\/work\/app"/);
  await empty.destroy();
});

test('shift+o opens a terminal in the repository', async () => {
  const opened = await view();
  await keys(opened, 'shift+o');
  assert.match(JSON.stringify(opened.link.callsOf('launch-session')[0]), /"projectPath":"\/work\/app"/);
  assert.equal(opened.place().viewId, 'terminal.live');
  await opened.destroy();
});

test('a menu with no remotes and no archive, on Mercurial, in its words', async () => {
  const opened = await view({ 'get-project-vcs': { ok: true, git: true, hg: true }, 'get-git-graph-remotes': () => Promise.reject(new Error('none')) }, { missing: ['create-git-graph-archive', 'get-git-graph-tag-details'] });
  await keys(opened, 'm');
  await to(opened, MERGE);
  await keys(opened, '.');
  await opened.type('Graft');
  assert.match(await opened.see(), /Graft…/);
  await keys(opened, 'escape', 's', 'm');
  assert.equal(opened.place().viewId, 'git.graph');
  await opened.destroy();
});
