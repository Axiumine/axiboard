// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const actions = require(srcPaths.file('public/git-change-actions'));

// What git calls a change that is not just a modification.
const STATUS = { '??': 'untracked', UU: 'conflicted' };

const change = (path, code, extra) => {
  const status = STATUS[code] ?? 'modified';
  return { path, code, indexStatus: code[0], worktreeStatus: code[1], status, staged: code[0] !== ' ' && code[0] !== '?', ...extra };
};

test('ignorePattern anchors a file and a folder at the root of the repository', () => {
  assert.equal(actions.ignorePattern('a/b.txt', false), '/a/b.txt');
  assert.equal(actions.ignorePattern('build', true), '/build/');
  assert.equal(actions.ignorePattern('build/', true), '/build/');
  assert.equal(actions.ignorePattern('a\\b.txt', false), '/a/b.txt');
});

test('ignorePattern escapes what gitignore would read as a pattern', () => {
  // The leading "/" keeps "#" and "!" from being read as a comment or a negation.
  assert.equal(actions.ignorePattern('#notes', false), '/#notes');
  assert.equal(actions.ignorePattern('!keep', false), '/!keep');
  assert.equal(actions.ignorePattern('a/*[x]?.log', false), '/a/\\*\\[x]\\?.log');
  assert.equal(actions.ignorePattern('tail  ', false), '/tail \\ ');
  assert.equal(actions.ignorePattern('dir/x#y!', false), '/dir/x#y!');
});

test('discardTargets takes the working-tree changes of a file, a folder, or all of them', () => {
  const changes = [change('src/a.js', ' M'), change('src/b.js', 'M '), change('src/c.js', 'MM'), change('src/new.txt', '??'), change('srcx/d.js', ' D'), change('top.txt', 'UU')];
  const paths = (list) => list.map((item) => item.path);
  assert.deepEqual(paths(actions.discardTargets(changes, { path: 'src/a.js', dir: false })), ['src/a.js']);
  assert.deepEqual(paths(actions.discardTargets(changes, { path: 'src/b.js', dir: false })), []);
  assert.deepEqual(paths(actions.discardTargets(changes, { path: 'src', dir: true })), ['src/a.js', 'src/c.js', 'src/new.txt']);
  assert.deepEqual(paths(actions.discardTargets(changes, null)), ['src/a.js', 'src/c.js', 'src/new.txt', 'srcx/d.js']);
});

test('ignoreOptions: an untracked file is ignored, a tracked one untracked, a folder both when it holds tracked files', () => {
  const changes = [change('src/a.js', ' M'), change('src/new.txt', '??'), change('tmp/x.log', '??'), change('c.txt', 'UU')];
  assert.deepEqual({ ...actions.ignoreOptions(changes, { path: 'src/new.txt', dir: false }) }, { ignore: true, untrack: false });
  assert.deepEqual({ ...actions.ignoreOptions(changes, { path: 'src/a.js', dir: false }) }, { ignore: false, untrack: true });
  assert.deepEqual({ ...actions.ignoreOptions(changes, { path: 'src', dir: true }) }, { ignore: true, untrack: true });
  assert.deepEqual({ ...actions.ignoreOptions(changes, { path: 'tmp', dir: true }) }, { ignore: true, untrack: false });
  assert.deepEqual({ ...actions.ignoreOptions(changes, { path: 'c.txt', dir: false }) }, { ignore: false, untrack: false });
  assert.deepEqual({ ...actions.ignoreOptions(changes, { path: '.gitignore', dir: false }) }, { ignore: false, untrack: false });
});

test('discardQuestion names one file, says untracked ones go to the Trash, and counts many', () => {
  const one = actions.discardQuestion([change('src/a.js', ' M')]);
  assert.equal(one.title, 'Discard the changes in “a.js”?');
  assert.match(one.detail, /cannot be undone/);
  assert.equal(one.confirm, 'Discard Changes');

  const fresh = actions.discardQuestion([change('src/new.txt', '??')]);
  assert.equal(fresh.title, 'Move “new.txt” to the Trash?');
  assert.match(fresh.detail, /not tracked by Git/);
  assert.equal(fresh.confirm, 'Move to Trash');

  const many = actions.discardQuestion([change('src/a.js', ' M'), change('src/c.js', 'MM'), change('src/new.txt', '??')], 'src');
  assert.equal(many.title, 'Discard the changes in 3 files in “src”?');
  assert.match(many.detail, /2 files go back/);
  assert.match(many.detail, /1 untracked file goes to the Trash/);
  assert.equal(many.confirm, 'Discard 3 Files');

  const all = actions.discardQuestion([change('a', ' M'), change('b', ' M')]);
  assert.equal(all.title, 'Discard the changes in 2 files?');
});

test('untrackQuestion says the file stays on disk and the removal is staged', () => {
  const file = actions.untrackQuestion('secrets.env', false);
  assert.equal(file.title, 'Add “secrets.env” to .gitignore and remove it from Git?');
  assert.match(file.detail, /stays on disk/);
  assert.match(file.detail, /next commit/);
  assert.equal(file.confirm, 'Add and Remove from Git');
  const folder = actions.untrackQuestion('dist', true);
  assert.match(folder.title, /“dist”/);
  assert.match(folder.detail, /files in it stay on disk/);
});

test('Edit is offered for a file on disk: not for a deletion', () => {
  const { canEdit } = actions;
  const c = (code, status) => ({ path: 'a.txt', code, status, indexStatus: code[0], worktreeStatus: code[1] });
  assert.equal(canEdit(c(' M', 'modified')), true);
  assert.equal(canEdit(c('M ', 'modified')), true);
  assert.equal(canEdit(c('MM', 'modified')), true);
  assert.equal(canEdit(c('A ', 'added')), true);
  assert.equal(canEdit(c('??', 'untracked')), true);
  assert.equal(canEdit(c('R ', 'renamed')), true);
  assert.equal(canEdit(c('UU', 'conflicted')), true);
  assert.equal(canEdit(c('UD', 'conflicted')), true);
  assert.equal(canEdit(c('DD', 'conflicted')), false);
  assert.equal(canEdit(c(' D', 'deleted')), false);
  assert.equal(canEdit(c('D ', 'deleted')), false);
  assert.equal(canEdit(c('AD', 'deleted')), false);
  assert.equal(canEdit(null), false);
});

test('the note above the editor says what the text is compared with', () => {
  assert.match(actions.editNote({ path: 'a', status: 'modified' }), /staged copy/);
  assert.match(actions.editNote({ path: 'a', status: 'untracked' }), /all of it is new/);
  assert.match(actions.editNote({ path: 'a', status: 'conflicted' }), /In conflict/);
});

// The TypeScript source is what the desktop and the window ship; the classic copy above is generated from it for
// these tests. Each of the calls above gives the same answer from the source itself, and a target that is a folder
// or a file with no `dir` reaches what is inside it or only itself.
const source = require('../shared/src/git-change-actions.ts');

test('the TypeScript source answers as its classic copy does', () => {
  const changes = [change('src/a.js', ' M'), change('src/b.js', 'M '), change('src/new.txt', '??'), change('srcx/d.js', ' D'), change('top.txt', 'UU'), change('gone.txt', 'DD'), change('del.txt', 'AD')];
  const same = (name, ...args) => assert.deepEqual(JSON.parse(JSON.stringify(source[name](...args))), JSON.parse(JSON.stringify(actions[name](...args))), name);
  for (const target of [null, { path: 'src', dir: true }, { path: 'src/', dir: true }, { path: 'src/a.js', dir: false }, { path: 'src', dir: false }, { path: '.gitignore', dir: false }, { path: 'src/a.js' }]) {
    same('discardTargets', changes, target);
    same('discardTargets', [...changes, change('src/sub/', '??')], target, true);
    same('discardLeft', [...changes, change('src/sub/', '??')], target, true);
    same('ignoreOptions', changes, target);
    for (const item of changes) same('inTarget', item.path, target);
  }
  same('discardTargets', null, null);
  same('discardLeft', null, null);
  same('discardPlan', changes, null, true);
  same('discardPlan', [change('build/', '??')], null, true);
  same('leftNote', 1);
  same('leftNote', 2);
  same('discardQuestion', [changes[0]], null, { left: 1 });
  same('ignoreOptions', null, { path: 'src', dir: true });
  for (const [path, dir] of [
    ['a/b.txt', false],
    ['build/', true],
    ['a\\b.txt', false],
    ['a/*[x]?.log', false],
    ['tail  ', false],
  ])
    same('ignorePattern', path, dir);
  for (const list of [[changes[0]], [changes[2]], [changes[0], changes[1], changes[2]], [changes[0], changes[2]], []]) {
    same('discardQuestion', list);
    same('discardQuestion', list, 'src');
  }
  same('untrackQuestion', 'secrets.env', false);
  same('untrackQuestion', 'dist', true);
  for (const item of [...changes, null, undefined]) {
    same('canEdit', item);
    same('editNote', item);
  }
  assert.equal(source.inTarget('src/a.js', { path: 'src', dir: false }), false);
  assert.equal(source.inTarget('src/a.js', { path: 'src', dir: true }), true);
  assert.equal(source.inTarget('src', { path: 'src', dir: false }), true);
});

test('the question before whole folders go into .gitignore names them, and counts the files it knows of', () => {
  const one = source.ignoreFolderQuestion([{ path: 'build/', files: 1 }]);
  assert.equal(one.title, 'Ignore the whole folder “build/”?');
  assert.equal(one.detail, '“build/” is a whole folder: ignoring it hides everything in it (1 file now) and every file put there later.');
  assert.equal(one.confirm, 'Ignore Folder');
  assert.equal(source.ignoreFolderQuestion([{ path: 'build/', files: null }]).detail, '“build/” is a whole folder: ignoring it hides everything in it and every file put there later.');
  const two = source.ignoreFolderQuestion([
    { path: 'build/', files: 12 },
    { path: 'dist/', files: null },
  ]);
  assert.equal(two.title, 'Ignore 2 whole folders?');
  assert.equal(two.detail, '“build/” (12 files now), “dist/” are whole folders: ignoring them hides everything in them and every file put there later.');
  assert.equal(two.confirm, 'Ignore Folders');
  assert.match(source.ignoreFolderError([{ path: 'build/', files: 2 }]), /^“build\/” is a whole folder.*Nothing was added to \.gitignore: update the app/);
});

test('a row that stands for a whole folder offers no Edit', () => {
  assert.equal(source.canEdit({ path: 'build/', status: 'untracked', code: '??', indexStatus: '?', worktreeStatus: '?' }), false);
  assert.equal(source.canEdit({ path: 'build/a', status: 'untracked', code: '??', indexStatus: '?', worktreeStatus: '?' }), true);
});
