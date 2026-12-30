// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check every positional argument of a Git Graph action goes through, and what the actions ask the repository.

import { execGit, gitCtx, shown, stderrOf } from './git-actions-run';
import type { ActionContext, GitCommandOptions } from './git-actions-run';

export interface QualifyTarget {
  ref?: unknown;
  refType?: string;
  remote?: unknown;
}

export type RefType = 'hash' | 'branch' | 'tag' | 'remote-branch';

// --- Shared positional-argument validation -------------------------------

const HASH_RE = /^[0-9a-f]{4,40}$/;
const REMOTE_NAME_RE = /^[A-Za-z0-9._-]+$/;
const STASH_REF_RE = /^stash@\{\d+}$/;
// Structural baseline for a ref short name: no control characters, no ".."
// segment, no leading/trailing '/', no "@{" (git's own reflog-shorthand
// syntax, which would let a "name" resolve to something other than itself),
// no trailing ".lock". Deliberately does NOT reject '$', '(', ')', ';', '|',
// '&', backticks, or similar — a real branch can be named that (verified:
// `git check-ref-format --branch 'foo$(id)'` exits 0 on git 2.50.1) and
// execFile's argv-array form is what keeps such a name from ever being read
// as shell syntax, not character rejection here.
const REF_BASELINE_INVALID_RE = /\.\.|@\{|(^\/)|(\/$)|(\.lock$)/;
const isRefName = (value: string): boolean => !Array.from(value).some((c) => c < ' ' || c === '\x7f') && !REF_BASELINE_INVALID_RE.test(value);
/** The kinds that have a shape of their own; every other one is a reference's name. */
const SHAPES: ReadonlyMap<string, { pattern: RegExp; what: string }> = new Map([
  ['hash', { pattern: HASH_RE, what: 'a valid commit hash' }],
  ['remote', { pattern: REMOTE_NAME_RE, what: 'a valid remote name' }],
  ['stash-ref', { pattern: STASH_REF_RE, what: 'a valid stash reference' }],
]);

/**
 * The single choke point every positional ref/hash/remote/stash-ref
 * argument in this file goes through — whether it names something being
 * *created* or something *already existing* referenced positionally.
 * Rejects empty values, embedded NUL bytes, and any value starting with
 * '-' (git's own `check-ref-format --branch -foo` already rejects a
 * leading dash for names being created; this extends the same rejection to
 * hashes/remotes/existing refs that check-ref-format is never run against
 * at all). `kind` adds a shape check on top of that baseline.
 */
export function assertSafePositionalArg(value: unknown, kind?: string): string {
  const label = kind || 'value';
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${label}: a value is required`);
  if (value.includes('\0')) throw new Error(`${label}: must not contain a NUL byte`);
  if (value.startsWith('-')) throw new Error(`${label}: must not start with '-'`);
  const shape = SHAPES.get(label);
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- each shape is anchored at the start, with one repetition at most
  if (shape && !shape.pattern.test(value)) throw new Error(`${label}: '${value}' is not ${shape.what}`);
  if (!shape && !isRefName(value)) throw new Error(`${label}: '${value}' is not a valid reference name`);
  return value;
}

export function fullyQualifyBranch(name: unknown): string {
  return `refs/heads/${assertSafePositionalArg(name, 'branch')}`;
}
export function fullyQualifyTag(name: unknown): string {
  return `refs/tags/${assertSafePositionalArg(name, 'tag')}`;
}
export function fullyQualifyRemoteBranch(remote: unknown, name: unknown): string {
  const from = assertSafePositionalArg(remote, 'remote');
  return `refs/remotes/${from}/${assertSafePositionalArg(name, 'branch')}`;
}

/**
 * Resolve a merge/rebase/archive-style target — {ref, refType, remote?} —
 * into its argv-safe form: a bare hash, or a fully-qualified existing
 * branch/tag/remote-branch ref.
 */
export function qualifyRef({ ref, refType, remote }: QualifyTarget = {}): string {
  if (refType === 'hash') return assertSafePositionalArg(ref, 'hash');
  if (refType === 'branch') return fullyQualifyBranch(ref);
  if (refType === 'tag') return fullyQualifyTag(ref);
  if (refType === 'remote-branch') return fullyQualifyRemoteBranch(remote, ref);
  throw new Error(`Unknown refType '${refType}'`);
}

/**
 * A name being newly created (branch/tag/stash-branch) additionally goes
 * through the real `git check-ref-format --branch` — the actual arbiter of
 * ref-name validity, including rules not worth re-deriving by hand — on top
 * of the baseline shape/leading-dash check every positional value gets.
 * git's own stdout (its shorthand-expansion result) is discarded; the
 * caller's own `name` is what's used for the real command either way.
 */
export async function assertValidNewRefName(name: unknown, ctx: GitCommandOptions): Promise<void> {
  const branch = assertSafePositionalArg(name, 'ref');
  try {
    await execGit(['check-ref-format', '--branch', branch], ctx);
  } catch (cause) {
    throw new Error(`'${branch}' is not a valid reference name`, { cause });
  }
}

export async function currentBranch(dir: string, ctx?: ActionContext | null): Promise<string | null> {
  try {
    return (await execGit(['rev-parse', '--abbrev-ref', 'HEAD'], gitCtx(dir, ctx))).trim();
  } catch {
    return null;
  }
}

/** All parent hashes of a commit, via `<rev>^@` — empty for a root commit. */
export async function parentHashes(dir: string, commit: string, ctx?: ActionContext | null): Promise<string[]> {
  const out = await execGit(['rev-parse', `${commit}^@`], gitCtx(dir, ctx));
  return out
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Whether `commit` is in `ancestorOf`'s history, via `git merge-base
 * --is-ancestor` — documented to communicate its answer purely through the
 * exit code (0 yes, 1 no) and print nothing to stderr either way; a real
 * failure (bad revision, corrupt object) does print to stderr, which is how
 * this tells "not an ancestor" apart from an actual error.
 */
export async function isAncestorOf(dir: string, commit: string, ancestorOf: string, ctx?: ActionContext | null): Promise<boolean> {
  try {
    await execGit(['merge-base', '--is-ancestor', commit, ancestorOf], gitCtx(dir, ctx));
    return true;
  } catch (err) {
    if (shown(stderrOf(err)).trim()) throw err;
    return false;
  }
}

/** Direct children of a commit across all refs, with each child's own parent count. */
export async function findChildren(dir: string, commit: string, ctx?: ActionContext | null): Promise<{ hash: string; parentCount: number }[]> {
  const out = await execGit(['rev-list', '--all', '--parents'], gitCtx(dir, ctx));
  const children: { hash: string; parentCount: number }[] = [];
  for (const line of out.split('\n')) {
    if (!line) continue;
    const [hash = '', ...parents] = line.trim().split(/\s+/);
    if (parents.includes(commit)) children.push({ hash, parentCount: parents.length });
  }
  return children;
}

async function firstConfigValue(dir: string, keys: string[], ctx?: ActionContext | null): Promise<string | null> {
  for (const key of keys) {
    try {
      const value = (await execGit(['config', '--get', key], gitCtx(dir, ctx))).trim();
      if (value) return value;
    } catch {
      /* key unset — try the next tier */
    }
  }
  return null;
}

/** branch.<name>.pushRemote -> remote.pushDefault -> branch.<name>.remote -> 'origin'. */
export async function resolveDefaultPushRemote(dir: string, branch: string, ctx?: ActionContext | null): Promise<string> {
  const resolved = await firstConfigValue(dir, [`branch.${branch}.pushRemote`, 'remote.pushDefault', `branch.${branch}.remote`], ctx);
  return resolved || 'origin';
}

export const REMOTE_URL_RE = /^(https?:\/\/|git:\/\/|ssh:\/\/|[\w.-]+@[\w.-]+:|\.{1,2}\/|\/|[A-Za-z]:[\\/])/;
