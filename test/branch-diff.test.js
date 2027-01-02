// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch has more than its base, to read in the Changes (src/main/checks/branch-diff.ts), with real git in
// throwaway repositories: the files, the diff of one, and the bases that are not there. Git is never let out of them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { tempDir, write, git, commit, repository } = require('./helpers/checks-repo');

const { registerBranchDiff } = require(paths.file('src/main/checks/branch-diff.ts'));
const { NO_BASE } = require(paths.file('src/main/checks/branch-read.ts'));
const { runGit } = require(paths.file('src/main/factory/git-run.ts'));
const { MAX_DIFF_LENGTH } = require(paths.file('src/main/git-common.ts'));

const TEXT = 'one\ntwo\nthree\nfour\nfive\n';

/** The two reads of a window, on `root` as the one attached folder of the project; `asked` has the git commands that ran. */
function reads(root) {
  const handlers = new Map();
  const asked = [];
  registerBranchDiff(
    { handle: (channel, run) => handlers.set(channel, run) },
    {
      git: (args, folder) => {
        asked.push(args);
        return runGit(args, folder);
      },
      folderOf: (projectId, repo) => {
        if (projectId !== 'p1' || repo !== root) throw new Error('Repository is not attached to this project');
        return repo;
      },
    },
  );
  const ask = (channel, ...args) => handlers.get(channel)({}, ...args);
  return {
    asked,
    ask,
    changes: () => ask('get-branch-changes', 'p1', root),
    diff: (file) => ask('get-branch-diff', 'p1', root, file),
  };
}

const named = ({ changes }) => changes.map(({ path: file, status, worktreeStatus, oldPath }) => [file, status, worktreeStatus, ...(oldPath ? [oldPath] : [])]);

test('the files of a branch are told from its base to the disk: committed, changed since, new, renamed and deleted', async () => {
  const root = repository({ 'src/cart.js': TEXT, 'src/old name.js': TEXT, 'gone.js': 'x\n', 'same.js': 'x\n', 'mode.sh': 'x\n' });
  const base = git(root, 'rev-parse', 'main').trim();
  commit(root, 'work', { 'src/cart.js': TEXT.replace('two', 'due'), 'made.js': 'made\n' });
  git(root, 'mv', 'src/old name.js', 'src/nuovo è.js');
  write(root, { 'src/cart.js': TEXT.replace('two', 'due').replace('five', 'cinque'), 'gone.js': null, 'loose.js': 'loose\n' });
  const { changes, diff } = reads(root);
  const read = await changes();
  assert.deepEqual(read.base, { ref: 'main', commit: base });
  assert.equal(read.left, 0);
  assert.deepEqual(named(read), [
    ['gone.js', 'deleted', 'D'],
    ['made.js', 'added', 'A'],
    ['src/cart.js', 'modified', 'M'],
    ['src/nuovo è.js', 'renamed', 'R', 'src/old name.js'],
    ['loose.js', 'untracked', '?'],
  ]);

  // What was committed and what was not are one change.
  const cart = await diff({ base, path: 'src/cart.js' });
  assert.equal(cart.ok, true);
  assert.equal(cart.truncated, false);
  for (const line of ['-two', '+due', '-five', '+cinque']) assert.ok(cart.diff.split('\n').includes(line), line);
  assert.match((await diff({ base, path: 'src/nuovo è.js', from: 'src/old name.js' })).diff, /rename from src\/old name\.js\nrename to src\/nuovo è\.js/);
  assert.match((await diff({ base, path: 'loose.js' })).diff, /new file mode[\s\S]*\n\+loose/);
  assert.match((await diff({ base, path: 'gone.js' })).diff, /deleted file mode[\s\S]*\n-x/);
  // A file may have become as it was while the list was on screen.
  assert.deepEqual(await diff({ base, path: 'same.js' }), { ok: true, diff: '', truncated: false });
});

test('a file in conflict is shown as it is on disk, and one taken out of git but still there is listed once', async () => {
  const root = repository({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
  const base = git(root, 'rev-parse', 'main').trim();
  commit(root, 'ours', { 'a.txt': 'ours\n' });
  git(root, 'checkout', '-q', '-b', 'other', 'main');
  commit(root, 'theirs', { 'a.txt': 'theirs\n' });
  git(root, 'checkout', '-q', 'work');
  assert.throws(() => git(root, 'merge', 'other'));
  git(root, 'rm', '-q', '--cached', 'b.txt');
  const { changes, diff } = reads(root);
  assert.deepEqual(named(await changes()), [
    ['a.txt', 'modified', 'M'],
    ['b.txt', 'deleted', 'D'],
  ]);
  assert.match((await diff({ base, path: 'a.txt' })).diff, /-a\n\+<<<<<<< HEAD\n\+ours/);
});

test('a branch with nothing more than its base has no file, merged or never started', async () => {
  const root = repository({ 'a.txt': 'a\n' });
  assert.deepEqual((await reads(root).changes()).changes, []);
  commit(root, 'work', { 'a.txt': 'b\n' });
  git(root, 'checkout', '-q', 'main');
  git(root, 'merge', '-q', '--no-ff', '-m', 'merge', 'work');
  git(root, 'checkout', '-q', 'work');
  const read = await reads(root).changes();
  assert.deepEqual(read.changes, []);
  assert.equal(read.base.commit, git(root, 'rev-parse', 'HEAD').trim());
});

test('with no main branch it says so: on main with no remote, with main deleted, with no commit', async () => {
  const root = repository({ 'a.txt': 'a\n' });
  git(root, 'checkout', '-q', 'main');
  assert.deepEqual(await reads(root).changes(), { error: NO_BASE });
  git(root, 'checkout', '-q', 'work');
  git(root, 'branch', '-q', '-D', 'main');
  assert.deepEqual(await reads(root).changes(), { error: NO_BASE });
  const empty = tempDir();
  git(empty, 'init', '-q');
  assert.deepEqual(await reads(empty).changes(), { error: NO_BASE });
});

test('a base that is named but was not fetched, or is gone, leaves the next one', async () => {
  const root = repository({ 'a.txt': 'a\n' });
  git(root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  commit(root, 'work', { 'a.txt': 'b\n' });
  assert.equal((await reads(root).changes()).base.ref, 'main');
  // Only the end of the history was fetched: what it has in common with main is not there.
  const shallow = tempDir();
  git(shallow, 'clone', '-q', '--depth', '1', '--no-single-branch', `file://${root}`, 'copy');
  const copy = path.join(shallow, 'copy');
  git(copy, 'remote', 'set-head', 'origin', '--delete');
  git(copy, 'branch', '-q', '-r', '-D', 'origin/main');
  assert.deepEqual(await reads(copy).changes(), { error: NO_BASE });
});

test('a detached head and the worktree of a session are read as any branch, and no command leaves this computer', async () => {
  const root = repository({ 'a.txt': 'a\n' });
  const base = git(root, 'rev-parse', 'main').trim();
  commit(root, 'work', { 'a.txt': 'b\n' });
  git(root, 'update-ref', 'refs/remotes/origin/main', base);
  git(root, 'remote', 'add', 'origin', 'https://example.invalid/shop.git');
  git(root, 'branch', '-q', '-D', 'main');
  git(root, 'checkout', '-q', '--detach');
  const detached = reads(root);
  const read = await detached.changes();
  assert.deepEqual(read.base, { ref: 'origin/main', commit: base });
  assert.deepEqual(named(read), [['a.txt', 'modified', 'M']]);

  const tree = path.join(tempDir(), 'session');
  git(root, 'worktree', 'add', '-q', '-b', 'session', tree, 'origin/main');
  write(tree, { 'a.txt': 'c\n', 'new.txt': 'n\n' });
  const inTree = reads(tree);
  assert.deepEqual(named(await inTree.changes()), [
    ['a.txt', 'modified', 'M'],
    ['new.txt', 'untracked', '?'],
  ]);
  assert.match((await inTree.diff({ base, path: 'new.txt' })).diff, /\+n/);
  const commands = [...detached.asked, ...inTree.asked].map((args) => args.find((arg) => /^[a-z][a-z-]+$/.test(arg)));
  assert.deepEqual([...new Set(commands)].sort(), ['diff', 'ls-files', 'merge-base', 'rev-parse']);
});

test('with diff.relative in the configuration of git, a folder inside the repository still has all that the branch changed', async () => {
  const root = repository({ 'shop/a.js': 'a\n', 'docs/b.md': 'b\n' });
  commit(root, 'work', { 'shop/a.js': 'A\n', 'docs/b.md': 'B\n' });
  git(root, 'config', 'diff.relative', 'true');
  const { changes, diff } = reads(path.join(root, 'shop'));
  const read = await changes();
  assert.deepEqual(named(read), [
    ['docs/b.md', 'modified', 'M'],
    ['shop/a.js', 'modified', 'M'],
  ]);
  assert.match((await diff({ base: read.base.commit, path: 'docs/b.md' })).diff, /^\+B$/m);
});

test('a folder inside the repository is read from its top, as the paths are', async () => {
  const root = repository({ 'src/a.js': 'a\n', 'b.js': 'b\n' });
  const base = git(root, 'rev-parse', 'main').trim();
  write(root, { 'src/a.js': 'c\n', 'b.js': 'd\n', 'src/new.js': 'n\n' });
  const { changes, diff } = reads(path.join(root, 'src'));
  assert.deepEqual(
    named(await changes()).map(([file]) => file),
    ['b.js', 'src/a.js', 'src/new.js'],
  );
  assert.match((await diff({ base, path: 'src/a.js' })).diff, /\+c/);
  assert.match((await diff({ base, path: 'src/new.js' })).diff, /\+n/);
});

test('a very long diff is cut and says so, and so is a very long list', async () => {
  const root = repository({ 'a.txt': 'a\n' });
  const base = git(root, 'rev-parse', 'main').trim();
  const many = Object.fromEntries(Array.from({ length: 2003 }, (_, i) => [`many/${String(i).padStart(4, '0')}.txt`, 'x\n']));
  write(root, { ...many, 'a.txt': 'a long line of text\n'.repeat(20_000) });
  const { changes, diff } = reads(root);
  const long = await diff({ base, path: 'a.txt' });
  assert.equal(long.truncated, true);
  assert.ok(long.diff.length < MAX_DIFF_LENGTH + 100);
  assert.ok(long.diff.endsWith('\n\n… diff truncated by Axiboard …\n'));
  const read = await changes();
  assert.equal(read.changes.length, 2000);
  assert.equal(read.left, 4);
});

test('a request that is not one is refused: another folder, a path outside, a base that is no commit, a file git ignores', async () => {
  const root = repository({ 'a.txt': 'a\n', '.gitignore': 'secret.env\n' });
  const base = git(root, 'rev-parse', 'main').trim();
  write(root, { 'secret.env': 'KEY=1\n' });
  fs.writeFileSync(path.join(path.dirname(root), 'outside.txt'), 'outside\n');
  const { ask, diff, asked } = reads(root);
  assert.match((await ask('get-branch-changes', 'p2', root)).error, /not attached/);
  assert.match((await ask('get-branch-diff', 'p1', '/elsewhere', { base, path: 'a.txt' })).error, /not attached/);
  assert.match((await ask('get-branch-changes', 'p1', null)).error, /not a valid request/);
  for (const file of [null, { base, path: '' }, { base, path: 3 }, { base, path: 'a.txt', from: 7 }]) assert.match((await diff(file)).error, /not a valid request/, JSON.stringify(file));
  for (const wrong of ['HEAD', '--output=x', '', undefined, `${base}x`]) assert.match((await diff({ base: wrong, path: 'a.txt' })).error, /not a valid request/, String(wrong));
  for (const file of ['../outside.txt', path.join(path.dirname(root), 'outside.txt')]) {
    assert.match((await diff({ base, path: file })).error, /outside the repository/, file);
    assert.match((await diff({ base, path: 'a.txt', from: file })).error, /outside the repository/, file);
  }
  assert.ok(asked.every((args) => !args.includes('diff')));
  assert.equal((await diff({ base, path: 'secret.env' })).diff, '');
});
