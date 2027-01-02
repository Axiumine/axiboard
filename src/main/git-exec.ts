// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-exec.ts — how Axiboard starts git for its own commands (git.ts).
//
// Every call goes through execFile with an argv array and no shell, so a path
// or branch name can never be read as shell syntax. Errors carry git's stderr
// as their message.
//
// A command that only reads the repository on this computer gets a time
// limit. A read ends when git has read what it was asked, and that can be
// minutes on a long history or a huge tree (log --follow, a status of a
// checkout never read before, a big diff), so the reads that can take long
// get five minutes and the quick ones a minute. A read still running then
// waits for a dead network mount or a lock, and would keep the Git tab
// spinning and leave one process behind per refresh. The child is killed and
// the error says that git did not answer in time. Every other command has no
// limit: those that run hooks (worktree add, commit, merge, rebase), talk to a
// remote (fetch, pull, push, clone) or copy a whole tree (worktree add and
// remove) take as long as they take.

import cp from 'child_process';
import { codeOf } from '../common/unknown-values';
import { bothOutputs } from './git-said';
import type { Output } from './git-said';

/** The room git's answer gets in memory. */
const MAX_BUFFER = 4 * 1024 * 1024;
/** The room `git status` gets for a checkout with a long list of untracked files. */
const STATUS_MAX_BUFFER = 16 * 1024 * 1024;
/** How long a quick read may run. */
export const GIT_READ_TIMEOUT_MS = 60_000;
/** How long a read that goes through a history or a tree may run. */
export const GIT_LONG_READ_TIMEOUT_MS = 5 * 60_000;
/** The code of the error a command that did not answer in time rejects with. */
export const TIMEOUT_CODE = 'ETIMEDOUT';

/** An error from a git command: git's stderr is the message. */
interface GitError extends Error {
  code?: string | number | null;
  stderr?: string;
  stdout?: string;
}

// Every git call: never hang on a credential prompt, never take the index
// lock just to refresh stat data (a status here must not collide with the
// user's own git add), and messages in English, since some errors are
// recognised by their text.
function gitEnv(): NodeJS.ProcessEnv {
  return { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' };
}

// What comes before the command's name: `-c name=value`, `-C folder` and the
// flags that change nothing about what the command does.
const GLOBAL_FLAGS = new Set(['--no-optional-locks', '--literal-pathspecs']);

function commandOf(args: readonly string[]): { name: string; rest: string[] } {
  const rest = [...args];
  for (;;) {
    const name = rest.shift();
    if (name === '-c' || name === '-C') rest.shift();
    else if (name === undefined || !GLOBAL_FLAGS.has(name)) return { name: name ?? '', rest };
  }
}

// The commands that only read, whatever follows them. A name that is not
// here has no time limit: the unknown is never killed.
const READ_COMMANDS = new Set(['--version', 'rev-parse', 'rev-list', 'log', 'show', 'diff', 'status', 'blame', 'for-each-ref', 'ls-files', 'cat-file', 'check-ignore', 'check-ref-format']);
// Of those, the reads that go through a history or a tree and can take minutes on a large one.
const LONG_READ_COMMANDS = new Set(['log', 'status', 'ls-files', 'diff', 'show', 'blame', 'cat-file']);
// The commands that read or write by what follows them.
const READ_BY_ARGUMENTS = new Map<string, (rest: string[]) => boolean>([
  ['worktree', (rest) => rest[0] === 'list'],
  ['stash', (rest) => rest[0] === 'list'],
  ['remote', (rest) => rest.every((arg) => arg === '-v')],
  ['config', (rest) => rest.some((arg) => arg === '--get' || arg === '--get-regexp' || arg === '--list')],
  ['symbolic-ref', (rest) => rest.includes('--short')],
]);

/** Whether this command only reads the repository on this computer, and so may be given a time limit. */
export function readsLocally(args: readonly string[]): boolean {
  const { name, rest } = commandOf(args);
  return READ_COMMANDS.has(name) || (READ_BY_ARGUMENTS.get(name)?.(rest) ?? false);
}

/** How long a read may run: five minutes for the ones that go through a history or a tree, else a minute. */
function readLimitOf(args: readonly string[]): number {
  return LONG_READ_COMMANDS.has(commandOf(args).name) ? GIT_LONG_READ_TIMEOUT_MS : GIT_READ_TIMEOUT_MS;
}

/** Whether an error says that git did not answer in time. */
export function didNotAnswer(err: unknown): boolean {
  return codeOf(err) === TIMEOUT_CODE;
}

function timeoutError(args: readonly string[], ms: number): GitError {
  const error: GitError = new Error(`git ${commandOf(args).name} did not answer within ${Math.max(1, Math.round(ms / 1000))} s`);
  error.code = TIMEOUT_CODE;
  return error;
}

type Done = (err: cp.ExecFileException | null, stdout: string, stderr: string) => void;

interface ExecOptions {
  /** The room git's answer gets, in bytes. */
  maxBuffer?: number;
  /** The time limit of a command that only reads, in ms; by default the one of its command. */
  readTimeoutMs?: number;
  /** What git reads on its standard input. */
  input?: string | Buffer;
  /** How git's answer is read; latin1 keeps each byte as a character. */
  encoding?: 'latin1';
  /** What its environment has besides, or in place of, the app's. */
  env?: NodeJS.ProcessEnv;
  /** Hears both outputs as their pieces come, in that order. */
  onOutput?: (from: Output, chunk: Buffer | string) => void;
}

/** `onOutput` hears both outputs of the child as their pieces come. */
function hearOutput(child: cp.ChildProcess | undefined, onOutput: ExecOptions['onOutput']): void {
  if (!onOutput) return;
  child?.stdout?.on('data', (chunk: Buffer | string) => onOutput('stdout', chunk));
  child?.stderr?.on('data', (chunk: Buffer | string) => onOutput('stderr', chunk));
}

/** Gives the child its input, and then the end of it. */
function feed(child: cp.ChildProcess | undefined, input: ExecOptions['input']): void {
  // A git that ends before it has read its input says why through `done`, not here.
  if (input !== undefined) child?.stdin?.on('error', () => {});
  // No git waits for what nobody will type: a hook that reads its input gets the end of it.
  child?.stdin?.end(input);
}

/** Starts git with `args`, and gives it its input. */
function startGit(args: string[], cwd: string | undefined, { maxBuffer = MAX_BUFFER, input, env, encoding, onOutput }: ExecOptions, done: Done): cp.ChildProcess | undefined {
  // A stand-in for execFile (a test's) may give no child.
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, as everywhere in the app
  const child = cp.execFile('git', args, { cwd, maxBuffer, env: { ...gitEnv(), ...env }, ...(encoding && { encoding }) }, done) as cp.ChildProcess | undefined;
  hearOutput(child, onOutput);
  feed(child, input);
  return child;
}

/** Run git; `done` hears how it ended, once, and for a command that only reads, at the latest when the time limit is over. */
export function execGit(args: string[], cwd: string | undefined, done: Done, options: ExecOptions = {}): void {
  const { readTimeoutMs } = options;
  const wait: { heard: boolean; timer: NodeJS.Timeout | undefined } = { heard: false, timer: undefined };
  const hear: Done = (err, stdout, stderr) => {
    if (wait.heard) return;
    wait.heard = true;
    clearTimeout(wait.timer);
    done(err, stdout, stderr);
  };
  const child = startGit(args, cwd, options, hear);
  if (wait.heard || !readsLocally(args)) return;
  const limit = readTimeoutMs ?? readLimitOf(args);
  wait.timer = setTimeout(() => {
    child?.kill();
    hear(timeoutError(args, limit), '', '');
  }, limit);
  wait.timer.unref();
}

/** What a git command that failed rejects with: git's own words, and its exit code and error output. */
function gitError(args: string[], err: cp.ExecFileException, stderr: string): GitError {
  const error: GitError = new Error((stderr || err.message).trim() || `git ${args[0]} failed`);
  if (err.code !== undefined) error.code = err.code;
  error.stderr = stderr || '';
  return error;
}

function run(args: string[], cwd?: string, options?: ExecOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    execGit(
      args,
      cwd,
      (err, stdout, stderr) => {
        if (err) {
          reject(gitError(args, err, stderr));
          return;
        }
        resolve(stdout.trim());
      },
      options,
    );
  });
}

/** A git that runs the user's hooks: when it fails, the message is the end of both outputs, as they came. */
function runHooked(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const said = bothOutputs();
    execGit(
      args,
      cwd,
      (err, stdout, stderr) => {
        if (!err) {
          resolve(stdout.trim());
          return;
        }
        const error = gitError(args, err, stderr);
        // Of a git that did not end by itself, what it wrote is not why: the error says that.
        if (typeof err.code === 'number') error.message = said.lines() || error.message;
        reject(error);
      },
      { onOutput: said.add },
    );
  });
}

interface RawOptions extends Pick<ExecOptions, 'maxBuffer' | 'readTimeoutMs' | 'encoding'> {
  allowExitCodes?: (string | number)[];
}

/** Run git without trimming its output. Some machine-readable formats use NULs. */
function runRaw(args: string[], cwd: string | undefined, { allowExitCodes = [], ...options }: RawOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execGit(
      args,
      cwd,
      (err, stdout, stderr) => {
        if (!err || allowExitCodes.some((code) => code === err.code)) {
          resolve(stdout);
          return;
        }
        const error = gitError(args, err, stderr);
        error.stdout = stdout || '';
        reject(error);
      },
      options,
    );
  });
}

/** Run git and keep both streams: a few commands report on stderr even when they succeed. */
function runCapture(args: string[], cwd: string): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execGit(args, cwd, (err, stdout, stderr) => {
      if (err) {
        reject(gitError(args, err, stderr));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

/** Run git with `input` on its standard input: text goes as UTF-8, bytes as they are. */
function runWithInput(args: string[], cwd: string, input: string | Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, as everywhere in the app
    const child = cp.spawn('git', args, { cwd, env: gitEnv() });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }
      const error: GitError = new Error(stderr.trim() || `git ${args[0]} failed`);
      error.code = code;
      error.stderr = stderr;
      reject(error);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

/**
 * Run a read and hand `each` every NUL-terminated record it prints, keeping
 * none: for a list that may be too long to hold. Rejects when git fails or
 * does not answer within `timeoutMs`. As execGit, the limit is a timer here:
 * a git that ignores the signal, or hangs on a dead mount, is not waited for.
 */
function runEachRecord(args: string[], cwd: string, each: (record: string) => void, timeoutMs = GIT_READ_TIMEOUT_MS): Promise<void> {
  return new Promise((resolve, reject) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, as everywhere in the app
    const child = cp.spawn('git', args, { cwd, env: gitEnv() });
    let rest = '';
    let stderr = '';
    let heard = false;
    const hear = (error: Error | null): void => {
      if (heard) return;
      heard = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => {
      // A read holds no lock: it can be ended with what it cannot ignore.
      child.kill('SIGKILL');
      hear(timeoutError(args, timeoutMs));
    }, timeoutMs);
    timer.unref();
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (heard) return;
      const records = (rest + chunk).split('\0');
      rest = String(records.pop());
      records.forEach(each);
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', hear);
    child.on('close', (code) => {
      hear(code === 0 ? null : new Error(stderr.trim() || `git ${commandOf(args).name} failed`));
    });
  });
}

/** A run of git that gives `git status` its text: run, runRaw, or what a test puts in their place. */
type StatusReader = (args: string[], cwd: string, options: { maxBuffer: number }) => Promise<string>;

/** What `readStatusList` read: the status, and whether it names every untracked file (else each untracked folder is one entry). */
interface StatusList {
  text: string;
  whole: boolean;
}

/**
 * `git status` with the untracked files one by one. A checkout with a huge
 * untracked tree gives a list longer than the buffer holds: the same status
 * then shows each untracked folder as one entry, so the tab still works.
 * `whole` says which of the two it is: an entry that is a folder stands for
 * files the list does not name, ignored ones among them.
 */
async function readStatusList(read: StatusReader, args: string[], cwd: string): Promise<StatusList> {
  const options = { maxBuffer: STATUS_MAX_BUFFER };
  try {
    return { text: await read(args, cwd, options), whole: true };
  } catch (err) {
    if (codeOf(err) !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw err;
    return {
      text: await read(
        args.map((arg) => (arg === '--untracked-files=all' ? '--untracked-files=normal' : arg)),
        cwd,
        options,
      ),
      whole: false,
    };
  }
}

/** The text of `readStatusList`. */
async function readStatus(read: StatusReader, args: string[], cwd: string): Promise<string> {
  return (await readStatusList(read, args, cwd)).text;
}

export { run, runHooked, runRaw, runCapture, runWithInput, runEachRecord, readStatus, readStatusList, gitEnv };
export type { GitError, StatusReader };
