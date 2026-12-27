// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-branch.ts: where a ref points, which branch a worktree has and a worktree on a branch that exists, against a scripted
// git and, for the worktree, a real repository.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createBranchOps } = require(srcPaths.file('src/main/factory/git-branch.ts'));
const { createGitOps } = require(srcPaths.file('src/main/factory/git-ops.ts'));

const roots = [];
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true });
});

/** A scripted git: answers come from `answers` in order, every call is recorded. */
function scripted(...answers) {
  const calls = [];
  const git = async (args, cwd) => {
    calls.push([args, cwd]);
    return { code: 0, stdout: '', stderr: '', ...answers[calls.length - 1] };
  };
  return { ops: createBranchOps(git), calls };
}

test('resolveRef gives the commit of a ref, null when the ref is not there, and throws for any other failure', async () => {
  const { ops, calls } = scripted({ stdout: `${'a'.repeat(40)}\n` }, { code: 1 }, { code: 128, stderr: 'fatal: not a git repository\n' });
  assert.equal(await ops.resolveRef('/repo', 'refs/heads/job/1'), 'a'.repeat(40));
  assert.deepEqual(calls[0], [['rev-parse', '--verify', '--quiet', 'refs/heads/job/1'], '/repo']);
  assert.equal(await ops.resolveRef('/repo', 'refs/heads/none'), null);
  await assert.rejects(ops.resolveRef('/nowhere', 'HEAD'), /git rev-parse --verify --quiet HEAD failed \(128\): fatal: not a git repository/);
});

test('worktreeBranch gives the branch of a worktree, and null for a detached HEAD, an empty answer or a folder that is no worktree', async () => {
  const { ops, calls } = scripted({ stdout: 'job/1\n' }, { code: 1 }, { stdout: '\n' }, { code: -1, stderr: 'spawn ENOENT' });
  assert.equal(await ops.worktreeBranch('/wt'), 'job/1');
  assert.deepEqual(calls[0], [['symbolic-ref', '--short', '--quiet', 'HEAD'], '/wt']);
  assert.equal(await ops.worktreeBranch('/wt'), null);
  assert.equal(await ops.worktreeBranch('/wt'), null);
  assert.equal(await ops.worktreeBranch('/gone'), null);
});

test("attachWorktree forgets the worktrees whose folder is gone, then adds one on the branch, and throws with git's words", async () => {
  const { ops, calls } = scripted({}, {}, {}, { code: 128, stderr: 'fatal: already checked out\n' });
  await ops.attachWorktree({ repoDir: '/repo', path: '/wt', branch: 'job/1' });
  assert.deepEqual(calls, [
    [['worktree', 'prune'], '/repo'],
    [['worktree', 'add', '/wt', 'job/1'], '/repo'],
  ]);
  await assert.rejects(ops.attachWorktree({ repoDir: '/repo', path: '/wt', branch: 'job/1' }), /git worktree add \/wt job\/1 failed \(128\): fatal: already checked out/);
});

/** Real git, never throwing for a non-zero code. */
function realGit(args, cwd) {
  return new Promise((resolve) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in a temporary repository
    cp.execFile('git', args, { cwd, env: { PATH: process.env.PATH, HOME: os.tmpdir(), GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_SYSTEM: os.devNull, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.invalid' } }, (err, stdout, stderr) => {
      resolve({ code: typeof err?.code === 'number' ? err.code : Number(Boolean(err)), stdout, stderr });
    });
  });
}

test('with real git, the worktree of a branch comes back after its folder was lost, and createGitOps offers the three commands', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-git-branch-')));
  roots.push(root);
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  const ops = createGitOps(realGit);
  await realGit(['init', '-q', '-b', 'main'], repo);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  await realGit(['add', '-A'], repo);
  await realGit(['commit', '-q', '-m', 'first'], repo);
  const wt = path.join(root, 'wt');
  assert.equal(await ops.resolveRef(repo, 'refs/heads/job/1'), null);
  await ops.addWorktree({ repoDir: repo, path: wt, branch: 'job/1', startPoint: 'main' });
  assert.equal(await ops.worktreeBranch(wt), 'job/1');
  assert.equal(await ops.resolveRef(wt, 'refs/heads/job/1'), await ops.head(wt));
  assert.equal(await ops.worktreeBranch(path.join(root, 'nothing')), null);
  fs.rmSync(wt, { recursive: true, force: true });
  await ops.attachWorktree({ repoDir: repo, path: wt, branch: 'job/1' });
  assert.equal(await ops.worktreeBranch(wt), 'job/1');
});

test('remoteRefs lists every branch and tag of the remote with its commit, an annotated tag at the commit it points to', async () => {
  const sha = (n) => String(n).repeat(40);
  const { ops, calls } = scripted({
    stdout: `${sha(1)}\trefs/heads/main\n${sha(2)}\trefs/heads/job/1\n${sha(3)}\trefs/tags/v1\n${sha(4)}\trefs/tags/v2\n${sha(5)}\trefs/tags/v2^{}\n\n`,
  });
  assert.deepEqual(await ops.remoteRefs('/repo'), {
    'refs/heads/main': sha(1),
    'refs/heads/job/1': sha(2),
    'refs/tags/v1': sha(3),
    'refs/tags/v2': sha(5),
  });
  assert.deepEqual(calls[0], [['ls-remote', '--heads', '--tags', 'origin'], '/repo']);
  assert.deepEqual(await scripted({ stdout: '' }).ops.remoteRefs('/repo'), {});
  await assert.rejects(scripted({ code: 128, stderr: 'fatal: unable to access\n' }).ops.remoteRefs('/repo'), /git ls-remote --heads --tags origin failed \(128\): fatal: unable to access/);
});

test('with real git, remoteRefs sees a branch, a lightweight tag and an annotated tag, and not the refs of pull requests', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-remote-refs-')));
  roots.push(root);
  const remote = path.join(root, 'remote.git');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  await realGit(['init', '-q', '--bare', '-b', 'main', remote], root);
  const ops = createGitOps(realGit);
  await realGit(['init', '-q', '-b', 'main'], repo);
  await realGit(['remote', 'add', 'origin', remote], repo);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  await realGit(['add', '-A'], repo);
  await realGit(['commit', '-q', '-m', 'first'], repo);
  const head = await ops.head(repo);
  await realGit(['tag', 'light'], repo);
  await realGit(['tag', '-a', 'noted', '-m', 'noted'], repo);
  await realGit(['push', '-q', 'origin', 'main', 'light', 'noted'], repo);
  await realGit(['update-ref', 'refs/pull/1/head', head], remote);
  assert.deepEqual(await ops.remoteRefs(repo), { 'refs/heads/main': head, 'refs/tags/light': head, 'refs/tags/noted': head });
});

test('defaultBranch is the branch origin/HEAD points to without its remote, else the checked out branch, else main', async () => {
  const oid = { stdout: `${'a'.repeat(40)}\n` };
  const { ops, calls } = scripted({ stdout: 'origin/master\n' }, oid, { stdout: 'origin/release/2\n' }, oid, { code: 128, stderr: 'fatal: ref refs/remotes/origin/HEAD is not a symbolic ref\n' }, { stdout: 'trunk\n' }, { stdout: '\n' }, { stdout: 'wip\n' }, { code: 128 }, { code: 1 });
  assert.equal(await ops.defaultBranch('/repo'), 'master');
  assert.deepEqual(calls[0], [['symbolic-ref', '--short', '--quiet', 'refs/remotes/origin/HEAD'], '/repo']);
  assert.deepEqual(calls[1], [['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/master'], '/repo'], 'the branch it names must exist');
  assert.equal(await ops.defaultBranch('/repo'), 'release/2');
  assert.equal(await ops.defaultBranch('/repo'), 'trunk');
  assert.deepEqual(calls[5], [['symbolic-ref', '--short', '--quiet', 'HEAD'], '/repo']);
  assert.equal(await ops.defaultBranch('/repo'), 'wip');
  assert.equal(await ops.defaultBranch('/repo'), 'main');
});

test('defaultBranch does not trust an origin/HEAD whose branch is gone: the remote says its own, else the checked out branch', async () => {
  const stale = [{ stdout: 'origin/master\n' }, { code: 1 }];
  const asked = scripted(...stale, { stdout: 'ref: refs/heads/main\tHEAD\n0123abcd\tHEAD\n' });
  assert.equal(await asked.ops.defaultBranch('/repo'), 'main');
  assert.deepEqual(asked.calls[2], [['ls-remote', '--symref', 'origin', 'HEAD'], '/repo']);
  const offline = scripted(...stale, { code: 128, stderr: 'fatal: unable to access\n' }, { stdout: 'trunk\n' });
  assert.equal(await offline.ops.defaultBranch('/repo'), 'trunk');
  const unreadable = scripted(...stale, { stdout: 'nothing useful\n' }, { code: 1 });
  assert.equal(await unreadable.ops.defaultBranch('/repo'), 'main');
});

test('with real git, the base branch is the one of origin/HEAD, else the checked out one, else main', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-git-base-')));
  roots.push(root);
  const ops = createGitOps(realGit);
  const origin = path.join(root, 'origin.git');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  // no commit yet: the unborn branch is the checked out one
  await realGit(['init', '-q', '-b', 'master', repo], root);
  assert.equal(await ops.defaultBranch(repo), 'master');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  await realGit(['add', '-A'], repo);
  await realGit(['commit', '-q', '-m', 'first'], repo);
  await realGit(['init', '-q', '--bare', '-b', 'master', origin], root);
  await realGit(['remote', 'add', 'origin', origin], repo);
  await realGit(['push', '-q', '-u', 'origin', 'master'], repo);
  // a feature branch is checked out, but the remote says the base is master
  await realGit(['checkout', '-q', '-b', 'feature'], repo);
  await realGit(['remote', 'set-head', 'origin', 'master'], repo);
  assert.equal(await ops.defaultBranch(repo), 'master');
  // the remote renamed its default branch and the clone pruned: origin/HEAD still names the branch that is gone
  await realGit(['branch', '-m', 'master', 'main'], origin);
  await realGit(['symbolic-ref', 'HEAD', 'refs/heads/main'], origin);
  await realGit(['fetch', '-q', '--prune', 'origin'], repo);
  assert.equal((await realGit(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], repo)).stdout.trim(), 'origin/master', 'the stale head is still there');
  assert.equal(await ops.defaultBranch(repo), 'main');
  // without origin/HEAD, the checked out branch
  await realGit(['remote', 'set-head', 'origin', '-d'], repo);
  assert.equal(await ops.defaultBranch(repo), 'feature');
  // a detached HEAD and no remote head: main
  await realGit(['checkout', '-q', '--detach'], repo);
  assert.equal(await ops.defaultBranch(repo), 'main');
  assert.equal(await ops.defaultBranch(path.join(root, 'nothing')), 'main');
});
