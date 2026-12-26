// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-branch.ts: the git commands that make the engine's steps safe to run twice and after a restart: where a ref points,
// which branch a worktree has, the base branch of a repository, a worktree on a branch that already exists, and every branch and tag of the remote. They are part of the factory's git
// operations (git-ops.ts spreads them in); a command that fails where the caller expects no failure throws with git's words.

/** Runs `git <args>` in `cwd` and says how it ended; it never rejects for a non-zero code. */
type Git = (args: string[], cwd: string) => Promise<{ code: number; stdout: string; stderr: string }>;

interface ExistingBranch {
  repoDir: string;
  path: string;
  branch: string;
}

/** The commit a ref points to in the checkout at `dir`, or null when the ref does not exist. */
async function resolveRef(git: Git, dir: string, ref: string): Promise<string | null> {
  const args = ['rev-parse', '--verify', '--quiet', ref];
  const result = await git(args, dir);
  if (result.code === 0) return result.stdout.trim();
  if (result.code === 1) return null;
  throw new Error(`git ${args.join(' ')} failed (${result.code}): ${result.stderr.trim()}`);
}

/** The branch a worktree has checked out, or null when `dir` is no worktree or its HEAD is detached. */
async function worktreeBranch(git: Git, dir: string): Promise<string | null> {
  const result = await git(['symbolic-ref', '--short', '--quiet', 'HEAD'], dir);
  return result.code === 0 ? result.stdout.trim() || null : null;
}

/** The default branch the remote itself names (`git ls-remote --symref origin HEAD`), or null when it cannot be asked or says nothing. */
async function remoteDefaultBranch(git: Git, dir: string): Promise<string | null> {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- a fixed pattern that cannot backtrack, on one line of git
  const answer = await git(['ls-remote', '--symref', 'origin', 'HEAD'], dir);
  if (answer.code !== 0) return null;
  return /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(answer.stdout)?.[1] ?? null;
}

/**
 * The base branch of the repository at `dir`: the branch origin/HEAD points to, else the branch checked out there, else main
 * (a repository with no commit, or a detached HEAD and no remote). A symbolic origin/HEAD outlives the branch it names (the
 * remote renamed its default branch and the clone pruned it): then the remote is asked, and only if that fails is it the
 * checked out branch.
 */
async function defaultBranch(git: Git, dir: string): Promise<string> {
  const head = await git(['symbolic-ref', '--short', '--quiet', 'refs/remotes/origin/HEAD'], dir);
  const remote = head.code === 0 ? head.stdout.trim().replace(/^origin\//, '') : '';
  if (remote !== '' && (await resolveRef(git, dir, `refs/remotes/origin/${remote}`)) !== null) return remote;
  const named = remote === '' ? null : await remoteDefaultBranch(git, dir);
  return named ?? (await worktreeBranch(git, dir)) ?? 'main';
}

/** A worktree at `path` on a branch that exists already; a worktree whose folder is gone is forgotten first. */
async function attachWorktree(git: Git, { repoDir, path, branch }: ExistingBranch): Promise<void> {
  await git(['worktree', 'prune'], repoDir);
  const args = ['worktree', 'add', path, branch];
  const result = await git(args, repoDir);
  if (result.code !== 0) throw new Error(`git ${args.join(' ')} failed (${result.code}): ${result.stderr.trim()}`);
}

/** The commit of every branch and tag of the remote, by ref name (`refs/heads/main`); an annotated tag is at the commit it points to. */
async function remoteRefs(git: Git, repoDir: string): Promise<Record<string, string>> {
  const args = ['ls-remote', '--heads', '--tags', 'origin'];
  const result = await git(args, repoDir);
  if (result.code !== 0) throw new Error(`git ${args.join(' ')} failed (${result.code}): ${result.stderr.trim()}`);
  const refs: Record<string, string> = {};
  for (const line of result.stdout.split('\n')) {
    const [oid = '', ref = ''] = line.trim().split('\t');
    // The peeled line of an annotated tag (`refs/tags/v1^{}`) comes after the tag's own line and wins.
    if (oid !== '' && ref !== '') refs[ref.replace(/\^\{}$/, '')] = oid;
  }
  return refs;
}

function createBranchOps(git: Git, read: Git = git) {
  return {
    remoteRefs: (repoDir: string) => remoteRefs(read, repoDir),
    resolveRef: (dir: string, ref: string) => resolveRef(git, dir, ref),
    worktreeBranch: (dir: string) => worktreeBranch(git, dir),
    defaultBranch: (dir: string) => defaultBranch(git, dir),
    attachWorktree: (existing: ExistingBranch) => attachWorktree(git, existing),
  };
}

export { createBranchOps };
