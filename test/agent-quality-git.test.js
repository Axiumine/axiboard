// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a review, a landing rule and a try ask git (src/main/agents/quality/git.ts), on real repositories: names that
// are not plain, new and renamed files, where the work starts, and the user's own git configuration kept out.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { git, makeRepo, branchRepo, commit, ownGitConfig, head, write, runGit } = require('./helpers/agent-quality-world');
const paths = require('../testing/paths');

const quality = require(paths.file('src/main/agents/quality/git.ts'));

ownGitConfig();

const none = () => false;

test('the head and the branch of a folder are told, and a folder with no commit cannot be looked at', async () => {
  const repo = branchRepo();
  assert.equal(await quality.headOf(runGit, repo.root), head(repo.root));
  assert.equal(await quality.branchOf(runGit, repo.root), 'work');
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-empty-'));
  git(empty, 'init', '--quiet');
  await assert.rejects(quality.headOf(runGit, empty), /no commit to look at/);
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-none-'));
  assert.equal(await quality.branchOf(runGit, bare), '');
});

test('the work starts where the branch left the target, else the latest of the main branches, else at the head', async () => {
  const repo = makeRepo();
  const pushed = head(repo.root);
  commit(repo.root, { 'local.txt': 'x\n' });
  const local = head(repo.root);
  git(repo.root, 'switch', '--quiet', '-c', 'work');
  commit(repo.root, { 'mine.txt': 'y\n' });
  // The local main is ahead of the pushed one: its commits are not of this branch.
  assert.equal(await quality.baseOf(runGit, repo.root), local);
  assert.equal(await quality.baseOf(runGit, repo.root, 'main'), local);
  assert.equal(await quality.baseOf(runGit, repo.root, 'gone'), local);
  // A commit already on the local main is measured against the pushed one.
  assert.equal(await quality.baseOf(runGit, repo.root, undefined, local), pushed);
  // On main itself, the local branch says nothing.
  git(repo.root, 'switch', '--quiet', 'main');
  assert.equal(await quality.baseOf(runGit, repo.root), pushed);
});

test('a repository with no main branch and no remote is measured from its own head', async () => {
  const alone = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'quality-alone-')));
  git(alone, 'init', '--quiet', '-b', 'work');
  commit(alone, { 'a.txt': 'one\n' });
  assert.equal(await quality.baseOf(runGit, alone), head(alone));
});

test('names with accents, spaces and glob characters, renames and new files are read as they are', async () => {
  const repo = branchRepo({ 'src/auth/\u00e9.ts': 'a\n', 'old name.txt': 'kept line one\nkept line two\n', '[x].txt': 'glob\n' });
  git(repo.root, 'mv', 'old name.txt', 'new name.txt');
  write(repo.root, { 'src/auth/\u00e9.ts': 'b\n', '[x].txt': 'changed\n', 'src/auth/\u00e8.ts': 'new\n' });
  const base = head(repo.root);
  const changes = await quality.changesOf(runGit, repo.root, base);
  assert.deepEqual(
    changes.map(({ status, path: file, from }) => [status[0], file, from]),
    [
      ['M', '[x].txt', undefined],
      ['R', 'new name.txt', 'old name.txt'],
      ['M', 'src/auth/é.ts', undefined],
      ['A', 'src/auth/è.ts', undefined],
    ],
  );
  const diff = await quality.diffOf(runGit, repo.root, base, none);
  assert.match(diff, /a\/src\/auth\/é\.ts/);
  assert.match(diff, /rename from old name\.txt/);
  assert.match(diff, /b\/src\/auth\/è\.ts/);
  assert.match(diff, /\+changed/);
  const counts = await quality.countsOf(runGit, repo.root, base);
  assert.deepEqual(
    counts.find((one) => one.path === 'src/auth/é.ts'),
    { path: 'src/auth/é.ts', added: 1, removed: 1 },
  );
  assert.deepEqual(
    counts.find((one) => one.path === 'src/auth/è.ts'),
    { path: 'src/auth/è.ts', added: 0, removed: 0 },
  );
});

test('the folder may be inside the repository: files are named from its top', async () => {
  const repo = branchRepo({ 'sub/a.txt': 'one\n' });
  write(repo.root, { 'sub/a.txt': 'two\n', 'other.txt': 'new\n' });
  const sub = path.join(repo.root, 'sub');
  assert.deepEqual(await quality.untrackedOf(runGit, sub), ['other.txt']);
  const diff = await quality.diffOf(runGit, sub, head(repo.root), none);
  assert.match(diff, /sub\/a\.txt/);
  assert.match(diff, /other\.txt/);
});

test('what is left out of a diff takes with it what was renamed from it', async () => {
  const repo = branchRepo({ '.env': 'TOKEN=one\nA=1\nB=2\n', 'a.txt': 'one\n' });
  git(repo.root, 'mv', '.env', 'settings.txt');
  write(repo.root, { 'a.txt': 'two\n', 'notes/.env': 'PASSWORD=hunter2\n' });
  const diff = await quality.diffOf(runGit, repo.root, head(repo.root), (file) => file.endsWith('.env'));
  assert.match(diff, /a\.txt/);
  assert.doesNotMatch(diff, /TOKEN|hunter2|settings\.txt/);
  // With nothing left but what is left out there is no diff at all.
  assert.equal(await quality.diffOf(runGit, repo.root, head(repo.root), () => true), '');
});

test('the diff program and the converters of the user’s configuration are not run', async () => {
  const repo = branchRepo({ 'a.txt': 'one\n', '.gitattributes': '*.txt diff=loud\n' });
  git(repo.root, 'config', 'diff.external', 'false');
  git(repo.root, 'config', 'diff.loud.textconv', 'echo converted');
  write(repo.root, { 'a.txt': 'two\n', 'b.txt': 'new\n' });
  const diff = await quality.diffOf(runGit, repo.root, head(repo.root), none);
  assert.match(diff, /-one\n\+two/);
  assert.match(diff, /\+new/);
  assert.doesNotMatch(diff, /converted/);
});

test('the uncommitted state is empty when clean and changes with any change of a tracked or new file', async () => {
  const repo = branchRepo();
  assert.equal(await quality.dirtyOf(runGit, repo.root), '');
  write(repo.root, { 'a.txt': 'two\n' });
  const tracked = await quality.dirtyOf(runGit, repo.root);
  assert.match(tracked, /^[0-9a-f]{64}$/);
  write(repo.root, { 'n\u00e9.txt': 'first\n' });
  const added = await quality.dirtyOf(runGit, repo.root);
  assert.notEqual(added, tracked);
  write(repo.root, { 'n\u00e9.txt': 'second\n' });
  assert.notEqual(await quality.dirtyOf(runGit, repo.root), added);
});

test('a link to nothing or to a folder and a repository inside this one do not stop the reading of the state', async () => {
  const repo = branchRepo();
  git(repo.root, 'init', '--quiet', 'nested');
  write(repo.root, { 'nested/inside.txt': 'x\n', 'plain.txt': 'p\n' });
  fs.symlinkSync('nowhere', path.join(repo.root, 'broken'));
  fs.symlinkSync(os.tmpdir(), path.join(repo.root, 'to-folder'));
  const first = await quality.dirtyOf(runGit, repo.root);
  assert.match(first, /^[0-9a-f]{64}$/);
  write(repo.root, { 'plain.txt': 'q\n' });
  assert.notEqual(await quality.dirtyOf(runGit, repo.root), first);
  assert.doesNotMatch(await quality.diffOf(runGit, repo.root, head(repo.root), none), /inside\.txt/);
});

test('a new file that goes while it is read still changes the state, and many are hashed in groups', async () => {
  const names = Array.from({ length: 201 }, (_, at) => `f${at}`);
  const asked = [];
  const fake = async (args) => {
    const command = args.join(' ');
    if (command.includes('rev-parse --show-toplevel')) return { code: 1, stdout: '', stderr: '' };
    if (command.includes('ls-files')) return { code: 0, stdout: `${names.join('\0')}\0`, stderr: '' };
    if (command.includes('--binary')) return { code: 0, stdout: '', stderr: '' };
    if (command.includes('hash-object')) {
      const files = args.slice(args.indexOf('--') + 1);
      asked.push(files.length);
      return files.includes('f200') ? { code: 128, stdout: '', stderr: 'gone' } : { code: 0, stdout: 'hashes\n', stderr: '' };
    }
    return { code: 1, stdout: '', stderr: '' };
  };
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-gone-'));
  const gone = await quality.dirtyOf(fake, folder);
  assert.deepEqual(asked, [200, 1, 1]);
  write(folder, { f200: 'back\n' });
  assert.notEqual(await quality.dirtyOf(fake, folder), gone);
});

test('a change git cannot read is an error, never an empty one', async () => {
  const failing =
    (word, code = 128) =>
    async (args, folder) =>
      args.includes(word) ? { code, stdout: '', stderr: 'no' } : runGit(args, folder);
  const repo = branchRepo();
  write(repo.root, { 'a.txt': 'two\n', 'new.txt': 'n\n' });
  const base = head(repo.root);
  await assert.rejects(quality.untrackedOf(failing('ls-files'), repo.root), /could not read/);
  await assert.rejects(quality.dirtyOf(failing('--binary'), repo.root), /could not read/);
  await assert.rejects(quality.changesOf(failing('--name-status'), repo.root, base), /could not read/);
  await assert.rejects(quality.countsOf(failing('--numstat'), repo.root, base), /could not read/);
  await assert.rejects(quality.diffOf(failing('-M', -1), repo.root, base, none), /could not read/);
  await assert.rejects(quality.diffOf(failing('--no-index', -1), repo.root, base, none), /could not read/);
});

test('rows of git that are not whole count as no lines', async () => {
  const fake = async (args) => ({ code: 0, stdout: args.includes('--numstat') ? 'garbage\0' : '', stderr: '' });
  assert.deepEqual(await quality.countsOf(fake, '/x', 'base'), [{ path: '', added: 0, removed: 0 }]);
  const cut = async () => ({ code: 0, stdout: 'M\0', stderr: '' });
  assert.deepEqual(await quality.changesOf(cut, '/x', 'base', 'to'), []);
});
