// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git.ts: the branches that the other git tests leave out of editing a changed file, ignoring files, and the reads of the
// Git Graph: the log, the refs, the stashes, the remotes and the configuration.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const git = require(srcPaths.file('git'));

const dirs = [];
const realPath = process.env.PATH;
afterEach(() => {
  process.env.PATH = realPath;
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix = 'axiboard-git-cov3-') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

async function makeRepo(files = { 'f.txt': 'one\ntwo\nthree\n' }) {
  const repo = tmp();
  await git.run(['init', '-q', '-b', 'main'], repo);
  await git.run(['config', 'user.email', 'test@example.com'], repo);
  await git.run(['config', 'user.name', 'Test'], repo);
  await git.run(['config', 'commit.gpgsign', 'false'], repo);
  await git.run(['config', 'tag.gpgsign', 'false'], repo);
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    fs.writeFileSync(path.join(repo, name), content);
  }
  await git.run(['add', '-A'], repo);
  await git.run(['commit', '-q', '-m', 'init'], repo);
  return repo;
}

/** Puts a `git` of this script first on the PATH; `exec "$REAL_GIT"` runs the real one. */
function fakeGit(script) {
  const bin = tmp('axiboard-fake-git-');
  const real = realPath
    .split(path.delimiter)
    .map((dir) => path.join(dir, 'git'))
    .find((file) => fs.existsSync(file));
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nREAL_GIT='${real}'\n${script}\n`, { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${realPath}`;
}

const write = (repo, name, text) => fs.writeFileSync(path.join(repo, name), text);

test('a folder, a file that is too big and a file that is in conflict are edited as they are or refused', async () => {
  const repo = await makeRepo({ 'sub/a.txt': 'a\n', 'f.txt': 'one\ntwo\n' });
  await assert.rejects(git.readEditableFile(repo, 'sub'), { code: 'NOT_FILE' });
  write(repo, 'huge.txt', 'a'.repeat(2_000_001));
  await assert.rejects(git.readEditableFile(repo, 'huge.txt'), { code: 'TOO_BIG' });
  await git.run(['checkout', '-q', '-b', 'topic'], repo);
  write(repo, 'f.txt', 'one\nTOPIC\n');
  await git.run(['commit', '-q', '-am', 'topic'], repo);
  await git.run(['checkout', '-q', 'main'], repo);
  write(repo, 'f.txt', 'one\nMAIN\n');
  await git.run(['commit', '-q', '-am', 'main'], repo);
  await assert.rejects(git.run(['merge', 'topic'], repo));
  const conflicted = await git.readEditableFile(repo, 'f.txt');
  assert.equal(conflicted.base, conflicted.content);
  assert.match(conflicted.content, /<<<<<<</);
});

test('an ignored file, which git has no staged copy of, is edited against nothing, and a text must be text to be saved', async () => {
  const repo = await makeRepo({ '.gitignore': 'ignored.txt\n' });
  write(repo, 'ignored.txt', 'kept out\n');
  const file = await git.readEditableFile(repo, 'ignored.txt');
  assert.deepEqual([file.content, file.base], ['kept out\n', '']);
  await assert.rejects(git.saveEditedFile(repo, 'ignored.txt', 5), /No text to save/);
});

test('a .gitignore takes files and folders, a folder that was deleted is still a folder, and what cannot be read is an error', async () => {
  const repo = await makeRepo({ 'gone/a.txt': 'a\n', 'f.txt': 'f\n' });
  await assert.rejects(git.ignorePaths(repo, []), /No files to add to \.gitignore/);
  fs.rmSync(path.join(repo, 'gone'), { recursive: true });
  write(repo, '.gitignore', 'node_modules');
  assert.deepEqual((await git.ignorePaths(repo, ['gone'])).patterns, ['/gone/']);
  assert.equal(fs.readFileSync(path.join(repo, '.gitignore'), 'utf8'), 'node_modules\n/gone/\n');
  fs.rmSync(path.join(repo, '.gitignore'));
  fs.mkdirSync(path.join(repo, '.gitignore'));
  await assert.rejects(git.ignorePaths(repo, ['f.txt']), { code: 'EISDIR' });
});

test('a local exclude is written after a line that has no end, and an exclude that cannot be read is an error', async () => {
  const repo = await makeRepo();
  const exclude = path.join(repo, '.git', 'info', 'exclude');
  fs.mkdirSync(path.dirname(exclude), { recursive: true });
  fs.writeFileSync(exclude, 'existing');
  assert.equal((await git.excludeLocally(repo, 'f.txt')).pattern, '/f.txt');
  assert.equal(fs.readFileSync(exclude, 'utf8'), 'existing\n/f.txt\n');
  fs.rmSync(exclude);
  fs.mkdirSync(exclude);
  await assert.rejects(git.excludeLocally(repo, 'g.txt'), { code: 'EISDIR' });
});

test('the log refuses an empty revision, falls back to date order, and gives a commit with no subject an empty one', async () => {
  const repo = await makeRepo();
  await git.run(['commit', '-q', '--allow-empty', '--allow-empty-message', '-m', ''], repo);
  await assert.rejects(git.logWithParents(repo, { revspec: [''] }), /Invalid revision specifier/);
  const log = await git.logWithParents(repo, { order: 'bogus' });
  assert.deepEqual(
    log.map((c) => c.subject),
    ['', 'init'],
  );
});

test('the refs list a branch with its upstream, an annotated tag by its commit, and leave out what is no branch of a remote', async () => {
  const repo = await makeRepo();
  const bare = tmp();
  await git.run(['init', '-q', '--bare', '-b', 'main'], bare);
  await git.run(['remote', 'add', 'origin', bare], repo);
  await git.run(['push', '-q', '-u', 'origin', 'main'], repo);
  await git.run(['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'], repo);
  await git.run(['update-ref', 'refs/remotes/loose', 'HEAD'], repo);
  await git.run(['tag', '-a', 'v1', '-m', 'release'], repo);
  const head = await git.run(['rev-parse', 'HEAD'], repo);
  const refs = await git.forEachRef(repo);
  assert.deepEqual(
    refs.heads.map((h) => [h.name, h.upstream, h.isHead]),
    [['main', 'origin/main', true]],
  );
  assert.deepEqual(
    refs.remotes.map((r) => [r.remote, r.name]),
    [['origin', 'main']],
  );
  assert.deepEqual(refs.tags, [{ name: 'v1', hash: head, annotated: true }]);
});

test('a stash has its branch and its base commit, and a stash line with no more than a hash is read with what is missing left empty', async () => {
  const repo = await makeRepo();
  const base = await git.run(['rev-parse', 'HEAD'], repo);
  write(repo, 'f.txt', 'changed\n');
  await git.run(['stash', 'push', '-m', 'note'], repo);
  const [stash] = await git.stashList(repo);
  assert.deepEqual([stash.index, stash.branch, stash.message, stash.baseCommitHash], [0, 'main', 'On main: note', base]);
  fakeGit('if [ "$2" = stash ]; then printf "abc123\\n"; exit 0; fi\nexec "$REAL_GIT" "$@"');
  const [bare] = await git.stashList(repo);
  assert.deepEqual([bare.hash, bare.index, bare.branch, bare.message, bare.baseCommitHash], ['abc123', null, null, '', null]);
});

test('a remote that lists no push address pushes where it fetches, and a config key with no value reads as empty', async () => {
  const repo = await makeRepo();
  fs.appendFileSync(path.join(repo, '.git', 'config'), '[valueless]\n\tkey\n');
  assert.deepEqual(
    (await git.configListIncludes(repo)).find((entry) => entry.key === 'valueless.key'),
    { key: 'valueless.key', value: '' },
  );
  fakeGit('if [ "$2" = remote ]; then printf "solo\\thttps://example.invalid/a.git (fetch)\\n"; exit 0; fi\nexec "$REAL_GIT" "$@"');
  assert.deepEqual(await git.remoteList(repo), [{ name: 'solo', url: 'https://example.invalid/a.git', pushUrl: 'https://example.invalid/a.git' }]);
});

test('an annotated tag whose commit git does not give keeps the hash of the tag itself', async () => {
  const repo = await makeRepo();
  fakeGit('if [ "$2" = for-each-ref ]; then printf "\\0refs/tags/odd\\0abc\\0\\0tag\\0\\n"; exit 0; fi\nexec "$REAL_GIT" "$@"');
  assert.deepEqual((await git.forEachRef(repo)).tags, [{ name: 'odd', hash: 'abc', annotated: true }]);
});
