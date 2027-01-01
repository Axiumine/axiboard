// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes view: the list, staging, discarding, ignoring and the diffs beside it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Answers } from '../support/fake-link';
import { change, DIFF, keys, open, repository, type Opened, DIFF_ID } from './git-fixtures';

const answers = (extra: Answers = {}, repo = repository()): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repo] },
  'get-project-git-diff': { ok: true, diff: DIFF, diffId: DIFF_ID },
  'stage-project-git-files': { ok: true },
  'discard-project-git-files': { ok: true },
  'ignore-project-git-paths': { ok: true },
  ...extra,
});

const view = (extra: Answers = {}, repo = repository(), options = {}): Promise<Opened> => open('git.changes', answers(extra, repo), options);

/** The parameters after the project and the folder of the last call of a method. */
const sent = (opened: Opened, method: Parameters<Opened['link']['callsOf']>[0]): unknown[] => [...(opened.link.callsOf(method).at(-1) ?? [])].slice(2);

test('lists the changes of each repository and shows the diff of the file under the cursor', async () => {
  const opened = await view();
  const first = await opened.see();
  assert.match(first, /Staged Changes \(1\)/);
  assert.match(first, /Changes \(2\)/);
  assert.match(first, /main ↑1 ↓2 · \+3 −1/);
  assert.match(first, /first commit/);
  const file = await keys(opened, 'down', 'down', 'down', 'down');
  assert.match(file, /TWO/);
  assert.deepEqual(sent(opened, 'get-project-git-diff'), ['src/b.ts', 'unstaged']);
  await opened.destroy();
});

test('says what there is when a repository cannot be listed', async () => {
  const repos = [repository({ path: '/work/broken', error: 'cannot read' }), repository({ path: '/work/plain', git: false }), repository({ path: '/work/clean', changes: [], commits: [], detached: true, head: '1234567890', operation: 'merge' })];
  const opened = await open('git.changes', { ...answers(), 'get-project-git-info': { repositories: repos } });
  const screen = await opened.see();
  assert.match(screen, /cannot read/);
  assert.match(screen, /Not a git repository/);
  assert.match(screen, /No changes/);
  const summary = await keys(opened, 'end');
  assert.match(summary, /detached at 1234567/);
  assert.match(summary, /A merge is in progress/);
  await opened.destroy();
});

test('says so when no folder is attached, and when the computer refuses', async () => {
  const none = await open('git.changes', { ...answers(), 'get-project-git-info': { repositories: [] } });
  assert.match(await none.see(), /No folder of this project is attached yet/);
  await none.destroy();
  const refused = await open('git.changes', { ...answers(), 'get-project-git-info': { error: 'no such project' } });
  assert.match(await refused.see(), /no such project/);
  await refused.destroy();
});

test('stages a file, unstages a staged one, and every change of a section or a repository', async () => {
  const opened = await view();
  await keys(opened, 'down', 'down', 's');
  assert.deepEqual(sent(opened, 'stage-project-git-files'), [['src/a.ts'], false]);
  await keys(opened, 'down', 'down', 's');
  assert.deepEqual(sent(opened, 'stage-project-git-files'), [['src/b.ts'], true]);
  await keys(opened, 'up', 'a');
  assert.deepEqual(sent(opened, 'stage-project-git-files'), [null, true]);
  await keys(opened, 'home', 'a');
  assert.deepEqual(sent(opened, 'stage-project-git-files'), [null, true]);
  const calls = opened.link.callsOf('stage-project-git-files').length;
  await keys(opened, 's');
  assert.equal(opened.link.callsOf('stage-project-git-files').length, calls);
  await opened.destroy();
});

test('a tree folds its folders and stages what a folder holds', async () => {
  const repo = repository({ changes: [change('lib/x.ts', ' M'), change('lib/y.ts', ' M')] });
  const opened = await view({}, repo);
  assert.match(await keys(opened, 't'), /▾ lib\//);
  await keys(opened, 'down', 'down', 's');
  assert.deepEqual(sent(opened, 'stage-project-git-files'), [['lib/x.ts', 'lib/y.ts'], true]);
  assert.match(await keys(opened, 'return'), /▸ lib\//);
  assert.match(await keys(opened, 'return'), /▾ lib\//);
  await opened.destroy();
});

test('a refusal of staging is said', async () => {
  const opened = await view({ 'stage-project-git-files': { ok: false, error: 'locked index' } });
  assert.match(await keys(opened, 'down', 'down', 's'), /locked index/);
  await opened.destroy();
});

test('discarding asks first, and says what could not be moved to the Trash', async () => {
  const repo = repository({ changes: [change('a.txt', ' M'), change('big/', '??'), change('b.txt', '??')], untrackedFolded: true });
  const opened = await view({ 'discard-project-git-files': { ok: true, failed: [{ path: 'b.txt', error: 'busy' }] } }, repo);
  assert.match(await keys(opened, 'down', 'down', 'down', 'd'), /Discard the changes|Move/);
  await keys(opened, 'n');
  assert.equal(opened.link.callsOf('discard-project-git-files').length, 0);
  const screen = await keys(opened, 'home', 'd', 'y');
  assert.match(screen, /busy/);
  assert.equal(opened.link.callsOf('discard-project-git-files').length, 1);
  await opened.destroy();
});

test('a refusal of a discard is said, and nothing to discard asks nothing', async () => {
  const opened = await view({ 'discard-project-git-files': { error: 'index is locked' } });
  assert.match(await keys(opened, 'home', 'd', 'y'), /index is locked/);
  await keys(opened, 'down', 'down', 'd');
  assert.equal(opened.link.callsOf('discard-project-git-files').length, 1);
  await opened.destroy();
});

test('an untracked file goes into .gitignore, after asking about a whole folder', async () => {
  let asked = 0;
  const opened = await view({ 'ignore-project-git-paths': () => (++asked === 1 ? { code: 'FOLDER', folders: [{ path: 'logs/', files: 2 }] } : { ok: true }) }, repository({ changes: [change('logs/', '??')] }));
  assert.match(await keys(opened, 'down', 'down', 'i'), /Ignore/);
  await keys(opened, 'y');
  assert.deepEqual(sent(opened, 'ignore-project-git-paths'), [['logs/'], false, ['logs/']]);
  await opened.destroy();
});

test('a tracked file can be ignored and taken out of Git, from the menu', async () => {
  const opened = await view({ 'ignore-project-git-paths': { ok: false, error: 'read only' } });
  await keys(opened, 'down', 'down', 'down', 'down', '.');
  const asked = await keys(opened, 'down', 'down', 'return');
  assert.match(asked, /remove it from Git/);
  assert.match(await keys(opened, 'y'), /read only/);
  assert.deepEqual(sent(opened, 'ignore-project-git-paths'), [['src/b.ts'], true]);
  await opened.destroy();
});

test('reads again when the repository changes, and keeps the list while it does', async () => {
  const opened = await view();
  const before = opened.link.callsOf('get-project-git-info').length;
  await opened.run(() => {
    opened.link.emit('git-graph-repo-changed', '/work/app');
    opened.link.emit('git-graph-repo-changed', '/work/app');
    opened.link.emit('git-graph-repo-changed', '/elsewhere');
    return sleep(200);
  });
  await opened.see();
  assert.equal(opened.link.callsOf('get-project-git-info').length, before + 1);
  await keys(opened, 'r');
  assert.equal(opened.link.callsOf('get-project-git-info').length, before + 2);
  await opened.destroy();
});

test('turns the diff side by side, goes to it and back', async () => {
  const opened = await view();
  await keys(opened, 'down', 'down', 'v');
  assert.match(await keys(opened, 'return'), /src\/b\.ts/);
  await keys(opened, 'v', 'v', 'escape', 'right', 'left', 'v');
  assert.match(await opened.see(), /TWO/);
  await opened.destroy();
});

test('f and shift+f in the diff go to the next and previous file of the list, around it', async () => {
  const opened = await view();
  await keys(opened, 'down', 'down', 'down', 'down', 'return');
  assert.ok(opened.hints().some((hint) => hint.label === 'next file' && hint.keys === 'f'));
  await keys(opened, 'f');
  assert.deepEqual(sent(opened, 'get-project-git-diff'), ['new.txt', 'unstaged']);
  await keys(opened, 'f');
  assert.deepEqual(sent(opened, 'get-project-git-diff'), ['src/a.ts', 'staged']);
  await keys(opened, 'shift+f');
  assert.deepEqual(sent(opened, 'get-project-git-diff'), ['new.txt', 'unstaged']);
  await opened.destroy();
});

test('a diff that is cut short says so, and one that fails too', async () => {
  const cut = await view({ 'get-project-git-diff': { ok: true, diff: DIFF, truncated: true } });
  assert.match(await keys(cut, 'down', 'down'), /cut short/);
  await cut.destroy();
  const failed = await view({ 'get-project-git-diff': { error: 'no such file' } });
  assert.match(await keys(failed, 'down', 'down'), /no such file/);
  await failed.destroy();
});

test('a folder given to the view shows that repository alone', async () => {
  const repos = [repository(), repository({ path: '/work/lib', branch: 'dev' })];
  const opened = await open('git.changes', { ...answers(), 'get-project-git-info': { repositories: repos } }, { target: { projectId: 'one', folder: '/work/lib' } });
  const screen = await opened.see();
  assert.match(screen, /dev/);
  assert.doesNotMatch(screen, /work\/app/);
  await opened.destroy();
});

test('an engine without the version control of a project has Git', async () => {
  const opened = await view({}, repository(), { missing: ['get-project-vcs'] });
  assert.match(await opened.see(), /Staged Changes/);
  assert.equal(opened.link.callsOf('get-project-vcs').length, 0);
  await opened.destroy();
});

test('a project with both Git and Mercurial goes from one to the other', async () => {
  const opened = await view({ 'get-project-vcs': { ok: true, git: true, hg: true } });
  await keys(opened, 'm');
  assert.match(String(opened.link.callsOf('get-project-git-info').at(-1)?.[0]), /^hg:/);
  await keys(opened, 'm');
  assert.doesNotMatch(String(opened.link.callsOf('get-project-git-info').at(-1)?.[0]), /^hg:/);
  await opened.destroy();
});

test('a project of Mercurial alone is read as Mercurial', async () => {
  const opened = await view({ 'get-project-vcs': { ok: true, git: false, hg: true } }, repository({ git: false }));
  assert.match(await opened.see(), /Not a Mercurial repository/);
  await opened.destroy();
});

test('another view asks for a file, or for the commit of what is staged', async () => {
  const file = await open('git.changes', answers(), { target: { projectId: 'asked-file', focusOn: { file: 'new.txt' } } });
  assert.deepEqual(sent(file, 'get-project-git-diff'), ['new.txt', 'unstaged']);
  await file.destroy();
  const form = await open('git.changes', answers(), { target: { projectId: 'asked-form', focusOn: { commit: '1' } } });
  assert.match(await form.see(), /1 staged file on main/);
  await form.destroy();
  const none = await open('git.changes', answers({}, repository({ changes: [] })), { target: { projectId: 'asked-none', focusOn: { commit: '1', file: 'x' } } });
  assert.doesNotMatch(await none.see(), /staged file on/);
  await none.destroy();
});

test('offers git init while the project folder is no repository of its own', async () => {
  let asked = 0;
  const info = { repositories: [repository()], projectFolder: { path: '/work/project', git: false } };
  const opened = await view({ 'get-project-git-info': info, 'init-project-folder-git': () => (++asked === 1 ? { ok: true } : { error: 'no git here' }) });
  assert.match(await opened.see(), /not a Git repository: shift\+i/);
  await keys(opened, 'shift+i');
  assert.equal(opened.link.callsOf('init-project-folder-git').length, 1);
  assert.match(await keys(opened, 'shift+i'), /no git here/);
  await opened.destroy();
  const cannot = await view({ 'get-project-git-info': info }, repository(), { missing: ['init-project-folder-git'] });
  assert.doesNotMatch(await cannot.see(), /shift\+i/);
  await cannot.destroy();
});
