// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/git-change-actions.ts, loaded from its source: what the Changes
// list may do to a file or a folder besides staging it.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../shared/src/git-change-actions.ts');

const change = (path, code, extra) => {
  const statuses = { '??': 'untracked', UU: 'conflicted', DD: 'conflicted' };
  const status = statuses[code] ?? 'modified';
  return { path, code, indexStatus: code[0], worktreeStatus: code[1], status, ...extra };
};
const mod = change('src/a.ts', ' M');
const staged = change('src/b.ts', 'M ');
const fresh = change('src/new.ts', '??');
const clash = change('src/c.ts', 'UU');

test('a path is in a target when it is the target, or inside it for a folder', () => {
  assert.equal(A.inTarget('a/b', null), true);
  assert.equal(A.inTarget('a/b', { path: 'a/b', dir: false }), true);
  assert.equal(A.inTarget('a/b/c', { path: 'a/b', dir: false }), false);
  assert.equal(A.inTarget('a/b/c', { path: 'a/b/', dir: true }), true);
  assert.equal(A.inTarget('a/bc', { path: 'a/b', dir: true }), false);
  assert.equal(A.inTarget('\\a\\b', { path: '/a/b', dir: false }), true);
  assert.equal(A.inTarget(undefined, { path: '', dir: false }), true);
});

test('a discard reaches the working tree side only: not staged-only, not conflicts', () => {
  const all = [mod, staged, fresh, clash];
  assert.deepEqual(A.discardTargets(all, null), [mod, fresh]);
  assert.deepEqual(A.discardTargets(all, { path: 'src/new.ts', dir: false }), [fresh]);
  assert.deepEqual(A.discardTargets(all, { path: 'other', dir: true }), []);
  assert.deepEqual(A.discardTargets(null, null), []);
  assert.deepEqual(A.discardTargets([{ path: 'x', status: 'modified' }], null), []);
});

test('ignore options: a new file is ignored, a tracked one is also untracked, a folder either', () => {
  const changes = [mod, fresh, clash];
  assert.deepEqual(A.ignoreOptions(changes, null), { ignore: false, untrack: false });
  assert.deepEqual(A.ignoreOptions(changes, { path: '.gitignore', dir: false }), { ignore: false, untrack: false });
  assert.deepEqual(A.ignoreOptions(changes, { path: 'src/c.ts', dir: false }), { ignore: false, untrack: false });
  assert.deepEqual(A.ignoreOptions(null, { path: 'src/c.ts', dir: false }), { ignore: false, untrack: false });
  assert.deepEqual(A.ignoreOptions(changes, { path: 'src/new.ts', dir: false }), { ignore: true, untrack: false });
  assert.deepEqual(A.ignoreOptions(changes, { path: 'src/a.ts', dir: false }), { ignore: false, untrack: true });
  assert.deepEqual(A.ignoreOptions([fresh], { path: 'src', dir: true }), { ignore: true, untrack: false });
  assert.deepEqual(A.ignoreOptions(changes, { path: 'src', dir: true }), { ignore: true, untrack: true });
});

test("the ignore line is anchored, escapes gitignore's characters and ends in a slash for a folder", () => {
  assert.equal(A.ignorePattern('src/a.ts', false), '/src/a.ts');
  assert.equal(A.ignorePattern('build/', true), '/build/');
  assert.equal(A.ignorePattern('a*b/c?d[1] ', false), '/a\\*b/c\\?d\\[1]\\ ');
  assert.equal(A.ignorePattern('#top', false), '/#top');
  assert.equal(A.ignorePattern('dir\\file', false), '/dir/file');
});

test('the discard question says what is lost, for one file, a folder or all', () => {
  assert.deepEqual(A.discardQuestion([fresh]), {
    title: 'Move “new.ts” to the Trash?',
    detail: 'It is not tracked by Git, so discarding it moves it to the Trash.',
    confirm: 'Move to Trash',
  });
  assert.equal(A.discardQuestion([fresh], null, { trash: 'Recycle Bin' }).confirm, 'Move to Recycle Bin');
  assert.deepEqual(A.discardQuestion([mod]), {
    title: 'Discard the changes in “a.ts”?',
    detail: 'It goes back to its last staged or committed version. This cannot be undone.',
    confirm: 'Discard Changes',
  });
  const both = A.discardQuestion([mod, fresh], 'src');
  assert.equal(both.title, 'Discard the changes in 2 files in “src”?');
  assert.equal(both.detail, '1 file goes back to the last staged or committed version; this cannot be undone. 1 untracked file goes to the Trash.');
  assert.equal(both.confirm, 'Discard 2 Files');
  const many = A.discardQuestion([mod, change('b', ' M'), fresh, change('n2', '??')]);
  assert.equal(many.detail, '2 files go back to the last staged or committed version; this cannot be undone. 2 untracked files go to the Trash.');
  assert.equal(A.discardQuestion([{ path: '', status: 'untracked' }]).title, 'Move “” to the Trash?');
  assert.equal(A.discardQuestion(null).title, 'Discard the changes in 0 files?');
  assert.equal(A.discardQuestion([mod], 'src').title, 'Discard the changes in 1 file in “src”?');
});

test('the untrack question tells a file from a folder', () => {
  const file = A.untrackQuestion('a.ts', false);
  assert.equal(file.title, 'Add “a.ts” to .gitignore and remove it from Git?');
  assert.match(file.detail, /^The file stays on disk/);
  assert.match(A.untrackQuestion('src', true).detail, /^The files in it stay on disk/);
  assert.equal(file.confirm, 'Add and Remove from Git');
});

test('Edit is offered when the file is on disk', () => {
  assert.equal(A.canEdit(null), false);
  assert.equal(A.canEdit(undefined), false);
  assert.equal(A.canEdit(clash), true);
  assert.equal(A.canEdit(change('x', 'DD')), false);
  assert.equal(A.canEdit(change('x', ' D')), false);
  assert.equal(A.canEdit(change('x', 'D ')), false);
  assert.equal(A.canEdit({ path: 'x', status: 'modified', indexStatus: 'D' }), false);
  assert.equal(A.canEdit(change('x', 'MD')), false);
  assert.equal(A.canEdit(mod), true);
  assert.equal(A.canEdit(staged), true);
  assert.equal(A.canEdit(change('x', 'DM')), true);
});

test('the edit note says what the editor compares with', () => {
  assert.match(A.editNote(fresh), /^Not tracked yet/);
  assert.match(A.editNote(clash), /^In conflict/);
  assert.match(A.editNote(mod), /^Marked is what differs/);
  assert.match(A.editNote(null), /^Marked is what differs/);
});

const build = change('build/', '??');
const LEFT_ONE = '1 folder with too many new files to list is left as it is.';

test('with the short list a Discard leaves the new folders shown as one entry, and says how many', () => {
  const all = [mod, fresh, build, change('src/sub/', '??'), change('other/', '??')];
  const paths = (list) => list.map((item) => item.path);
  // A list that names every file takes a folder entry (a repository inside) whole, as before.
  assert.deepEqual(paths(A.discardTargets(all, null)), ['src/a.ts', 'src/new.ts', 'build/', 'src/sub/', 'other/']);
  assert.deepEqual(A.discardLeft(all, null), []);
  assert.deepEqual(paths(A.discardTargets(all, null, true)), ['src/a.ts', 'src/new.ts']);
  assert.deepEqual(paths(A.discardLeft(all, null, true)), ['build/', 'src/sub/', 'other/']);
  assert.deepEqual(paths(A.discardTargets(all, { path: 'src', dir: true }, true)), ['src/a.ts', 'src/new.ts']);
  assert.deepEqual(paths(A.discardLeft(all, { path: 'src', dir: true }, true)), ['src/sub/']);
  // Only folders: nothing to discard, and the folder row is not offered it.
  assert.deepEqual(A.discardTargets(all, { path: 'build/', dir: false }, true), []);
  assert.deepEqual(paths(A.discardLeft(all, { path: 'build', dir: true }, true)), ['build/']);
  assert.deepEqual(A.discardTargets(null, null, true), []);
  assert.deepEqual(A.discardLeft(null, null, true), []);
  // A tracked change under a folder's name and a staged-only folder entry are not new folders.
  assert.deepEqual(A.discardLeft([change('dir/', ' M'), change('x/', 'A ')], null, true), []);
});

test('leftNote says in plain words how many folders are left as they are', () => {
  assert.equal(A.leftNote(1), LEFT_ONE);
  assert.equal(A.leftNote(3), '3 folders with too many new files to list are left as they are.');
});

test('the question before a Discard ends with the folders it leaves', () => {
  assert.deepEqual(A.discardQuestion([mod], null, { left: 1 }), {
    title: 'Discard the changes in “a.ts”?',
    detail: `It goes back to its last staged or committed version. This cannot be undone. ${LEFT_ONE}`,
    confirm: 'Discard Changes',
  });
  assert.equal(A.discardQuestion([fresh], null, { left: 2 }).detail, 'It is not tracked by Git, so discarding it moves it to the Trash. 2 folders with too many new files to list are left as they are.');
  assert.equal(A.discardQuestion([mod, fresh], 'src', { left: 1 }).detail, `1 file goes back to the last staged or committed version; this cannot be undone. 1 untracked file goes to the Trash. ${LEFT_ONE}`);
  assert.equal(A.discardQuestion([mod, fresh], 'src', { left: 0 }).detail, A.discardQuestion([mod, fresh], 'src').detail);
});

test('a Discard plan is the paths to send, the folders left and the question, or nothing when there is nothing to discard', () => {
  const all = [mod, fresh, build, staged];
  const plan = A.discardPlan(all, { path: 'src', dir: true }, true);
  assert.deepEqual(plan.paths, ['src/a.ts', 'src/new.ts']);
  assert.equal(plan.left, 0);
  assert.equal(plan.question.title, 'Discard the changes in 2 files in “src”?');
  const everything = A.discardPlan(all, null, true, 'Recycle Bin');
  assert.deepEqual(everything.paths, ['src/a.ts', 'src/new.ts']);
  assert.equal(everything.left, 1);
  assert.equal(everything.question.title, 'Discard the changes in 2 files?');
  assert.equal(everything.question.detail, `1 file goes back to the last staged or committed version; this cannot be undone. 1 untracked file goes to the Recycle Bin. ${LEFT_ONE}`);
  assert.deepEqual(A.discardPlan(all, null).paths, ['src/a.ts', 'src/new.ts', 'build/']);
  assert.equal(A.discardPlan(all, null).left, 0);
  assert.equal(A.discardPlan([build], null, true), null);
  assert.equal(A.discardPlan([build, staged], { path: 'build', dir: true }, true), null);
  assert.equal(A.discardPlan(null, null), null);
  assert.equal(A.discardPlan([mod], { path: 'src', dir: true }).question.title, 'Discard the changes in 1 file in “src”?');
});
