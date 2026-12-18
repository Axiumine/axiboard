// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-branch.ts: the git commands that make the engine's steps safe to run twice and after a restart: where a ref points,
// which branch a worktree has, and a worktree on a branch that already exists. They are part of the factory's git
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

/** A worktree at `path` on a branch that exists already; a worktree whose folder is gone is forgotten first. */
async function attachWorktree(git: Git, { repoDir, path, branch }: ExistingBranch): Promise<void> {
  await git(['worktree', 'prune'], repoDir);
  const args = ['worktree', 'add', path, branch];
  const result = await git(args, repoDir);
  if (result.code !== 0) throw new Error(`git ${args.join(' ')} failed (${result.code}): ${result.stderr.trim()}`);
}

function createBranchOps(git: Git) {
  return {
    resolveRef: (dir: string, ref: string) => resolveRef(git, dir, ref),
    worktreeBranch: (dir: string) => worktreeBranch(git, dir),
    attachWorktree: (existing: ExistingBranch) => attachWorktree(git, existing),
  };
}

export { createBranchOps };
