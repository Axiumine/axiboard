// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-actions.js — the whitelist of mutating git operations the Git Graph
// tab may run. `ACTIONS` maps a fixed actionId to a `run(dir, params, ctx)`
// function; git-graph-service.js looks an id up here before ever spawning a
// process, so an id that isn't a key of this table is never run at all.
//
// Every argv is a plain array handed to execFile/spawn — never a shell — and
// every positional ref/hash/remote/stash-ref argument, whether it names
// something being *created* or something *already existing* referenced
// positionally, goes through assertSafePositionalArg() before it is placed
// into that array. An existing branch/tag/remote-branch is additionally
// passed in its fully-qualified form (refs/heads/<name>, refs/tags/<name>,
// refs/remotes/<remote>/<name>) wherever the git command accepts one, so a
// branch legitimately named e.g. "-f" can never be misread as a flag — this
// is on top of, not instead of, the leading-dash rejection every positional
// value gets.
//
// Timeouts and cancellation are the service layer's job (git-graph-
// service.js owns the per-repo concurrency guard, the timer, and the
// AbortController), not this file's: `ctx.signal` arrives already wired to
// both, and every child process this file spawns forwards it so an abort
// actually kills whatever's running rather than abandoning the promise.
// `ctx.onProgress` is only meaningful for the six network actions
// (fetchRemote, fetchAllRemotes, fetchIntoLocalBranch, pullBranch,
// pullCurrentBranch, pushBranch), which alone run via spawn with a streamed stderr instead of
// execFile — everything else is a quick local operation.
//
// GIT_TERMINAL_PROMPT is always '0': Axiboard never prompts for
// credentials, it relies on the user's own credential helper/SSH agent. A
// fetch/push/pull that would need one simply fails fast with git's own
// stderr, surfaced as this action's error like any other failure.

import cp from 'child_process'; // not destructured: tests stub cp.execFile/cp.spawn directly
import type { ChildProcessWithoutNullStreams } from 'child_process';
import path from 'path';
import { narrowed } from '../common/narrow';
import { isRecord, messageOf } from '../common/unknown-values';

/** What this module uses of ./git. */
interface GitApi {
  tagExists(repo: string, name: string): Promise<boolean>;
  branchExists(repo: string, name: string): Promise<boolean>;
  remoteList(dir: string): Promise<{ name: string }[]>;
  toGitPath(relPath: string): string;
  safeRelativePath(dir: string, filePath: unknown): { absolute: string; relative: string };
}

const git = require('./git') as GitApi;

/** The context the service hands every action: its abort signal and the progress sink of the network actions. */
export interface ActionContext {
  signal?: AbortSignal;
  onProgress?: (line: string) => void;
}

export interface ActionDefinition {
  /** A method, so that an action may name the params it reads: the dispatcher hands over whatever it was sent. */
  run(dir: string, params: unknown, ctx?: ActionContext | null): Promise<unknown>;
}


export interface GitCommandOptions {
  cwd?: string;
  signal?: AbortSignal;
}

export interface GitSpawnOptions extends GitCommandOptions {
  onProgress?: (line: string) => void;
}

/** The staged changes as commit-message.ts reads them. */
export interface StagedChangesRecords {
  nameStatus: string;
  numstat: string;
  diff: string;
}

export interface QualifyTarget {
  ref?: unknown;
  refType?: string;
  remote?: unknown;
}

/** An error out of git: its stderr, and for `branch -d` whether the branch was not fully merged. */
/** What git rejected with, to read its words from. */
const failureOf = (err: unknown): Record<string, unknown> => narrowed(err, isRecord, 'a git failure');
const stderrOf = (err: unknown): unknown => failureOf(err).stderr || '';

type RefType = 'hash' | 'branch' | 'tag' | 'remote-branch';
type ForceMode = 'none' | 'lease' | 'force';

const MAX_BUFFER = 4 * 1024 * 1024;
// LC_ALL=C: git answers in English whatever the user's language, as git.js
// asks for its own commands. deleteBranch and deleteRemoteBranch read those
// answers (NOT_FULLY_MERGED_RE, REMOTE_REF_GONE_RE): an Italian git says
// "il riferimento remoto non esiste" for "remote ref does not exist".
const GIT_ENV: Record<string, string> = { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' };

/** Run one git subprocess to completion, argv-array only, no shell. */
function execGit(args: string[], { cwd, signal }: GitCommandOptions = {}): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    cp.execFile('git', args, {
      cwd,
      maxBuffer: MAX_BUFFER,
      signal,
      env: { ...process.env, ...GIT_ENV },
    }, (err, stdout, stderr) => {
      if (err) {
        const message = String(stderr || err.message || '').trim() || `git ${args[0]} failed`;
        reject(Object.assign(new Error(message), { stderr: String(stderr || '') }));
        return;
      }
      resolve(String(stdout));
    });
  });
}

/**
 * Like execGit, but via spawn with stderr streamed line-by-line to
 * onProgress — git writes its fetch/push/pull progress meter to stderr with
 * \r-terminated lines. Used only by the six network actions.
 */
function spawnGit(args: string[], { cwd, signal, onProgress }: GitSpawnOptions = {}): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void): void => { if (!settled) { settled = true; fn(); } };
    let child: ChildProcessWithoutNullStreams;
    try {
      child = cp.spawn('git', args, { cwd, signal, env: { ...process.env, ...GIT_ENV } });
    } catch (err) {
      settle(() => reject(err));
      return;
    }
    let stdoutBuf = '';
    let stderrTail = '';
    let lineBuf = '';
    child.stdout?.on('data', (chunk: Buffer | string) => { stdoutBuf += chunk; });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      const text = chunk.toString('utf8');
      stderrTail = (stderrTail + text).slice(-16000);
      if (typeof onProgress !== 'function') return;
      lineBuf += text;
      const parts = lineBuf.split(/\r\n|\r|\n/);
      lineBuf = parts.pop() || '';
      for (const part of parts) {
        const trimmed = part.trim();
        if (trimmed) onProgress(trimmed);
      }
    });
    child.on('error', (err) => settle(() => reject(err)));
    child.on('close', (code) => settle(() => {
      if (code === 0) { resolve(stdoutBuf); return; }
      const tail = stderrTail.trim().split(/\r\n|\r|\n/).filter(Boolean).slice(-10).join('\n');
      reject(new Error(tail || `git ${args[0]} failed with code ${code}`));
    }));
  });
}

function gitCtx(dir: string, ctx?: ActionContext | null): GitCommandOptions { return { cwd: dir, signal: ctx?.signal }; }
function gitSpawnCtx(dir: string, ctx?: ActionContext | null): GitSpawnOptions { return { cwd: dir, signal: ctx?.signal, onProgress: ctx?.onProgress }; }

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
const REF_BASELINE_INVALID_RE = /[\x00-\x1f\x7f]|\.\.|@\{|(^\/)|(\/$)|(\.lock$)/;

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
  if (kind === 'hash') {
    if (!HASH_RE.test(value)) throw new Error(`${label}: '${value}' is not a valid commit hash`);
  } else if (kind === 'remote') {
    if (!REMOTE_NAME_RE.test(value)) throw new Error(`${label}: '${value}' is not a valid remote name`);
  } else if (kind === 'stash-ref') {
    if (!STASH_REF_RE.test(value)) throw new Error(`${label}: '${value}' is not a valid stash reference`);
  } else if (REF_BASELINE_INVALID_RE.test(value)) {
    throw new Error(`${label}: '${value}' is not a valid reference name`);
  }
  return value;
}

export function fullyQualifyBranch(name: unknown): string { assertSafePositionalArg(name, 'branch'); return `refs/heads/${name}`; }
export function fullyQualifyTag(name: unknown): string { assertSafePositionalArg(name, 'tag'); return `refs/tags/${name}`; }
export function fullyQualifyRemoteBranch(remote: unknown, name: unknown): string {
  assertSafePositionalArg(remote, 'remote');
  assertSafePositionalArg(name, 'branch');
  return `refs/remotes/${remote}/${name}`;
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
async function assertValidNewRefName(name: unknown, ctx: GitCommandOptions): Promise<void> {
  const branch = assertSafePositionalArg(name, 'ref');
  try {
    await execGit(['check-ref-format', '--branch', branch], ctx);
  } catch {
    throw new Error(`'${name}' is not a valid reference name`);
  }
}

const NOT_FULLY_MERGED_RE = /not fully merged/i;
const REMOTE_REF_GONE_RE = /remote ref does not exist/i;

async function currentBranch(dir: string, ctx?: ActionContext | null): Promise<string | null> {
  try { return (await execGit(['rev-parse', '--abbrev-ref', 'HEAD'], gitCtx(dir, ctx))).trim(); } catch { return null; }
}

/** All parent hashes of a commit, via `<rev>^@` — empty for a root commit. */
async function parentHashes(dir: string, commit: string, ctx?: ActionContext | null): Promise<string[]> {
  const out = await execGit(['rev-parse', `${commit}^@`], gitCtx(dir, ctx));
  return out.split('\n').map(s => s.trim()).filter(Boolean);
}

/** Direct children of a commit across all refs, with each child's own parent count. */
/**
 * Whether `commit` is in `ancestorOf`'s history, via `git merge-base
 * --is-ancestor` — documented to communicate its answer purely through the
 * exit code (0 yes, 1 no) and print nothing to stderr either way; a real
 * failure (bad revision, corrupt object) does print to stderr, which is how
 * this tells "not an ancestor" apart from an actual error.
 */
async function isAncestorOf(dir: string, commit: string, ancestorOf: string, ctx?: ActionContext | null): Promise<boolean> {
  try {
    await execGit(['merge-base', '--is-ancestor', commit, ancestorOf], gitCtx(dir, ctx));
    return true;
  } catch (err) {
    if (String(stderrOf(err)).trim()) throw err;
    return false;
  }
}

async function findChildren(dir: string, commit: string, ctx?: ActionContext | null): Promise<{ hash: string; parentCount: number }[]> {
  const out = await execGit(['rev-list', '--all', '--parents'], gitCtx(dir, ctx));
  const children: { hash: string; parentCount: number }[] = [];
  for (const line of out.split('\n')) {
    if (!line) continue;
    const [hash, ...parents] = line.trim().split(/\s+/);
    if (parents.includes(commit)) children.push({ hash, parentCount: parents.length });
  }
  return children;
}

async function firstConfigValue(dir: string, keys: string[], ctx?: ActionContext | null): Promise<string | null> {
  for (const key of keys) {
    try {
      const value = (await execGit(['config', '--get', key], gitCtx(dir, ctx))).trim();
      if (value) return value;
    } catch { /* key unset — try the next tier */ }
  }
  return null;
}

/** branch.<name>.pushRemote -> remote.pushDefault -> branch.<name>.remote -> 'origin'. */
async function resolveDefaultPushRemote(dir: string, branch: string, ctx?: ActionContext | null): Promise<string> {
  const resolved = await firstConfigValue(dir, [`branch.${branch}.pushRemote`, 'remote.pushDefault', `branch.${branch}.remote`], ctx);
  return resolved || 'origin';
}

const REMOTE_URL_RE = /^(https?:\/\/|git:\/\/|ssh:\/\/|[\w.-]+@[\w.-]+:|\.{1,2}\/|\/|[A-Za-z]:[\\/])/;

// --- Reading what is staged ------------------------------------------------

// Whatever the repository's own settings: every staged file, from the root.
const STAGED_DIFF_ARGS = ['diff', '--cached', '--no-color', '--no-ext-diff', '--no-textconv', '--no-relative', '-M'];

/**
 * The staged changes as the commit message generator reads them
 * (commit-message.js): git's name-status and numstat records, and the diff
 * text ('' when it is larger than MAX_BUFFER). Reads only.
 */
export async function readStagedChanges(dir: string, ctx?: ActionContext | null): Promise<StagedChangesRecords> {
  const read = (args: string[]): Promise<string> => execGit([...STAGED_DIFF_ARGS, ...args], gitCtx(dir, ctx));
  const [nameStatus, numstat, diff] = await Promise.all([
    read(['--name-status', '-z']),
    read(['--numstat', '-z']),
    read(['--unified=0']).catch(() => ''),
  ]);
  return { nameStatus, numstat, diff };
}

// --- Commit ----------------------------------------------------------------

const MAX_COMMIT_MESSAGE_LENGTH = 100_000;
// How much of what git and its hooks wrote an error keeps, from the end.
const COMMIT_OUTPUT_TAIL = 16_000;
// How long after git itself exits to wait for its output to close: a hook
// that left a process running in the background keeps the pipe open.
const COMMIT_DRAIN_MS = 1000;

/**
 * `git commit -F -`: the message goes in on stdin, so none of it is ever an
 * argument or read by a shell. Hooks run as they would from a terminal, so
 * only git's messages are asked for in English (LC_MESSAGES), not the whole
 * locale: nothing here reads git's wording, and a hook under LC_ALL=C could
 * choke on non-ASCII text.
 */
function commitFromStdin(message: string, { cwd, signal }: GitCommandOptions = {}): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = cp.spawn('git', ['commit', '-F', '-'], {
        cwd, signal, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_MESSAGES: 'C' },
      });
    } catch (err) {
      reject(err);
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    let drain: NodeJS.Timeout | undefined;
    // Done or stopped, let go of the output: a hook may still hold it open.
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(drain);
      child.stdout?.destroy();
      child.stderr?.destroy();
      fn();
    };
    const finish = (code: number | null): void => settle(() => {
      if (code === 0) { resolve(); return; }
      // Hooks write to stderr; "nothing to commit" and the like go to stdout.
      reject(new Error(stderr.trim() || stdout.trim() || `git commit failed with code ${code}`));
    });
    child.stdout?.on('data', (chunk: Buffer | string) => { stdout = (stdout + chunk).slice(-COMMIT_OUTPUT_TAIL); });
    child.stderr?.on('data', (chunk: Buffer | string) => { stderr = (stderr + chunk).slice(-COMMIT_OUTPUT_TAIL); });
    child.on('error', (err) => settle(() => reject(err)));
    child.on('close', finish);
    child.on('exit', (code) => { drain = setTimeout(() => finish(code), COMMIT_DRAIN_MS); });
    child.stdin.on('error', () => {});
    child.stdin.end(message);
  });
}

/** Whether the index differs from HEAD (from nothing, before the first commit). */
async function hasStagedChanges(dir: string, ctx?: ActionContext | null): Promise<boolean> {
  try {
    await execGit(['diff', '--cached', '--quiet', '--ignore-submodules=none', '--no-ext-diff'], gitCtx(dir, ctx));
    return false;
  } catch (err) {
    // Like merge-base --is-ancestor: exit 1 with nothing on stderr is the answer "yes".
    if (String(stderrOf(err)).trim()) throw err;
    return true;
  }
}

// --- Action table ----------------------------------------------------------

export const ACTIONS: Record<string, ActionDefinition> = {};

/** The params the dispatcher hands over may be missing; each action names the ones it reads (assertSafePositionalArg and friends check them before use). */
function args<P>(params: P | null | undefined): P | Record<string, never> { return params || {}; }

function defineAction<P = Record<string, never>>(
  id: string,
  run: (dir: string, params: P | null | undefined, ctx?: ActionContext | null) => Promise<unknown>,
): void {
  ACTIONS[id] = { run };
}

defineAction<{ name: string; message?: string; commit: string; type?: string; pushToRemotes?: string[] }>('addTag', async (dir, params, ctx) => {
  const { name, message, commit, type = 'annotated', pushToRemotes } = args(params);
  await assertValidNewRefName(name, gitCtx(dir, ctx));
  if (await git.tagExists(dir, name)) throw new Error(`Tag '${name}' already exists`);
  assertSafePositionalArg(commit, 'hash');
  if (type === 'annotated' && !String(message || '').trim()) throw new Error('An annotated tag requires a message');
  // --no-sign: with tag.gpgSign set, a bare `git tag <name>` makes a signed
  // annotated tag instead and asks an editor for its message, which fails
  // without a terminal. A lightweight tag is never signed.
  const argv = type === 'annotated' ? ['tag', '-a', name, '-m', String(message), commit] : ['tag', '--no-sign', name, commit];
  await execGit(argv, gitCtx(dir, ctx));
  const pushedTo: string[] = [];
  for (const remote of pushToRemotes || []) {
    assertSafePositionalArg(remote, 'remote');
    await execGit(['push', remote, fullyQualifyTag(name)], gitCtx(dir, ctx));
    pushedTo.push(remote);
  }
  return { name, pushedTo };
});

defineAction<{ name: string; commit: string; checkOut?: boolean }>('createBranch', async (dir, params, ctx) => {
  const { name, commit, checkOut = false } = args(params);
  await assertValidNewRefName(name, gitCtx(dir, ctx));
  if (await git.branchExists(dir, name)) throw new Error(`Branch '${name}' already exists`);
  assertSafePositionalArg(commit, 'hash');
  await execGit(checkOut ? ['checkout', '-b', name, commit] : ['branch', name, commit], gitCtx(dir, ctx));
  return { name };
});

defineAction<{ commit: string }>('checkoutCommit', async (dir, params, ctx) => {
  const { commit } = args(params);
  assertSafePositionalArg(commit, 'hash');
  await execGit(['checkout', commit], gitCtx(dir, ctx));
  return { commit };
});

// Deliberately `switch --`, not `checkout <fully-qualified-ref>`: verified
// against a real git 2.50.1 that `checkout refs/heads/<name>` — the
// fully-qualified form this file otherwise favours for an existing ref —
// checks out that *commit* and leaves HEAD **detached**, not attached to
// the branch, because a full ref path doesn't hit checkout's short-name
// branch-switch heuristic. `switch -- <name>` attaches correctly (confirmed:
// `git symbolic-ref HEAD` resolves afterward) and, exactly like fully-
// qualifying, is immune to a leading '-' — `--` is switch's own standard
// end-of-options marker, so `assertSafePositionalArg`'s baseline check is
// what's actually load-bearing here, not a fully-qualified path.
defineAction<{ name: string }>('checkoutBranchImmediate', async (dir, params, ctx) => {
  const { name } = args(params);
  assertSafePositionalArg(name, 'branch');
  if (!(await git.branchExists(dir, name))) throw new Error(`Branch '${name}' does not exist`);
  await execGit(['switch', '--', name], gitCtx(dir, ctx));
  return { name };
});

defineAction<{ remote: string; shortName: string; name?: string }>('checkoutRemoteBranch', async (dir, params, ctx) => {
  const { remote, shortName, name } = args(params);
  assertSafePositionalArg(remote, 'remote');
  assertSafePositionalArg(shortName, 'branch');
  const source = fullyQualifyRemoteBranch(remote, shortName);
  const localName = name || shortName;
  if (await git.branchExists(dir, localName)) {
    // Name collision with an existing local branch: check it out (see the
    // `switch --` note above), then fast-forward it from the remote instead
    // of creating a second branch.
    await execGit(['switch', '--', localName], gitCtx(dir, ctx));
    await execGit(['pull', '--ff-only', remote, `refs/heads/${shortName}`], gitCtx(dir, ctx));
    return { name: localName, collision: true };
  }
  await assertValidNewRefName(localName, gitCtx(dir, ctx));
  // Unlike a bare switch, `-b`/`checkout -b` always creates and attaches a
  // *new* branch regardless of how its start point is written, so the
  // fully-qualified `source` here has no detachment concern.
  await execGit(['checkout', '-b', localName, source], gitCtx(dir, ctx));
  return { name: localName, collision: false };
});

defineAction<{ oldName: string; newName: string }>('renameBranch', async (dir, params, ctx) => {
  const { oldName, newName } = args(params);
  assertSafePositionalArg(oldName, 'branch');
  if (!(await git.branchExists(dir, oldName))) throw new Error(`Branch '${oldName}' does not exist`);
  await assertValidNewRefName(newName, gitCtx(dir, ctx));
  if (await git.branchExists(dir, newName)) throw new Error(`Branch '${newName}' already exists`);
  await execGit(['branch', '-m', oldName, newName], gitCtx(dir, ctx));
  return { oldName, newName };
});

defineAction<{ name: string; forceDelete?: boolean; deleteOnRemotes?: string[] }>('deleteBranch', async (dir, params, ctx) => {
  const { name, forceDelete = false, deleteOnRemotes } = args(params);
  assertSafePositionalArg(name, 'branch');
  if ((await currentBranch(dir, ctx)) === name) throw new Error(`Cannot delete '${name}': it is the current branch`);
  if (!(await git.branchExists(dir, name))) throw new Error(`Branch '${name}' does not exist`);
  try {
    await execGit(['branch', forceDelete ? '-D' : '-d', name], gitCtx(dir, ctx));
  } catch (err) {
    const failure = failureOf(err);
    failure.notFullyMerged = NOT_FULLY_MERGED_RE.test(String(failure.message));
    throw err;
  }
  const deletedOnRemotes: string[] = [];
  for (const remote of deleteOnRemotes || []) {
    assertSafePositionalArg(remote, 'remote');
    // Fully-qualified, exactly like deleteTag's own remote-delete call below:
    // a bare short name is ambiguous when the remote also has a tag with the
    // same name ("dst refspec ... matches more than one"), which is a
    // realistic collision for a release branch/tag pair.
    await execGit(['push', remote, '--delete', fullyQualifyBranch(name)], gitCtx(dir, ctx));
    deletedOnRemotes.push(remote);
  }
  return { name, deletedOnRemotes };
});

// Missing from an earlier pass: the remote-branch menu's own "Delete Remote
// Branch…" has no local branch to delete at all, so it cannot go through
// deleteBranch above.
defineAction<{ remote: string; shortName: string }>('deleteRemoteBranch', async (dir, params, ctx) => {
  const { remote, shortName } = args(params);
  assertSafePositionalArg(remote, 'remote');
  assertSafePositionalArg(shortName, 'branch');
  try {
    // Deliberately the bare short name, not a fully-qualified refs/heads/...
    // path: verified against a real git 2.50.1 that deleting an *already
    // absent* ref by its fully-qualified form exits 0 (just a "deleting a
    // non-existent ref" warning), while the short form still fails with
    // "remote ref does not exist" — and the stale-tracking-ref recovery
    // below depends on getting that real failure to know it needs to run.
    await execGit(['push', remote, '--delete', shortName], gitCtx(dir, ctx));
    return { remote, shortName, staleTrackingRefRemoved: false };
  } catch (err) {
    if (!REMOTE_REF_GONE_RE.test(messageOf(err))) throw err;
    // The ref is already gone on the remote — only our own stale tracking ref is left.
    await execGit(['branch', '-d', '-r', `${remote}/${shortName}`], gitCtx(dir, ctx));
    return { remote, shortName, staleTrackingRefRemoved: true };
  }
});

defineAction<{ commit: string; noCommit?: boolean; recordOrigin?: boolean; parent?: number | string }>('cherryPick', async (dir, params, ctx) => {
  const { commit, noCommit = false, recordOrigin = false, parent } = args(params);
  assertSafePositionalArg(commit, 'hash');
  const parents = await parentHashes(dir, commit, ctx);
  if (parents.length >= 2 && !parent) throw new Error('This is a merge commit — pick which parent to cherry-pick against');
  if (parents.length < 2 && parent) throw new Error('Only a merge commit takes a parent number');
  const argv = ['cherry-pick'];
  if (noCommit) argv.push('-n');
  if (recordOrigin) argv.push('-x');
  if (parent) argv.push('-m', String(parent));
  argv.push(commit);
  await execGit(argv, gitCtx(dir, ctx));
  return { commit };
});

defineAction<{ commit: string; parent?: number | string }>('revert', async (dir, params, ctx) => {
  const { commit, parent } = args(params);
  assertSafePositionalArg(commit, 'hash');
  const parents = await parentHashes(dir, commit, ctx);
  if (parents.length >= 2 && !parent) throw new Error('This is a merge commit — pick which parent to revert against');
  if (parents.length < 2 && parent) throw new Error('Only a merge commit takes a parent number');
  const argv = ['revert', '--no-edit'];
  if (parent) argv.push('-m', String(parent));
  argv.push(commit);
  await execGit(argv, gitCtx(dir, ctx));
  return { commit };
});

// The tip case resets to the commit's own recorded parent hash — an
// absolute value, never the relative `HEAD~1` an earlier pass used, which
// names "whatever the tip is right now minus one" rather than "the specific
// commit the menu was opened on". Immediately before running it, HEAD is
// re-checked against the commit that was clicked so a HEAD that moved
// between menu-open and click-confirm (e.g. an external change) is caught
// rather than silently reset to the wrong place.
defineAction<{ commit: string }>('dropCommit', async (dir, params, ctx) => {
  const { commit } = args(params);
  assertSafePositionalArg(commit, 'hash');
  const head = (await execGit(['rev-parse', 'HEAD'], gitCtx(dir, ctx))).trim();
  if (head === commit) {
    const parents = await parentHashes(dir, commit, ctx);
    if (parents.length !== 1) throw new Error('A root commit or a merge commit cannot be dropped this way');
    const parentHash = parents[0];
    const recheck = (await execGit(['rev-parse', 'HEAD'], gitCtx(dir, ctx))).trim();
    if (recheck !== commit) throw new Error('The repository has changed — please refresh and try again');
    await execGit(['reset', '--hard', parentHash], gitCtx(dir, ctx));
    return { commit, mode: 'tip', resetTo: parentHash };
  }
  const children = await findChildren(dir, commit, ctx);
  if (children.length !== 1 || children[0].parentCount !== 1) {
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
});

defineAction<{ ref: string; refType: RefType; remote?: string; noFastForward?: boolean; noCommit?: boolean; squash?: boolean; squashMessage?: string }>('merge', async (dir, params, ctx) => {
  const { ref, refType, remote, noFastForward = false, noCommit = false, squash = false, squashMessage } = args(params);
  const qualified = qualifyRef({ ref, refType, remote });
  const argv = ['merge'];
  // git rejects '--squash' and '--no-ff' together outright ("options
  // '--squash' and '--no-ff.' cannot be used together"), and a squash merge
  // never fast-forwards in the first place, so --no-ff has nothing to add
  // once squash is requested — drop it rather than let the two dialog
  // checkboxes produce a command git refuses to run.
  if (noFastForward && !squash) argv.push('--no-ff');
  if (noCommit) argv.push('--no-commit');
  if (squash) argv.push('--squash');
  argv.push(qualified);
  await execGit(argv, gitCtx(dir, ctx));
  if (squash && !noCommit) await execGit(['commit', '-m', squashMessage || `Squashed commit of '${ref}'`], gitCtx(dir, ctx));
  return { ref };
});

defineAction<{ upstream: string; refType: RefType; remote?: string; ignoreDate?: boolean }>('rebase', async (dir, params, ctx) => {
  const { upstream, refType, remote, ignoreDate = true } = args(params);
  const qualified = qualifyRef({ ref: upstream, refType, remote });
  const argv = ['rebase'];
  if (ignoreDate) argv.push('--ignore-date');
  argv.push(qualified);
  await execGit(argv, gitCtx(dir, ctx));
  return { upstream };
});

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
// The ref as one shell word: as it is when it is plainly safe (so the shown
// command stays readable), else in single quotes with each ' written '\''.
function shellQuoted(word: string): string {
  return /^[A-Za-z0-9._/@+-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`;
}

defineAction<{ upstream: string; refType: RefType; remote?: string }>('rebaseInteractive', async (dir, params) => {
  const { upstream, refType, remote } = args(params);
  const qualified = qualifyRef({ ref: upstream, refType, remote });
  return { command: `git rebase -i ${shellQuoted(qualified)}`, upstream };
});

const RESET_MODES = new Set(['soft', 'mixed', 'hard']);
defineAction<{ commit: string; mode?: string }>('resetToCommit', async (dir, params, ctx) => {
  const { commit, mode = 'mixed' } = args(params);
  assertSafePositionalArg(commit, 'hash');
  if (!RESET_MODES.has(mode)) throw new Error(`Invalid reset mode '${mode}'`);
  await execGit(['reset', `--${mode}`, commit], gitCtx(dir, ctx));
  return { commit, mode };
});

const UNCOMMITTED_RESET_MODES = new Set(['mixed', 'hard']);
defineAction<{ mode?: string }>('resetUncommitted', async (dir, params, ctx) => {
  const { mode = 'mixed' } = args(params);
  if (!UNCOMMITTED_RESET_MODES.has(mode)) throw new Error(`Invalid reset mode '${mode}'`);
  await execGit(['reset', `--${mode}`, 'HEAD'], gitCtx(dir, ctx));
  return { mode };
});

defineAction<{ removeDirectories?: boolean }>('cleanUntracked', async (dir, params, ctx) => {
  const { removeDirectories = false } = args(params);
  const argv = ['clean', '-f'];
  if (removeDirectories) argv.push('-d');
  await execGit(argv, gitCtx(dir, ctx));
  return {};
});

defineAction<{ includeUntracked?: boolean; message?: string }>('stashPush', async (dir, params, ctx) => {
  const { includeUntracked = false, message } = args(params);
  const argv = ['stash', 'push'];
  if (includeUntracked) argv.push('--include-untracked');
  if (message) argv.push('-m', String(message));
  await execGit(argv, gitCtx(dir, ctx));
  return {};
});

defineAction<{ stashRef: string; reinstateIndex?: boolean }>('stashApply', async (dir, params, ctx) => {
  const { stashRef, reinstateIndex = false } = args(params);
  assertSafePositionalArg(stashRef, 'stash-ref');
  const argv = ['stash', 'apply'];
  if (reinstateIndex) argv.push('--index');
  argv.push(stashRef);
  await execGit(argv, gitCtx(dir, ctx));
  return { stashRef };
});

defineAction<{ stashRef: string; reinstateIndex?: boolean }>('stashPop', async (dir, params, ctx) => {
  const { stashRef, reinstateIndex = false } = args(params);
  assertSafePositionalArg(stashRef, 'stash-ref');
  const argv = ['stash', 'pop'];
  if (reinstateIndex) argv.push('--index');
  argv.push(stashRef);
  await execGit(argv, gitCtx(dir, ctx));
  return { stashRef };
});

defineAction<{ stashRef: string }>('stashDrop', async (dir, params, ctx) => {
  const { stashRef } = args(params);
  assertSafePositionalArg(stashRef, 'stash-ref');
  await execGit(['stash', 'drop', stashRef], gitCtx(dir, ctx));
  return { stashRef };
});

defineAction<{ name: string; stashRef: string }>('stashCreateBranch', async (dir, params, ctx) => {
  const { name, stashRef } = args(params);
  await assertValidNewRefName(name, gitCtx(dir, ctx));
  if (await git.branchExists(dir, name)) throw new Error(`Branch '${name}' already exists`);
  assertSafePositionalArg(stashRef, 'stash-ref');
  await execGit(['stash', 'branch', name, stashRef], gitCtx(dir, ctx));
  return { name, stashRef };
});

// One of the six network actions run via spawn with streamed progress —
// per-remote, sequentially, under the one timeout/signal the service hands
// this whole call.
defineAction<{ branch: string; remotes?: string[]; setUpstream?: boolean; force?: ForceMode }>('pushBranch', async (dir, params, ctx) => {
  const { branch, remotes, setUpstream = true, force = 'none' } = args(params);
  assertSafePositionalArg(branch, 'branch');
  const targets = Array.isArray(remotes) && remotes.length ? remotes : [await resolveDefaultPushRemote(dir, branch, ctx)];
  const pushed: string[] = [];
  for (const remote of targets) {
    assertSafePositionalArg(remote, 'remote');
    const argv = ['push'];
    if (setUpstream) argv.push('--set-upstream');
    if (force === 'lease') argv.push('--force-with-lease');
    else if (force === 'force') argv.push('--force');
    argv.push(remote, fullyQualifyBranch(branch));
    await spawnGit(argv, gitSpawnCtx(dir, ctx));
    pushed.push(remote);
  }
  return { branch, pushed };
});

// Not one of the five spawn-based network actions (deliberately just
// fetch/fetch-all/fetch-into-local/pull/push-branch) — pushTag runs via
// execGit like everything else outside that list, and has
// no per-branch resolution tier to mirror (git has none for tags): it
// defaults to 'origin' when the caller doesn't pick a remote, full stop.
defineAction<{ tagName: string; remotes?: string[] }>('pushTag', async (dir, params, ctx) => {
  const { tagName, remotes } = args(params);
  assertSafePositionalArg(tagName, 'tag');
  let targets = Array.isArray(remotes) && remotes.length ? remotes : null;
  if (!targets) {
    const allRemotes = await git.remoteList(dir);
    if (!allRemotes.length) throw new Error('This repository has no remote to push the tag to');
    const origin = allRemotes.find(r => r.name === 'origin');
    targets = [origin ? origin.name : allRemotes[0].name];
  }
  const pushed: string[] = [];
  for (const remote of targets) {
    assertSafePositionalArg(remote, 'remote');
    await execGit(['push', remote, fullyQualifyTag(tagName)], gitCtx(dir, ctx));
    pushed.push(remote);
  }
  return { tagName, pushed };
});

defineAction<{ name: string; deleteOnRemotes?: string[] }>('deleteTag', async (dir, params, ctx) => {
  const { name, deleteOnRemotes } = args(params);
  assertSafePositionalArg(name, 'tag');
  if (!(await git.tagExists(dir, name))) throw new Error(`Tag '${name}' does not exist`);
  await execGit(['tag', '-d', name], gitCtx(dir, ctx));
  const deletedOnRemotes: string[] = [];
  for (const remote of deleteOnRemotes || []) {
    assertSafePositionalArg(remote, 'remote');
    await execGit(['push', remote, '--delete', fullyQualifyTag(name)], gitCtx(dir, ctx));
    deletedOnRemotes.push(remote);
  }
  return { name, deletedOnRemotes };
});

defineAction<{ remote: string; prune?: boolean; pruneTags?: boolean }>('fetchRemote', async (dir, params, ctx) => {
  const { remote, prune = false, pruneTags = false } = args(params);
  assertSafePositionalArg(remote, 'remote');
  const argv = ['fetch', remote, '--progress'];
  if (prune) argv.push('--prune');
  if (pruneTags) argv.push('--prune-tags');
  await spawnGit(argv, gitSpawnCtx(dir, ctx));
  return { remote };
});

defineAction<{ prune?: boolean; pruneTags?: boolean }>('fetchAllRemotes', async (dir, params, ctx) => {
  const { prune = false, pruneTags = false } = args(params);
  const argv = ['fetch', '--all', '--progress'];
  if (prune) argv.push('--prune');
  if (pruneTags) argv.push('--prune-tags');
  await spawnGit(argv, gitSpawnCtx(dir, ctx));
  return {};
});

defineAction<{ remote: string; shortName: string; localName: string; forceFetch?: boolean }>('fetchIntoLocalBranch', async (dir, params, ctx) => {
  const { remote, shortName, localName, forceFetch = false } = args(params);
  assertSafePositionalArg(remote, 'remote');
  assertSafePositionalArg(shortName, 'branch');
  await assertValidNewRefName(localName, gitCtx(dir, ctx));
  const refspec = `${shortName}:${localName}`;
  const argv = forceFetch ? ['fetch', '--force', remote, refspec, '--progress'] : ['fetch', remote, refspec, '--progress'];
  await spawnGit(argv, gitSpawnCtx(dir, ctx));
  return { remote, shortName, localName };
});

defineAction<{ remote: string; shortName: string; noFastForward?: boolean; squash?: boolean }>('pullBranch', async (dir, params, ctx) => {
  const { remote, shortName, noFastForward = false, squash = false } = args(params);
  assertSafePositionalArg(remote, 'remote');
  assertSafePositionalArg(shortName, 'branch');
  await spawnGit(['fetch', remote, shortName, '--progress'], gitSpawnCtx(dir, ctx));
  const argv = ['merge'];
  if (noFastForward && !squash) argv.push('--no-ff'); // see the same note in `merge` above
  if (squash) argv.push('--squash');
  argv.push('FETCH_HEAD');
  await execGit(argv, gitCtx(dir, ctx));
  return { remote, shortName };
});

// `git pull` of the checked-out branch from its upstream, as in a terminal:
// the user's own pull.rebase / pull.ff settings decide how the two meet.
// `expectedBranch` is the branch the History showed: a checkout made
// meanwhile (agents work in these folders too) stops the pull.
defineAction<{ expectedBranch?: unknown }>('pullCurrentBranch', async (dir, params, ctx) => {
  const { expectedBranch } = args(params);
  const now = await currentBranch(dir, ctx);
  if (!now || now === 'HEAD') throw new Error('Nothing was pulled: HEAD is detached. Check out a branch to pull it.');
  if (typeof expectedBranch === 'string' && expectedBranch && now !== expectedBranch) {
    throw new Error(`Nothing was pulled: the checked-out branch is now '${now}'. Check the branch above and pull again.`);
  }
  let upstream: string;
  try {
    upstream = (await execGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], gitCtx(dir, ctx))).trim();
  } catch {
    throw new Error(`Nothing was pulled: '${now}' has no upstream branch.`);
  }
  await spawnGit(['pull', '--progress'], gitSpawnCtx(dir, ctx));
  return { branch: now, upstream };
});

defineAction<{ ref: string; refType: RefType; remote?: string; absPath?: unknown; format?: unknown }>('createArchive', async (dir, params, ctx) => {
  const { ref, refType, remote, absPath, format } = args(params);
  const qualified = qualifyRef({ ref, refType, remote });
  if (typeof absPath !== 'string' || !absPath || !path.isAbsolute(absPath)) throw new Error('An absolute output path is required');
  if (format !== 'zip' && format !== 'tar') throw new Error(`Unsupported archive format '${format}'`);
  await execGit(['archive', `--format=${format}`, '-o', git.toGitPath(absPath), qualified], gitCtx(dir, ctx));
  return { absPath, format };
});

defineAction<{ commit: string; relPath: string }>('resetFileToRevision', async (dir, params, ctx) => {
  const { commit, relPath } = args(params);
  assertSafePositionalArg(commit, 'hash');
  const { relative } = git.safeRelativePath(dir, relPath);
  await execGit(['checkout', commit, '--', git.toGitPath(relative)], gitCtx(dir, ctx));
  return { commit, path: relative };
});

// Commits what is staged, and nothing else, on whatever is checked out.
// `expectedBranch` is what the dialog showed ('HEAD' when detached): agents
// work in these folders too, so a checkout made meanwhile stops the commit.
defineAction<{ message?: unknown; expectedBranch?: string }>('commitStaged', async (dir, params, ctx) => {
  const { message, expectedBranch } = args(params);
  if (typeof message !== 'string' || !message.trim()) throw new Error('A commit message is required');
  if (message.includes('\0')) throw new Error('The commit message must not contain a NUL byte');
  if (message.length > MAX_COMMIT_MESSAGE_LENGTH) throw new Error('The commit message is too long');
  if (expectedBranch) {
    const now = await currentBranch(dir, ctx);
    if (now && now !== expectedBranch) {
      throw new Error(`Nothing was committed: ${now === 'HEAD' ? 'HEAD is now detached' : `the checked-out branch is now '${now}'`}. Check the branch above and commit again.`);
    }
  }
  if (!(await hasStagedChanges(dir, ctx))) throw new Error('Nothing is staged to commit');
  await commitFromStdin(message, gitCtx(dir, ctx));
  const hash = (await execGit(['rev-parse', 'HEAD'], gitCtx(dir, ctx))).trim();
  const branch = await currentBranch(dir, ctx);
  return { hash, branch: branch === 'HEAD' ? null : branch };
});

defineAction<{ name: string; url?: unknown }>('addRemote', async (dir, params, ctx) => {
  const { name, url } = args(params);
  assertSafePositionalArg(name, 'remote');
  if (typeof url !== 'string' || !url || !REMOTE_URL_RE.test(url)) throw new Error(`'${url}' is not a recognized remote URL`);
  await execGit(['remote', 'add', name, url], gitCtx(dir, ctx));
  return { name, url };
});

defineAction<{ oldName: string; newName?: string; url?: string }>('editRemote', async (dir, params, ctx) => {
  const { oldName, newName, url } = args(params);
  assertSafePositionalArg(oldName, 'remote');
  let finalName = oldName;
  if (newName && newName !== oldName) {
    assertSafePositionalArg(newName, 'remote');
    await execGit(['remote', 'rename', oldName, newName], gitCtx(dir, ctx));
    finalName = newName;
  }
  if (url) {
    if (!REMOTE_URL_RE.test(url)) throw new Error(`'${url}' is not a recognized remote URL`);
    await execGit(['remote', 'set-url', finalName, url], gitCtx(dir, ctx));
  }
  return { name: finalName, url: url || null };
});

defineAction<{ name: string }>('deleteRemote', async (dir, params, ctx) => {
  const { name } = args(params);
  assertSafePositionalArg(name, 'remote');
  await execGit(['remote', 'remove', name], gitCtx(dir, ctx));
  return { name };
});

defineAction<{ global?: boolean; name?: string | null; email?: string | null }>('setUserDetails', async (dir, params, ctx) => {
  const { global = false, name, email } = args(params);
  const scope = global ? ['--global'] : [];
  const result: { name?: string | null; email?: string | null } = {};
  if (name === null) {
    try { await execGit(['config', ...scope, '--unset', 'user.name'], gitCtx(dir, ctx)); } catch { /* was already unset */ }
    result.name = null;
  } else if (typeof name === 'string' && name.trim()) {
    await execGit(['config', ...scope, 'user.name', name], gitCtx(dir, ctx));
    result.name = name;
  }
  if (email === null) {
    try { await execGit(['config', ...scope, '--unset', 'user.email'], gitCtx(dir, ctx)); } catch { /* was already unset */ }
    result.email = null;
  } else if (typeof email === 'string' && email.trim()) {
    await execGit(['config', ...scope, 'user.email', email], gitCtx(dir, ctx));
    result.email = email;
  }
  return result;
});
