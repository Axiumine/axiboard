// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph actions on commits and the working tree: cherry-pick to commit.

import path from 'path';
import * as git from './git';
import { present } from '../common/present';
import { args, commitFromStdin, execGit, gitCtx, gitSpawnCtx, shown, stderrOf } from './git-actions-run';
import type { ActionContext, ActionDefinition } from './git-actions-run';
import { assertSafePositionalArg, currentBranch, findChildren, isAncestorOf, parentHashes, qualifyRef } from './git-actions-refs';
import type { RefType } from './git-actions-refs';

type Params<P> = P | null | undefined;

function mergeFlags({ noFastForward, noCommit, squash }: { noFastForward: boolean; noCommit: boolean; squash: boolean }): string[] {
  const flags: string[] = [];
  // git rejects '--squash' and '--no-ff' together outright ("options
  // '--squash' and '--no-ff.' cannot be used together"), and a squash merge
  // never fast-forwards in the first place, so --no-ff has nothing to add
  // once squash is requested — drop it rather than let the two dialog
  // checkboxes produce a command git refuses to run.
  if (noFastForward && !squash) flags.push('--no-ff');
  if (noCommit) flags.push('--no-commit');
  if (squash) flags.push('--squash');
  return flags;
}

/** Stops a commit when the checkout is not the one the dialog showed any more. */
async function assertStillOn(dir: string, expectedBranch: string | undefined, ctx?: ActionContext | null): Promise<void> {
  if (!expectedBranch) return;
  const now = await currentBranch(dir, ctx);
  if (!now || now === expectedBranch) return;
  const where = now === 'HEAD' ? 'HEAD is now detached' : `the checked-out branch is now '${now}'`;
  throw new Error(`Nothing was committed: ${where}. Check the branch above and commit again.`);
}

const RESET_MODES = new Set(['soft', 'mixed', 'hard']);
const UNCOMMITTED_RESET_MODES = new Set(['mixed', 'hard']);
const MAX_COMMIT_MESSAGE_LENGTH = 100_000;

// The ref as one shell word: as it is when it is plainly safe (so the shown
// command stays readable), else in single quotes with each ' written '\''.
function shellQuoted(word: string): string {
  if (/^[A-Za-z0-9._/@+-]+$/.test(word)) return word;
  const escaped = word.replace(/'/g, `'\\''`);
  return `'${escaped}'`;
}

/** Whether the index differs from HEAD (from nothing, before the first commit). */
async function hasStagedChanges(dir: string, ctx?: ActionContext | null): Promise<boolean> {
  try {
    await execGit(['diff', '--cached', '--quiet', '--ignore-submodules=none', '--no-ext-diff'], gitCtx(dir, ctx));
    return false;
  } catch (err) {
    // Like merge-base --is-ancestor: exit 1 with nothing on stderr is the answer "yes".
    if (shown(stderrOf(err)).trim()) throw err;
    return true;
  }
}

export const commitActions: Record<string, ActionDefinition> = {
  cherryPick: {
    async run(dir: string, params: Params<{ commit: string; noCommit?: boolean; recordOrigin?: boolean; parent?: number | string }>, ctx?: ActionContext | null) {
      const { commit, noCommit = false, recordOrigin = false, parent } = args(params);
      assertSafePositionalArg(commit, 'hash');
      const parents = await parentHashes(dir, commit, ctx);
      if (parents.length >= 2 && !parent) throw new Error('This is a merge commit — pick which parent to cherry-pick against');
      if (parents.length < 2 && parent) throw new Error('Only a merge commit takes a parent number');
      const argv = ['cherry-pick'];
      if (noCommit) argv.push('-n');
      if (recordOrigin) argv.push('-x');
      if (parent) argv.push('-m', shown(parent));
      argv.push(commit);
      await execGit(argv, gitCtx(dir, ctx));
      return { commit };
    },
  },
  revert: {
    async run(dir: string, params: Params<{ commit: string; parent?: number | string }>, ctx?: ActionContext | null) {
      const { commit, parent } = args(params);
      assertSafePositionalArg(commit, 'hash');
      const parents = await parentHashes(dir, commit, ctx);
      if (parents.length >= 2 && !parent) throw new Error('This is a merge commit — pick which parent to revert against');
      if (parents.length < 2 && parent) throw new Error('Only a merge commit takes a parent number');
      const argv = ['revert', '--no-edit'];
      if (parent) argv.push('-m', shown(parent));
      argv.push(commit);
      await execGit(argv, gitCtx(dir, ctx));
      return { commit };
    },
  },
  // The tip case resets to the commit's own recorded parent hash — an
  // absolute value, never the relative `HEAD~1` an earlier pass used, which
  // names "whatever the tip is right now minus one" rather than "the specific
  // commit the menu was opened on". Immediately before running it, HEAD is
  // re-checked against the commit that was clicked so a HEAD that moved
  // between menu-open and click-confirm (e.g. an external change) is caught
  // rather than silently reset to the wrong place.
  dropCommit: {
    async run(dir: string, params: Params<{ commit: string }>, ctx?: ActionContext | null) {
      const { commit } = args(params);
      assertSafePositionalArg(commit, 'hash');
      const head = (await execGit(['rev-parse', 'HEAD'], gitCtx(dir, ctx))).trim();
      if (head === commit) {
        const parents = await parentHashes(dir, commit, ctx);
        if (parents.length !== 1) throw new Error('A root commit or a merge commit cannot be dropped this way');
        const parentHash = present(parents[0], 'parent');
        const recheck = (await execGit(['rev-parse', 'HEAD'], gitCtx(dir, ctx))).trim();
        if (recheck !== commit) throw new Error('The repository has changed — please refresh and try again');
        await execGit(['reset', '--hard', parentHash], gitCtx(dir, ctx));
        return { commit, mode: 'tip', resetTo: parentHash };
      }
      const children = await findChildren(dir, commit, ctx);
      if (children.length !== 1 || present(children[0], 'child').parentCount !== 1) {
        throw new Error('This commit cannot be dropped — it does not have exactly one non-merge child');
      }
      const parents = await parentHashes(dir, commit, ctx);
      if (parents.length === 0) throw new Error('A root commit cannot be dropped this way');
      // `findChildren` looks across every ref in the repo, not just the current
      // branch, so a commit that satisfies the child-count rule can still be
      // completely unrelated to what's checked out. Without this check, the
      // `rebase --onto` below would run against whatever HEAD happens to be
      // (rebase takes its range from the current branch when no <branch> is
      // given), silently rewriting a branch that has nothing to do with the
      // commit the user actually clicked.
      if (!(await isAncestorOf(dir, commit, 'HEAD', ctx))) {
        throw new Error('This commit is not on the current branch');
      }
      const branch = await currentBranch(dir, ctx);
      if (!branch) throw new Error('Cannot drop this commit while HEAD is detached');
      await execGit(['rebase', '--onto', `${commit}~1`, commit, branch], gitCtx(dir, ctx));
      return { commit, mode: 'rebase' };
    },
  },
  merge: {
    async run(dir: string, params: Params<{ ref: string; refType: RefType; remote?: string; noFastForward?: boolean; noCommit?: boolean; squash?: boolean; squashMessage?: string }>, ctx?: ActionContext | null) {
      const { ref, refType, remote, noFastForward = false, noCommit = false, squash = false, squashMessage } = args(params);
      const qualified = qualifyRef({ ref, refType, remote });
      const argv = ['merge', ...mergeFlags({ noFastForward, noCommit, squash })];
      argv.push(qualified);
      await execGit(argv, gitCtx(dir, ctx));
      if (squash && !noCommit) await execGit(['commit', '-m', squashMessage || `Squashed commit of '${ref}'`], gitCtx(dir, ctx));
      return { ref };
    },
  },
  rebase: {
    async run(dir: string, params: Params<{ upstream: string; refType: RefType; remote?: string; ignoreDate?: boolean }>, ctx?: ActionContext | null) {
      const { upstream, refType, remote, ignoreDate = true } = args(params);
      const qualified = qualifyRef({ ref: upstream, refType, remote });
      const argv = ['rebase'];
      if (ignoreDate) argv.push('--ignore-date');
      argv.push(qualified);
      await execGit(argv, gitCtx(dir, ctx));
      return { upstream };
    },
  },
  // Deliberately builds nothing runnable. A real `git 2.50.1` confirms
  // `check-ref-format --branch` accepts a name containing `$()`/backticks/`;`/
  // `|`/`&` as long as it has no space, so a hostile repo could ship a branch
  // literally named e.g. `main$(id)` — typing a constructed `git rebase -i
  // <ref>` command line into a real shell would execute it. This action never
  // does that: it only validates the ref (so the *displayed* text is at least
  // well-formed) and hands back a read-only command string for the renderer
  // to show next to a bare terminal it opens itself — nothing here ever calls
  // execFile/spawn, and nothing here ever touches a terminal-launch/PTY-write
  // call. The user pastes and runs the command themselves.
  rebaseInteractive: {
    run(_dir: string, params: Params<{ upstream: string; refType: RefType; remote?: string }>) {
      return new Promise((resolve) => {
        const { upstream, refType, remote } = args(params);
        const qualified = qualifyRef({ ref: upstream, refType, remote });
        resolve({ command: `git rebase -i ${shellQuoted(qualified)}`, upstream });
      });
    },
  },
  resetToCommit: {
    async run(dir: string, params: Params<{ commit: string; mode?: string }>, ctx?: ActionContext | null) {
      const { commit, mode = 'mixed' } = args(params);
      assertSafePositionalArg(commit, 'hash');
      if (!RESET_MODES.has(mode)) throw new Error(`Invalid reset mode '${mode}'`);
      await execGit(['reset', `--${mode}`, commit], gitCtx(dir, ctx));
      return { commit, mode };
    },
  },
  resetUncommitted: {
    async run(dir: string, params: Params<{ mode?: string }>, ctx?: ActionContext | null) {
      const { mode = 'mixed' } = args(params);
      if (!UNCOMMITTED_RESET_MODES.has(mode)) throw new Error(`Invalid reset mode '${mode}'`);
      await execGit(['reset', `--${mode}`, 'HEAD'], gitCtx(dir, ctx));
      return { mode };
    },
  },
  cleanUntracked: {
    async run(dir: string, params: Params<{ removeDirectories?: boolean }>, ctx?: ActionContext | null) {
      const { removeDirectories = false } = args(params);
      const argv = ['clean', '-f'];
      if (removeDirectories) argv.push('-d');
      await execGit(argv, gitCtx(dir, ctx));
      return {};
    },
  },
  createArchive: {
    async run(dir: string, params: Params<{ ref: string; refType: RefType; remote?: string; absPath?: unknown; format?: unknown }>, ctx?: ActionContext | null) {
      const { ref, refType, remote, absPath, format } = args(params);
      const qualified = qualifyRef({ ref, refType, remote });
      if (typeof absPath !== 'string' || !absPath || !path.isAbsolute(absPath)) throw new Error('An absolute output path is required');
      if (format !== 'zip' && format !== 'tar') throw new Error(`Unsupported archive format '${shown(format)}'`);
      await execGit(['archive', `--format=${format}`, '-o', git.toGitPath(absPath), qualified], gitCtx(dir, ctx));
      return { absPath, format };
    },
  },
  resetFileToRevision: {
    async run(dir: string, params: Params<{ commit: string; relPath: string }>, ctx?: ActionContext | null) {
      const { commit, relPath } = args(params);
      assertSafePositionalArg(commit, 'hash');
      const { relative } = git.safeRelativePath(dir, relPath);
      // The name as it is: git would read `*`, `?`, `[` or a leading `:` in it as a pattern, and reset every file it takes.
      await execGit(['--literal-pathspecs', 'checkout', commit, '--', git.toGitPath(relative)], gitCtx(dir, ctx));
      return { commit, path: relative };
    },
  },
  // Commits what is staged, and nothing else, on whatever is checked out.
  // `expectedBranch` is what the dialog showed ('HEAD' when detached): agents
  // work in these folders too, so a checkout made meanwhile stops the commit.
  commitStaged: {
    async run(dir: string, params: Params<{ message?: unknown; expectedBranch?: string }>, ctx?: ActionContext | null) {
      const { message, expectedBranch } = args(params);
      if (typeof message !== 'string' || !message.trim()) throw new Error('A commit message is required');
      if (message.includes('\0')) throw new Error('The commit message must not contain a NUL byte');
      if (message.length > MAX_COMMIT_MESSAGE_LENGTH) throw new Error('The commit message is too long');
      await assertStillOn(dir, expectedBranch, ctx);
      if (!(await hasStagedChanges(dir, ctx))) throw new Error('Nothing is staged to commit');
      // What the hooks print comes as progress, so that a commit that hangs shows what it waits for.
      await commitFromStdin(message, gitSpawnCtx(dir, ctx));
      const hash = (await execGit(['rev-parse', 'HEAD'], gitCtx(dir, ctx))).trim();
      const branch = await currentBranch(dir, ctx);
      return { hash, branch: branch === 'HEAD' ? null : branch };
    },
  },
};
