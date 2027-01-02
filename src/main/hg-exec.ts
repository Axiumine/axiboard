// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-exec.ts — how Axiboard starts hg, the user's own Mercurial (hg.ts).
//
// As git-exec.ts: an argv array and no shell. HGPLAIN turns off the user's aliases, default options and
// translations, so the output is the one the app parses; the user's name, paths and extensions still apply.
// No command waits for an answer (--noninteractive) or opens a merge tool: a conflict stays in the files.

import cp from 'child_process';
import { findBinary } from './find-binary';
import { lastLines } from './git-said';

/** The room hg's answer gets in memory. */
const MAX_BUFFER = 16 * 1024 * 1024;
/** How long a command that only reads may run. */
const HG_READ_TIMEOUT_MS = 5 * 60_000;
const HG_MISSING = 'Mercurial (hg) is not installed, or not on PATH';

/** Options every call starts with. */
const HG_GLOBAL: readonly string[] = ['--noninteractive', '--color=never', '--pager=never', '--config=ui.merge=internal:merge'];

/** An error from an hg command: hg's own words are the message, its exit code the code. */
export interface HgError extends Error {
  code?: string | number | null;
  stderr?: string;
  stdout?: string;
}

export interface HgOptions {
  /** Exit codes that are an answer, not a failure (hg says "nothing to do" with 1). */
  allowExitCodes?: readonly number[];
  /** Text given on standard input. */
  input?: string;
  signal?: AbortSignal;
  onProgress?: (text: string) => void;
  /** A time limit in ms; 0 for none. */
  timeoutMs?: number;
  /** It runs the user's hooks: its error says what they wrote on standard output too. */
  hooked?: boolean;
  /** Give back the bytes' text untouched; by default the answer is trimmed. */
  raw?: boolean;
}

function hgEnv(): NodeJS.ProcessEnv {
  return { ...process.env, HGPLAIN: '1', HGENCODING: 'utf-8' };
}

function hgFailure(args: readonly string[], failure: cp.ExecFileException, { stdout, stderr, hooked }: { stdout: string; stderr: string; hooked: boolean }): HgError {
  const name = args.find((arg) => !arg.startsWith('-')) ?? '';
  // Some of hg's answers go to standard output ("nothing changed"); a command that was stopped says nothing.
  const own = (stderr || stdout || failure.message).trim().replace(/^abort: /, '');
  // A hook's words stay on standard output, beside hg's "abort" on standard error: their end goes first.
  const hooks = hooked && stderr ? lastLines(stdout) : '';
  const said = [hooks, own].filter(Boolean).join('\n');
  const error: HgError = new Error(said || `hg ${name} failed`);
  error.code = failure.code ?? null;
  error.stderr = stderr;
  error.stdout = stdout;
  return error;
}

/** Run hg in `cwd` and give its standard output. */
function runHg(args: readonly string[], cwd: string | undefined, options: HgOptions = {}): Promise<string> {
  const { allowExitCodes = [], input, signal, onProgress, timeoutMs = 0, raw = false, hooked = false } = options;
  const binary = findBinary(process.platform === 'win32' ? 'hg.exe' : 'hg');
  if (!binary) return Promise.reject(Object.assign(new Error(HG_MISSING), { code: 'hg-missing' }));
  return new Promise((resolve, reject) => {
    const settings = { cwd, env: hgEnv(), maxBuffer: MAX_BUFFER, timeout: timeoutMs, ...(signal && { signal }) };
    const child = cp.execFile(binary, [...HG_GLOBAL, ...args], settings, (err, stdout, stderr) => {
      const code = err ? (err.code ?? null) : 0;
      if (!err || (typeof code === 'number' && allowExitCodes.includes(code))) resolve(raw ? stdout : stdout.trim());
      else reject(hgFailure(args, err, { stdout, stderr, hooked }));
    }) as cp.ChildProcess | undefined;
    if (onProgress) child?.stderr?.on('data', (chunk: Buffer | string) => onProgress(String(chunk)));
    child?.stdin?.end(input);
  });
}

/** A read, with a time limit: one that hangs on a dead mount or a lock does not keep the tab spinning. */
function readHg(args: readonly string[], cwd: string, options: HgOptions = {}): Promise<string> {
  return runHg(args, cwd, { timeoutMs: HG_READ_TIMEOUT_MS, ...options });
}

/** A value of the page that goes to hg as an argument must not read as an option. */
function assertHgArg(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value || value.startsWith('-') || value.includes('\0') || value.includes('\n')) {
    throw new Error(`Invalid ${what}`);
  }
  return value;
}

/** A name as a literal string inside a revset: bookmark(), branch(), tag(). */
function revsetName(name: string): string {
  return `"literal:${name.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

export { runHg, readHg, assertHgArg, revsetName, HG_MISSING };
