// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of a pull request or merge request (src/main/pull-request-conflicts.ts, pull-conflict-parse.ts): read
// from real throwaway repositories, with a bare one as the remote that holds the request's ref; gh and glab are fakes.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { rig } = require('../testing/gitlab-mr-rig');
const { haveGit, makeRepo, addBareOrigin, rmrf } = require('./helpers/git-actions-rig');

const git = require(srcPaths.file('git'));
const pr = require(srcPaths.file('pull-requests'));
const parse = require(srcPaths.file('src/main/pull-conflict-parse'));
const { conflicts, sourceOf, MAX_FILES, MAX_FILE_BYTES } = require(srcPaths.file('src/main/pull-request-conflicts'));
const github = require(srcPaths.file('ipc/github'));

const skip = !haveGit;
const made = [];
let glab = null;
const execFile = cp.execFile;
afterEach(() => {
  cp.execFile = execFile;
  glab?.stop();
  glab = null;
  pr.init({});
  rmrf(...made.splice(0));
});

function githubRemote(url = 'git@github.com:acme/widgets.git') {
  pr.init({ git: { remoteList: async () => (url ? [{ name: 'origin', url }] : []), configListIncludes: async () => [] } });
}

function write(repo, files) {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) fs.rmSync(path.join(repo, name));
    else fs.writeFileSync(path.join(repo, name), text);
  }
}

async function commit(repo, files, message) {
  write(repo, files);
  await git.run(['add', '-A'], repo);
  await git.run(['commit', '-q', '--no-gpg-sign', '-m', message], repo);
}

/** A repository where `main` and the request's branch, pushed as pull request 7 and merge request 7, went apart. */
async function diverged({ start, ours, theirs }) {
  const repo = await makeRepo('axiboard-conflicts-');
  made.push(repo);
  await commit(repo, start, 'start');
  made.push(await addBareOrigin(repo));
  await git.run(['checkout', '-q', '-b', 'feature'], repo);
  await commit(repo, theirs, 'theirs');
  await git.run(['push', '-q', 'origin', 'feature:refs/pull/7/head', 'feature:refs/merge-requests/7/head'], repo);
  await git.run(['checkout', '-q', 'main'], repo);
  await commit(repo, ours, 'ours');
  await git.run(['push', '-q', 'origin', 'main'], repo);
  githubRemote();
  return repo;
}

const SIMPLE = { start: { f: 'a\nb\nc\n' }, ours: { f: 'a\nM\nc\n' }, theirs: { f: 'a\nS\nc\n' } };
const ASK = { forge: 'github', number: 7, base: 'main' };

test('the conflicting files come with the lines of both branches, and the repository is left as it was', { skip }, async () => {
  const repo = await diverged(SIMPLE);
  const head = await git.run(['rev-parse', 'HEAD'], repo);
  const found = await conflicts(repo, ASK);
  assert.deepEqual(found.files, [{ path: 'f', messages: ['CONFLICT (content): Merge conflict in f'], blocks: [{ line: 2, before: ['a'], ours: ['M'], base: null, theirs: ['S'], after: ['c'] }], cut: false, editable: true, resolve: 'blocks' }]);
  assert.match(found.commits.base, /^[0-9a-f]{40}$/);
  assert.equal(found.more, 0);
  assert.equal(await git.run(['for-each-ref', 'refs/axiboard'], repo), '');
  assert.equal(await git.run(['status', '--porcelain'], repo), '');
  assert.equal(await git.run(['rev-parse', 'HEAD'], repo), head);
});

test("the common lines come too when the user's git writes them, and a merge request is read the same way", { skip }, async () => {
  const repo = await diverged(SIMPLE);
  await git.run(['config', 'merge.conflictStyle', 'diff3'], repo);
  glab = rig([]);
  const found = await conflicts(repo, { ...ASK, forge: 'gitlab', remote: 'origin' });
  assert.deepEqual(found.files[0].blocks[0].base, ['b']);
});

test('a file deleted on one side, a binary one, a large one and a renamed one say why they show no lines', { skip }, async () => {
  const large = (mark) => `${mark}\n${'x\n'.repeat(MAX_FILE_BYTES / 2 + 1)}`;
  const repo = await diverged({
    start: { gone: 'g\n', bin: 'a\0b\n', big: large('start'), h: 'one\ntwo\nthree\n' },
    ours: { gone: 'changed\n', bin: 'a\0ours\n', big: large('ours'), h: null, h1: 'one\ntwo\nthree\n' },
    theirs: { gone: null, bin: 'a\0theirs\n', big: large('theirs'), h: null, h2: 'one\ntwo\nthree\n' },
  });
  const found = await conflicts(repo, { ...ASK, remote: 'origin' });
  const by = Object.fromEntries(found.files.map((file) => [file.path, file]));
  assert.equal(by.gone.note, 'no-text');
  assert.match(by.gone.messages[0], /deleted in this branch and modified in main/);
  assert.equal(by.bin.note, 'binary');
  assert.equal(by.big.note, 'too-large');
  assert.equal(by.h.note, 'no-text');
});

test('no more than a hundred files are read, and the rest are counted', { skip }, async () => {
  const all = (text) => Object.fromEntries(Array.from({ length: MAX_FILES + 1 }, (_, i) => [`f${i}`, text]));
  const repo = await diverged({ start: all('a\n'), ours: all('b\n'), theirs: all('c\n') });
  const found = await conflicts(repo, ASK);
  assert.equal(found.files.length, MAX_FILES);
  assert.equal(found.more, 1);
});

test('branches that merge have no conflicting file', { skip }, async () => {
  const repo = await diverged({ start: { f: 'a\n' }, ours: { g: 'g\n' }, theirs: { h: 'h\n' } });
  const { commits, ...found } = await conflicts(repo, ASK);
  assert.deepEqual(found, { ok: true, files: [], more: 0 });
  assert.notEqual(commits.base, commits.head);
});

test('a request that is not one, or a project that cannot be told, gives the reason', { skip }, async () => {
  const repo = await diverged(SIMPLE);
  for (const ask of [null, { ...ASK, number: 'x' }, { ...ASK, base: '' }, { ...ASK, base: 7 }, { ...ASK, base: 'a:b' }]) {
    assert.equal((await conflicts(repo, ask)).code, 'bad-request');
  }
  assert.equal((await conflicts(repo, { ...ASK, base: 'nowhere' })).code, 'git-failed');
  glab = rig([], { hosts: '{"hosts":[]}' });
  assert.ok((await conflicts(repo, { ...ASK, forge: 'gitlab' })).error);
  githubRemote(null);
  assert.equal((await conflicts(repo, ASK)).code, 'no-github-remote');
});

test('an older git is named, and a ref that cannot be removed does not hide the answer', { skip }, async () => {
  const repo = await diverged(SIMPLE);
  cp.execFile = (file, args, options, done) => {
    if (args[0] === 'merge-tree') return void done(Object.assign(new Error('failed'), { code: 129 }), '', 'usage: git merge-tree <base-tree> <branch1> <branch2>\n');
    if (args[0] === 'update-ref') return void done(Object.assign(new Error('failed'), { code: 1 }), '', 'locked\n');
    return execFile(file, args, options, done);
  };
  assert.deepEqual(await conflicts(repo, ASK), { error: 'Showing conflicts needs Git 2.38 or newer.', code: 'old-git' });
});

test('the page asks through its own channel', async () => {
  const handlers = new Map();
  const same =
    (handler) =>
    (event, ...args) =>
      handler(...args);
  github.register({ handle: (name, handler) => handlers.set(name, handler), on: () => {} }, { guarded: same, guardedEvent: (handler) => handler }, () => ({ projects: { requireGitFolder: () => ({ path: '/code/widgets' }) } }));
  assert.equal((await handlers.get('get-pull-conflicts')({}, 'p1', '/code/widgets', {})).code, 'bad-request');
});

test('with a default repository that no address can be made for, the remote itself is read', { skip }, async () => {
  const repo = await diverged(SIMPLE);
  const list = async () => [{ name: 'origin', url: 'git@github.com:other/thing.git' }];
  pr.init({ git: { remoteList: list, configListIncludes: async () => [{ key: 'remote.origin.gh-resolved', value: 'else/repo' }] } });
  assert.equal((await conflicts(repo, ASK)).files.length, 1);
});

test('a repository is named by its remote, else by its address written like the one of the remote in use', () => {
  const remotes = [
    { name: 'origin', slug: 'me/widgets' },
    { name: 'upstream', slug: 'Acme/widgets' },
  ];
  const target = { remote: 'origin', remotes };
  assert.equal(sourceOf(target, 'me/widgets', 'x'), 'origin');
  assert.equal(sourceOf(target, 'acme/widgets', 'x'), 'upstream');
  assert.equal(sourceOf(target, 'other/widgets', 'git@github.com:me/widgets.git'), 'git@github.com:other/widgets.git');
  assert.equal(sourceOf(target, 'other/widgets', 'https://github.com/Me/widgets/'), 'https://github.com/other/widgets.git');
  assert.equal(sourceOf(target, 'other/widgets', 'https://example.test/somewhere'), null);
  assert.equal(sourceOf(target, 'other/widgets', null), null);
  assert.equal(sourceOf({ remote: 'gone', remotes }, 'other/widgets', 'x'), null);
});

test("merge-tree's answer is read: the tree, the paths, and what git says of each conflict", () => {
  const output = ['tree', 'f', '', '1', 'f', 'Auto-merging', 'Auto-merging f\n', '1', 'f', 'CONFLICT (contents)', 'one\n', '1', 'f', 'CONFLICT (modify/delete)', 'two\n', ''].join('\0');
  const messages = [
    { kind: 'CONFLICT (contents)', paths: ['f'], words: 'one' },
    { kind: 'CONFLICT (modify/delete)', paths: ['f'], words: 'two' },
  ];
  assert.deepEqual(parse.parseMergeTree(output), { tree: 'tree', paths: ['f'], messages });
  assert.deepEqual(parse.parseMergeTree(''), { tree: '', paths: [], messages: [] });
  assert.deepEqual(parse.parseMergeTree(['t', 'f', '', '1'].join('\0')).messages, []);
});

const block = (ours, theirs) => ['<<<<<<< AAA', ...ours, '=======', ...theirs, '>>>>>>> BBB'];

test('conflicts close to each other do not show the same lines twice', () => {
  const text = ['1', '2', '3', '4', ...block(['o'], ['t']), '5', '6', '7', '8', ...block(['p'], ['u']), ...block(['q'], ['v']), '9'].join('\r\n');
  const { blocks, cut } = parse.conflictBlocks(`${text}\r\n`, 'AAA', 'BBB');
  assert.equal(cut, false);
  assert.deepEqual(
    blocks.map(({ before, after }) => [before, after]),
    [
      [
        ['2', '3', '4'],
        ['5', '6', '7'],
      ],
      [['8'], []],
      [[], ['9']],
    ],
  );
});

test('the common lines of two close conflicts are counted when the context between them is cut', () => {
  const withBase = ['<<<<<<< AAA', 'o', '||||||| 123', 'w', '=======', 't', '>>>>>>> BBB'];
  const { blocks } = parse.conflictBlocks([...withBase, '1', ...withBase].join('\n'), 'AAA', 'BBB');
  assert.deepEqual(
    blocks.map(({ before, after }) => [before, after]),
    [
      [[], ['1']],
      [[], []],
    ],
  );
});

test('a line that only looks like a marker, or a block with no end, is not taken', () => {
  const text = ['<<<<<<< HEAD', '=======', '>>>>>>> other', ...block(['o'], ['>>>>>>> not ours', 't']), '<<<<<<< AAA', 'x'].join('\n');
  const { blocks } = parse.conflictBlocks(text, 'AAA', 'BBB');
  assert.equal(blocks.length, 1);
  assert.deepEqual(blocks[0].theirs, ['>>>>>>> not ours', 't']);
});

test('a file with too many conflicting lines is cut', () => {
  const lines = Array.from({ length: parse.MAX_FILE_LINES }, () => 'x');
  assert.deepEqual(parse.conflictBlocks(block(lines, ['y']).join('\n'), 'AAA', 'BBB'), { blocks: [], cut: true });
});
