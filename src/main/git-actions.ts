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
// both, and every child process this file spawns ends with it, so an abort
// actually kills whatever's running rather than abandoning the promise: the
// network actions and the commit with all they started (git-stop.ts).
// `ctx.onProgress` is only meaningful for the six network actions
// (fetchRemote, fetchAllRemotes, fetchIntoLocalBranch, pullBranch,
// pullCurrentBranch, pushBranch), which alone run via spawn with their lines streamed instead of
// execFile — everything else is a quick local operation.
//
// GIT_TERMINAL_PROMPT is always '0': Axiboard never prompts for
// credentials, it relies on the user's own credential helper/SSH agent. A
// fetch/push/pull that would need one simply fails fast with git's own
// stderr, surfaced as this action's error like any other failure.

import cp from 'child_process'; // not destructured: tests stub cp.execFile/cp.spawn directly

// Here git is started; the actions are in git-actions-branches.ts, git-actions-commits.ts, git-actions-stash.ts and
// git-actions-remotes.ts, the check of their arguments in git-actions-refs.ts.

import { maybe } from '../common/maybe';
import { heardLines } from './heard-lines';
import { bothOutputs, inOrder, lastLines, linesTold } from './git-said';
import { startStoppable } from './git-stop';
import { gitCtx, useRunners } from './git-actions-run';
import type { ActionContext, ActionDefinition, GitCommandOptions, GitSpawnOptions } from './git-actions-run';
import { branchActions } from './git-actions-branches';
import { commitActions } from './git-actions-commits';
import { remoteActions } from './git-actions-remotes';
import { stashActions } from './git-actions-stash';

/** The staged changes as commit-message.ts reads them. */
export interface StagedChangesRecords {
  nameStatus: string;
  numstat: string;
  diff: string;
}

const MAX_BUFFER = 4 * 1024 * 1024;
// LC_ALL=C: git answers in English whatever the user's language, as git.js
// asks for its own commands. deleteBranch and deleteRemoteBranch read those
// answers (NOT_FULLY_MERGED_RE, REMOTE_REF_GONE_RE): an Italian git says
// "il riferimento remoto non esiste" for "remote ref does not exist".
const GIT_ENV: Record<string, string> = { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' };

/** Run one git subprocess to completion, argv-array only, no shell. */
function execGit(args: string[], { cwd, signal }: GitCommandOptions = {}): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    cp.execFile(
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, as everywhere in the app
      'git',
      args,
      {
        cwd,
        maxBuffer: MAX_BUFFER,
        signal,
        env: { ...process.env, ...GIT_ENV },
      },
      (err, stdout, stderr) => {
        if (err) {
          // A merge that conflicts says so on standard output alone. Of a git that did not end by itself (stopped, or with
          // too much to answer), what it wrote is no reason.
          const said = typeof err.code === 'number' ? lastLines(stdout) : '';
          const message = (stderr || said || err.message || '').trim() || `git ${args[0]} failed`;
          reject(Object.assign(new Error(message), { stderr: stderr || '' }));
          return;
        }
        resolve(stdout);
      },
    );
  });
}

/**
 * Like execGit, but via spawn with the lines of both outputs streamed to
 * onProgress — git writes its fetch/push/pull progress meter to stderr with
 * \r-terminated lines, and a pre-push hook may write to stdout. A failure says
 * the last lines of both, as they came. Used only by the network actions.
 */
function spawnGit(args: string[], { cwd, signal, onProgress }: GitSpawnOptions = {}): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void): void => {
      if (!settled) {
        settled = true;
        fn();
      }
    };
    // What spawn throws rejects the promise, as whatever else this throws.
    const { child, unstop } = startStoppable({ args, cwd, env: GIT_ENV, signal });
    let stdoutBuf = '';
    const said = bothOutputs();
    const told = { stdout: linesTold(onProgress), stderr: linesTold(onProgress) };
    // A spawn that fails for want of file descriptors gives no pipes, and says so in 'error'.
    maybe(child.stdout)?.on('data', (chunk: Buffer | string) => {
      stdoutBuf += String(chunk);
      said.add('stdout', chunk);
      told.stdout.hear(chunk);
    });
    maybe(child.stderr)?.on('data', (chunk: Buffer | string) => {
      const text = chunk.toString('utf8');
      said.add('stderr', text);
      told.stderr.hear(text);
    });
    child.on('error', (err) => settle(() => reject(err)));
    child.on('close', (code) =>
      settle(() => {
        unstop();
        told.stdout.end();
        told.stderr.end();
        if (code === 0) {
          resolve(stdoutBuf);
          return;
        }
        reject(new Error(said.lines() || `git ${args[0]} failed with code ${code}`));
      }),
    );
  });
}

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
  const [nameStatus, numstat, diff] = await Promise.all([read(['--name-status', '-z']), read(['--numstat', '-z']), read(['--unified=0']).catch(() => '')]);
  return { nameStatus, numstat, diff };
}

// --- Commit ----------------------------------------------------------------

// How much of what git and its hooks wrote an error keeps: the start, which often says why a check failed, and the end.
const COMMIT_OUTPUT_HEAD = 4000;
const COMMIT_OUTPUT_TAIL = 12_000;
// How long after git itself exits to wait for its output to close: a hook
// that left a process running in the background keeps the pipe open.
const COMMIT_DRAIN_MS = 1000;

const linesIn = (text: string): number => text.split('\n').length - 1;

/** The whole lines of the start and of the end, and between them how many are not there; `lines` are all there were. */
function withGap(head: string, tail: string, lines: number): string {
  const whole = head.slice(0, head.lastIndexOf('\n') + 1);
  const last = tail.slice(tail.indexOf('\n') + 1);
  const left = lines - linesIn(whole) - linesIn(last);
  const gap = left ? `… ${left} lines left out …` : '… part of a long line left out …';
  const first = whole || head.concat('\n');
  return `${first}${gap}\n${last}`;
}

/** What a commit writes: all of it, or its first and its last lines. */
function keptOutput(): { add: (chunk: Buffer | string) => void; text: () => string } {
  let head = '';
  let tail = '';
  let lines = 0;
  let cut = false;
  return {
    add: (chunk) => {
      const text = String(chunk);
      const room = COMMIT_OUTPUT_HEAD - head.length;
      head += text.slice(0, room);
      tail += text.slice(room);
      lines += linesIn(text);
      cut ||= tail.length > COMMIT_OUTPUT_TAIL;
      tail = tail.slice(-COMMIT_OUTPUT_TAIL);
    },
    text: () => (cut ? withGap(head, tail, lines) : head + tail),
  };
}

/**
 * `git commit -F -`: the message goes in on stdin, so none of it is ever an
 * argument or read by a shell. Hooks run as they would from a terminal, so
 * only git's messages are asked for in English (LC_MESSAGES), not the whole
 * locale: nothing here reads git's wording, and a hook under LC_ALL=C could
 * choke on non-ASCII text.
 */
function commitFromStdin(message: string, { cwd, signal, onProgress }: GitSpawnOptions = {}): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    // Its hooks end with it.
    const { child, unstop } = startStoppable({ args: ['commit', '-F', '-'], cwd, env: { GIT_TERMINAL_PROMPT: '0', LC_MESSAGES: 'C' }, signal });
    const said = keptOutput();
    const add = inOrder(said.add);
    let settled = false;
    let drain: NodeJS.Timeout | undefined;
    // Done or stopped, let go of the output: a hook may still hold it open.
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      unstop();
      clearTimeout(drain);
      maybe(child.stdout)?.destroy();
      maybe(child.stderr)?.destroy();
      fn();
    };
    const finish = (code: number | null): void =>
      settle(() => {
        if (code === 0) {
          resolve();
          return;
        }
        // Hooks write to stderr; "nothing to commit" and the like go to stdout.
        reject(new Error(said.text().trim() || `git commit failed with code ${code}`));
      });
    const heard = heardLines(onProgress);
    maybe(child.stdout)?.on('data', (chunk: Buffer | string) => {
      add('stdout', chunk);
      heard(chunk);
    });
    maybe(child.stderr)?.on('data', (chunk: Buffer | string) => {
      add('stderr', chunk);
      heard(chunk);
    });
    child.on('error', (err) => settle(() => reject(err)));
    child.on('close', finish);
    child.on('exit', (code) => {
      drain = setTimeout(() => finish(code), COMMIT_DRAIN_MS);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(message);
  });
}

useRunners({ execGit, spawnGit, commitFromStdin });

// --- Action table ----------------------------------------------------------

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export const ACTIONS: Record<string, ActionDefinition> = { ...branchActions, ...commitActions, ...stashActions, ...remoteActions };

/** @public The tests read these from here, by a path knip does not follow. */
export { assertSafePositionalArg, fullyQualifyBranch, fullyQualifyRemoteBranch, fullyQualifyTag, qualifyRef } from './git-actions-refs';
export type { ActionContext } from './git-actions-run';
