// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The less travelled answers of the Changes view and of its files: nothing listed, fields left out, a second press.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { branchText, changeRows, listRowOf } from '../../src/views/git/changes-rows';
import type { Answers } from '../support/fake-link';
import { change, commit, graphData, keys, open, repository, type Opened, DIFF_ID, VERSION } from './git-fixtures';

const answers = (extra: Answers = {}, repo = repository()): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repo] },
  'get-project-git-diff': { ok: true, diffId: DIFF_ID },
  'ignore-project-git-paths': { ok: false, error: 'read only' },
  'commit-project-git-staged': { ok: true },
  'read-project-git-edit-file': { ok: true, content: 'old', base: 'old', version: VERSION },
  ...extra,
});

const view = (extra: Answers = {}, repo = repository()): Promise<Opened> => open('git.changes', answers(extra, repo));

/** The cursor on the unstaged src/b.ts. */
const toFile = (opened: Opened): Promise<string> => keys(opened, 'down', 'down', 'down', 'down');

const flat = { tree: false, collapsed: new Set<string>(), vcs: 'git' as const };

test('keys with nothing listed do nothing, and a target with no project is read as none', async () => {
  const opened = await open('git.changes', answers({ 'get-project-git-info': { repositories: [] } }), { target: {} });
  await keys(opened, '.', 's', 'a', 'd', 'c', 'h');
  assert.match(await opened.see(), /No folder of this project is attached yet/);
  assert.equal(opened.link.callsOf('stage-project-git-files').length, 0);
});

test('a repository that names no changes has no section, and a letter nobody knows is drawn muted', () => {
  const bare = repository();
  delete bare.changes;
  assert.deepEqual(
    changeRows([bare], flat).map((row) => row.kind),
    ['repo', 'note'],
  );
  const odd = changeRows([repository({ changes: [change('a.ts', 'X ')] })], flat).filter((row) => row.kind === 'file');
  assert.deepEqual(
    odd.map((row) => listRowOf(row).tone),
    ['muted'],
  );
});

test('the branch line of a new repository, and of one in the middle of a merge', () => {
  const unborn = repository({ branch: '', commits: [], ahead: null, behind: null });
  assert.equal(branchText(unborn), 'no commits');
  assert.equal(branchText(repository({ operation: 'merge' })), 'main ↑1 ↓2 · merge in progress');
});

test('the row of a repository keeps its counts apart from the branch, which gives way to them', () => {
  const [row] = changeRows([repository()], flat);
  const drawn = row && listRowOf(row);
  assert.deepEqual([drawn?.detail, drawn?.state], ['main ↑1 ↓2', '+3 −1']);
  const [unread] = changeRows([repository({ error: 'broken' })], flat);
  assert.equal(unread && listRowOf(unread).detail, undefined);
});

test('a rebase under way says where it ends, and its row only what it is', async () => {
  const rebasing = repository({ detached: true, head: '1234567890', operation: 'rebase', changes: [] });
  const row = changeRows([rebasing], flat)[0];
  assert.deepEqual(row && listRowOf(row).detail, 'rebase in progress');
  const opened = await view({}, rebasing);
  assert.match(await opened.see(), /continue or abort it in a terminal/);
});

test('the commit panel names its repository among several', async () => {
  const opened = await view({}, repository({ path: '/work/named', label: 'project' }));
  assert.match(await keys(opened, 'c'), /1 staged file on main of project/);
});

test('a tracked file leaves Mercurial only after a yes', async () => {
  const opened = await view({ 'get-project-vcs': { ok: true, git: false, hg: true } });
  await toFile(opened);
  await keys(opened, '.');
  await opened.type('Remove from Mercurial');
  assert.match(await keys(opened, 'return'), /remove it from Mercurial\?/);
  await keys(opened, 'n');
  assert.equal(opened.link.callsOf('ignore-project-git-paths').length, 0);
  await keys(opened, '.');
  await opened.type('Remove from Mercurial');
  assert.match(await keys(opened, 'return', 'y'), /Could not add to \.hgignore/);
});

test('a second ctrl+s while committing or saving does nothing', async () => {
  const never = (): Promise<never> => new Promise(() => {});
  const committing = await view({ 'commit-project-git-staged': never });
  await keys(committing, 'c');
  await committing.type('m');
  await keys(committing, 'ctrl+s', 'ctrl+s');
  assert.equal(committing.link.callsOf('commit-project-git-staged').length, 1);
  await committing.destroy();
  const saving = await view({ 'save-project-git-edit-file': never });
  await toFile(saving);
  await keys(saving, 'e');
  await saving.type('x');
  await keys(saving, 'ctrl+s', 'ctrl+s');
  assert.equal(saving.link.callsOf('save-project-git-edit-file').length, 1);
});

test('the commit panel counts what is staged and names where it goes', async () => {
  const two = await view({}, repository({ path: '/work/two', detached: true, changes: [change('a.ts', 'M '), change('b.ts', 'M ')] }));
  assert.match(await keys(two, 'c'), /2 staged files on a detached HEAD/);
  await two.type('m');
  assert.match(await keys(two, 'ctrl+s'), /Committed/);
  await two.destroy();
  const bare = repository({ path: '/work/unborn' });
  delete bare.branch;
  const unborn = await view({}, bare);
  assert.match(await keys(unborn, 'c'), /1 staged file on HEAD/);
});

test('a diff that comes with no text shows no lines', async () => {
  const opened = await view();
  await toFile(opened);
  assert.match(await keys(opened, 'l'), /No changes/);
});

test('the files of a commit go back from the diff to the list, by key or by click', async () => {
  const detail = { ok: true, commit: { ...commit('head', ['base']), committerName: 'Bo', committerEmail: 'bo@example.com', body: '' }, files: [{ path: 'src/a.ts', oldPath: null, status: 'modified', insertions: 1, deletions: 1 }] };
  const opened = await open(
    'git.graph',
    answers({
      'get-project-git-graph': graphData({ uncommitted: null, stashes: [], commits: [commit('head', ['base'], { isHead: true }), commit('base', [])] }),
      'get-git-graph-repo-config': { config: {} },
      'get-git-graph-commit-detail': detail,
      'get-git-graph-file-diff-between': { oldContent: 'old line\n', newContent: 'new line\n' },
    }),
  );
  assert.match(await keys(opened, 'return'), /a\.ts/);
  await keys(opened, 'right', 'escape');
  assert.match(await opened.see(), /a\.ts/);
  await opened.click('new line');
  await keys(opened, 'escape', 'escape');
  assert.doesNotMatch(await opened.see(), /a\.ts/);
});
