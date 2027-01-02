// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Uncommitted | Branch" in the Changes: all that the branch has more than its main branch, to read and to comment, with
// nothing to stage, discard or edit. And how the History gets there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ComputerMethod } from '../../src/link/computer-methods';
import { askComment, showBranch } from '../../src/views/git/scope';
import type { Answers } from '../support/fake-link';
import { graphData, keys, open, repository, type Opened } from './git-fixtures';
import { answers, keep, kept, keptIn, REPO, TWO_HUNKS } from './git-comments-fixtures';
import { titleOfDialog } from './screen';

const LISTING = {
  base: { ref: 'origin/main', commit: 'a'.repeat(40) },
  changes: [
    { path: 'src/b.ts', status: 'modified', worktreeStatus: 'M', indexStatus: ' ' },
    { path: 'lib/new.ts', status: 'untracked', worktreeStatus: '?', indexStatus: '?' },
    { path: 'moved.ts', oldPath: 'old.ts', status: 'renamed', worktreeStatus: 'R', indexStatus: ' ' },
  ],
  left: 3,
};

const COMPUTER = { 'get-branch-changes': LISTING, 'get-branch-diff': { ok: true, diff: TWO_HUNKS, truncated: false } };

interface Asked {
  readonly engine?: Answers;
  readonly computer?: Partial<Record<ComputerMethod, unknown>>;
  readonly projectId?: string;
}

let projects = 0;

const project = (): string => `branch${++projects}`;

const view = (id: string, { engine = {}, computer = {} }: Asked = {}): Promise<Opened> => open('git.changes', answers(engine), { target: { projectId: id }, computer: { ...COMPUTER, ...computer }, width: 140 });

/** The view with its Branch side on. */
async function branch(id: string, asked: Asked = {}): Promise<Opened> {
  showBranch(id, REPO);
  const opened = await view(id, asked);
  await opened.see();
  return opened;
}

test('u shows all that the branch has more than its main branch, and u comes back', async () => {
  const opened = await view(project());
  assert.match(await opened.see(), /\[Uncommitted\] +Branch/);
  const shown = await keys(opened, 'u');
  assert.match(shown, /Uncommitted +\[Branch\]/);
  assert.match(shown, /Compared with origin\/main \(aaaaaaaa\), uncommitted changes too\. 3 more files are not listed\./);
  assert.match(shown, /src\/b\.ts · Branch/);
  assert.match(await keys(opened, 'down'), /lib\/new\.ts · Untracked/);
  assert.match(await keys(opened, 'down'), /old\.ts → moved\.ts · Branch/);
  assert.deepEqual(opened.link.callsOf('get-branch-diff').at(-1)?.[2], { base: 'a'.repeat(40), path: 'moved.ts', from: 'old.ts' });
  assert.match(await keys(opened, 'u'), /\[Uncommitted\] +Branch/);
  await opened.destroy();
});

test('nothing of it is staged, discarded or edited', async () => {
  const opened = await branch(project());
  await keys(opened, 's', 'd', 'e', 'a', 'i', 'right', 's', 'd', 'e');
  assert.equal(opened.link.callsOf('stage-project-git-files').length, 0);
  assert.equal(opened.link.callsOf('discard-project-git-files').length, 0);
  assert.equal(titleOfDialog(opened), undefined);
  assert.equal(opened.place().viewId, 'git.changes');
  await opened.destroy();
});

test('the list is a tree too, whose folders fold, and the keys of the diff and the list go between them', async () => {
  const opened = await branch(project());
  assert.match(await keys(opened, 't'), /▾ lib\//);
  assert.match(await keys(opened, 'home', 'return'), /▸ lib\//);
  assert.match(await keys(opened, 'return'), /▾ lib\//);
  const reads = opened.link.callsOf('get-branch-changes').length;
  await keys(opened, 'r', 'v', 'v', 'down', 'right', 'f', 'shift+f', 'left', 'right', 'escape');
  assert.ok(opened.link.callsOf('get-branch-changes').length > reads);
  // Escape from the list leaves the branch.
  assert.match(await keys(opened, 'escape'), /\[Uncommitted\] +Branch/);
  await opened.destroy();
});

test('b asks who changed the file, where the computer can tell', async () => {
  const opened = await branch(project());
  await keys(opened, 'b');
  assert.deepEqual(opened.place(), { viewId: 'agents.who', target: { focusOn: { filePath: '/work/app/src/b.ts' } } });
  await opened.destroy();
  const cannot = await open('git.changes', answers(), { target: { projectId: project() }, computer: COMPUTER, missing: ['get-file-sessions'] });
  await keys(cannot, 'u');
  assert.ok(!cannot.hints().some((hint) => hint.label === 'who changed it'));
  await cannot.destroy();
});

test('c comments the lines of a file of the branch, and the diff shows the comment', async () => {
  const id = project();
  const opened = await branch(id);
  assert.match(await keys(opened, 'c'), /src\/b\.ts · Branch · comments on lines/);
  await keys(opened, 'down', 'return');
  await opened.type('on the branch');
  await keys(opened, 'ctrl+s');
  assert.equal(keptIn(id)[0]?.where, 'branch');
  const diff = await keys(opened, 'escape');
  assert.match(diff, /▎ Line 1: on the branch/);
  assert.match(diff, /Comments \(1\)/);
  await keys(opened, 'c', 'left');
  await keys(opened, 'right', 'c', 'n');
  assert.deepEqual(opened.place(), { viewId: 'git.comments', target: { projectId: id, folder: REPO, focusOn: { from: '' } } });
  await opened.destroy();
});

test('n and a click go to the comments, the two names of the heading switch', async () => {
  const id = project();
  keep(id, kept('a', { where: 'branch' }));
  const opened = await branch(id);
  await keys(opened, 'n');
  assert.equal(opened.place().viewId, 'git.comments');
  await opened.click('Comments (1)');
  await opened.click('[Branch]');
  assert.match(await opened.see(), /\[Branch\]/);
  await opened.click('src/b.ts · Branch');
  await opened.click('lib/new.ts');
  await opened.click('Uncommitted');
  assert.match(await opened.see(), /\[Uncommitted\]/);
  await opened.click('Comments (1)');
  assert.equal(opened.place().viewId, 'git.comments');
  await opened.click('[Uncommitted]');
  await opened.click(' Branch');
  assert.match(await opened.see(), /\[Branch\]/);
  await opened.destroy();
});

test('a comment asked to be shown opens its file of the branch on it', async () => {
  const id = project();
  keep(id, kept('a', { where: 'branch', path: 'moved.ts', from: 'old.ts' }));
  askComment(id, { repo: REPO, path: 'moved.ts', where: 'branch', id: 'a' });
  const opened = await view(id);
  await opened.see();
  assert.match(await opened.see(), /moved\.ts · Branch · comments on lines/);
  await keys(opened, 'e');
  assert.match(await opened.see(), /Save Comment/);
  await opened.destroy();
});

test('one of a file that is not listed any more leaves the list', async () => {
  const id = project();
  askComment(id, { repo: REPO, path: 'gone.ts', where: 'branch', id: 'a' });
  const opened = await view(id);
  assert.match(await opened.see(), /src\/b\.ts · Branch/);
  assert.doesNotMatch(await opened.see(), /comments on lines/);
  await opened.destroy();
});

test('a branch with nothing more, one that cannot be told and a diff that is cut or fails say so', async () => {
  const empty = await branch(project(), { computer: { 'get-branch-changes': { ...LISTING, changes: [], left: 0 } } });
  assert.match(await empty.see(), /This branch has nothing more than origin\/main \(aaaaaaaa\)\./);
  await keys(empty, 'c', 'right', 'f');
  assert.equal(empty.link.callsOf('get-branch-diff').length, 0);
  await empty.destroy();
  const refused = await branch(project(), { computer: { 'get-branch-changes': { error: 'There is no main branch to compare with.' } } });
  assert.match(await refused.see(), /There is no main branch to compare with\./);
  await refused.destroy();
  const thrown = await branch(project(), {
    computer: {
      'get-branch-changes': () => {
        throw new Error('no git here');
      },
    },
  });
  assert.match(await thrown.see(), /no git here/);
  await thrown.destroy();
  const cut = await branch(project(), { computer: { 'get-branch-diff': { ok: true, truncated: true } } });
  assert.match(await cut.see(), /Too long to show in full/);
  await cut.destroy();
  const failed = await branch(project(), { computer: { 'get-branch-diff': { error: 'no such file' } } });
  assert.match(await failed.see(), /no such file/);
  await failed.destroy();
});

test('the branch is read again when the repository changes', async () => {
  const opened = await branch(project());
  const reads = opened.link.callsOf('get-branch-changes').length;
  await opened.run(() => {
    opened.link.emit('git-graph-repo-changed', REPO);
    return sleep(220);
  });
  assert.ok(opened.link.callsOf('get-branch-changes').length > reads);
  await opened.destroy();
});

test('Mercurial has comments but no branch, and a repository that is gone shows what is not committed', async () => {
  const id = project();
  keep(id, kept('a'));
  const hg = await view(id, { engine: { 'get-project-vcs': { ok: true, git: false, hg: true } } });
  const screen = await hg.see();
  assert.match(screen, /Comments \(1\)/);
  assert.doesNotMatch(screen, /\[Uncommitted\]/);
  assert.ok(!hg.hints().some((hint) => hint.label === 'branch'));
  await hg.destroy();
  const gone = project();
  showBranch(gone, '/work/gone');
  const opened = await view(gone);
  assert.match(await opened.see(), /Staged Changes/);
  await opened.destroy();
});

test('with several repositories the heading names the one it is about', async () => {
  const two = { 'get-project-git-info': { repositories: [repository({ label: 'shop' }), repository({ path: '/work/other', label: 'other', changes: [] })] } };
  const opened = await view(project(), { engine: two });
  assert.match(await opened.see(), /\[Uncommitted\] +Branch +shop/);
  assert.match(await keys(opened, 'u'), /\[Branch\] +shop/);
  await opened.destroy();
});

test('See Branch Changes, in the menu of the checked-out branch in the History, opens them', async () => {
  const id = project();
  const opened = await open('git.graph', answers({ 'get-project-git-graph': graphData(), 'get-git-graph-repo-config': { config: {} }, 'get-git-graph-global-preferences': {}, 'get-git-graph-remotes': { remotes: [] }, 'get-knowledge-status': { ok: true } }), { target: { projectId: id }, width: 140 });
  await keys(opened, 'down', 'down', '.');
  await opened.type('See Branch Changes');
  await keys(opened, 'return');
  assert.deepEqual(opened.place(), { viewId: 'git.changes', target: { projectId: id, folder: REPO } });
  await opened.destroy();
});

test('enter on a file gives its diff the keyboard', async () => {
  const opened = await branch(project());
  await keys(opened, 'return');
  const labels = opened.hints().map((hint) => hint.label);
  assert.ok(labels.includes('list'));
  assert.ok(!labels.includes('uncommitted'));
  await opened.destroy();
});

test('what asks the Changes for a file leaves the branch, once', async () => {
  const id = project();
  showBranch(id, REPO);
  const opened = await open('git.changes', answers(), { target: { projectId: id, focusOn: { file: 'src/b.ts' } }, computer: COMPUTER, width: 140 });
  await opened.see();
  assert.match(await opened.see(), /\[Uncommitted\] +Branch/);
  assert.match(await keys(opened, 'u'), /\[Branch\]/);
  await opened.destroy();
});
