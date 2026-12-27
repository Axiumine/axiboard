// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// glab.ts — running the GitLab CLI for GitLab's views.
//
// The app keeps no GitLab credentials: `glab` already holds the user's login
// (gitlab.com and self-managed hosts alike, in the system keychain or in
// ~/.config/glab-cli), so every read and every change is a `glab api` call.
// A glab installed on the computer comes first; without one the tab runs the
// glab the app carries (resources/bin, scripts/after-pack-glab.js), which
// reads the same login.
//
// glab runs outside any repository (its cwd is the temporary folder) and is
// always told the host and the project: it never reads the local checkout and
// never asks which of several remotes it should use. Its prompts, update
// check, telemetry and colours are off. GLAB_CONFIG_DIR is left alone, so the
// login is the one the user's terminal has.

import cp from 'child_process';
import type { ChildProcessWithoutNullStreams } from 'child_process';
import fs from 'fs';
import os from 'os';
import { findBinary, pathWithHomebrew } from '../find-binary';
import { locateCli } from '../locate-cli';
import type { CliLocation } from '../locate-cli';
import { buildPtyEnv } from '../pty-env';
import { fieldOf, fieldsIn, isObject } from '../../common/unknown-values';
import { narrowed } from '../../common/narrow';

/** Which glab ran: its path and where it came from (locateGlab). */
export type GlabLocation = CliLocation;

export interface GlabRunOptions {
  input?: string | null;
  timeoutMs?: number;
  env?: Record<string, string>;
  /** Keep what glab wrote to stdout as bytes too (GlabResult.data): a log or an archive is not text. */
  binary?: boolean;
}

/** What a glab run gives back whatever the exit code. */
export interface GlabResult {
  stdout: string;
  stderr: string;
  code: number | null;
  glab?: GlabLocation | null;
  /** With the `binary` option, what glab wrote to stdout, byte for byte; `stdout` is then empty after a success. */
  data?: Buffer;
}

/** The runner of glab commands (defaultRunGlab, or a test's fake glab through init()). */
export type RunGlab = (args: string[], opts?: GlabRunOptions) => Promise<GlabResult>;

export type GlabErrorCode = 'glab-missing' | 'glab-auth' | 'forbidden' | 'not-found' | 'rate-limited' | 'network' | 'glab-failed';

/** An error result, in words the view can show as they are. */
export interface ErrorShape {
  ok?: false;
  error: string;
  code: string;
}

/** What glabFailure and thrownFailure give back: an error with one of glab's own codes. */
export interface GlabError extends ErrorShape {
  code: GlabErrorCode;
}

export interface LocateGlabOptions {
  override?: string;
  finder?: (name: string) => string | null;
  resourcesPath?: string;
  exists?: (p: string) => boolean;
  platform?: string;
}

export interface InitContext {
  runGlab?: RunGlab;
  findBinary?: (name: string) => string | null;
}

export const READ_TIMEOUT_MS = 30_000;
export const ACTION_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

export const GLAB_MISSING = 'The GitLab CLI (glab) is needed to show GitLab here. Install it with "brew install glab", then sign in with "glab auth login".';

let run: RunGlab = defaultRunGlab;
let find: (name: string) => string | null = findBinary;

/**
 * Replace the runner and the finder of programs (tests); with nothing, put the real ones back.
 * @public the seam of the tests, which load this module by a computed path
 */
export function init(ctx: InitContext = {}): void {
  run = ctx.runGlab || defaultRunGlab;
  find = ctx.findBinary || findBinary;
}

/** Run glab with `args`, through the runner set up by init(). */
export function runGlab(args: string[], opts?: GlabRunOptions): Promise<GlabResult> {
  return run(args, opts);
}

/** The environment glab runs in: the user's own, with no prompt, update check, telemetry or colour. */
export function glabEnv(source: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> {
  return {
    ...buildPtyEnv(source),
    PATH: pathWithHomebrew(source.PATH || ''),
    GLAB_NO_PROMPT: '1',
    GLAB_CHECK_UPDATE: 'false',
    GLAB_SEND_TELEMETRY: 'false',
    GLAB_SHOW_WHATS_NEW: 'false',
    GLAB_COLOR: 'never',
    NO_COLOR: '1',
    PAGER: 'cat',
    GLAB_PAGER: '',
  };
}

/** What locateGlab reads when it is not told otherwise: the environment, the finder in use, the app's resources. */
function locateDefaults(): Omit<Required<LocateGlabOptions>, 'override' | 'resourcesPath'> & { override: string | undefined; resourcesPath: string | undefined } {
  return {
    override: process.env.AXIBOARD_GLAB,
    finder: find,
    resourcesPath: (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath,
    exists: fs.existsSync,
    platform: process.platform,
  };
}

/**
 * The glab the tab runs, as { path, source }: AXIBOARD_GLAB when it names one,
 * then a glab installed on the computer (PATH, then Homebrew's folders), then
 * the one in the app (resources/bin). Null when there is none.
 */
export function locateGlab(options: LocateGlabOptions = {}): GlabLocation | null {
  const { override, finder, resourcesPath, exists, platform } = { ...locateDefaults(), ...options };
  return locateCli('glab', { override, finder, resourcesPath, exists, platform });
}

function missingError(): Error & { code: string } {
  return Object.assign(new Error(GLAB_MISSING), { code: 'glab-missing' });
}

/** Why glab could not be started: not found (glab-missing), or the error as it came. */
const isFailure = (err: unknown): err is Error => isObject(err) && typeof err.message === 'string';

function startFailure(err: unknown): Error {
  return fieldOf(err, 'code') === 'ENOENT' ? missingError() : narrowed(err, isFailure, 'an error of a start');
}

/** What the child's pipes collected, and the first thing that went wrong with it. */
interface Collected {
  out: Buffer[];
  errOut: Buffer[];
  size: number;
  failure: Error | null;
}

function collect(child: ChildProcessWithoutNullStreams, stop: (err: Error) => void): Collected {
  const got: Collected = { out: [], errOut: [], size: 0, failure: null };
  child.stdout.on('data', (chunk: Buffer) => {
    got.size += chunk.length;
    if (got.size > MAX_OUTPUT_BYTES) stop(new Error('glab answered with more data than the app reads'));
    else got.out.push(chunk);
  });
  child.stderr.on('data', (chunk: Buffer) => {
    if (got.errOut.length < 256) got.errOut.push(chunk);
  });
  return got;
}

/** What a finished run gives back: the text of both outputs, and with `binary` the bytes of stdout. */
function resultOf(got: Collected, code: number | null, glab: GlabLocation, binary: boolean): GlabResult {
  const out = Buffer.concat(got.out);
  const stderr = Buffer.concat(got.errOut).toString('utf8');
  if (!binary) return { stdout: out.toString('utf8'), stderr, code, glab };
  return { stdout: code === 0 ? '' : out.toString('utf8'), stderr, code, glab, data: out };
}

/**
 * Run glab with `args`, `input` on stdin; resolves to { stdout, stderr, code, glab }
 * whatever the exit code, `glab` being which one ran (locateGlab). With `binary`, stdout also comes as bytes (data).
 */
function defaultRunGlab(args: string[], { input = null, timeoutMs = READ_TIMEOUT_MS, env = {}, binary = false }: GlabRunOptions = {}): Promise<GlabResult> {
  const glab = locateGlab();
  if (!glab) return Promise.reject(missingError());
  return new Promise((resolve, reject) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = cp.spawn(glab.path, args, { cwd: os.tmpdir(), env: { ...glabEnv(), ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      reject(startFailure(err));
      return;
    }
    let failure: Error | null = null;
    const stop = (err: Error) => {
      failure ||= err;
      child.kill('SIGTERM');
    };
    const timer = setTimeout(() => stop(new Error(`glab did not answer within ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
    const got = collect(child, stop);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(startFailure(err));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (failure) {
        reject(failure);
        return;
      }
      resolve(resultOf(got, code, glab, binary));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input == null ? '' : input);
  });
}

/** glab's text for a person: no colour codes, no "glab:" prefix, one line per message. */
export function cleanGlabText(text?: string | null): string {
  return (
    (text || '')
      // eslint-disable-next-line no-control-regex -- the escape character that starts a colour code
      .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
      .split('\n')
      .map((line) => line.replace(/^\s*glab:\s*/, '').trim())
      // glab boxes an error that has no HTTP status under a title of its own
      .filter((line) => line !== '' && line !== 'ERROR')
      .join('\n')
  );
}

const NETWORK = /no such host|dial tcp|connection refused|connection reset|timed out|x509|certificate|tls:|network is unreachable|EAI_AGAIN/i;

/** Whether what glab said is that the site could not be reached, and nothing of the login. */
export const isNetworkFailure = (text: string): boolean => NETWORK.test(text);

/** The sentence that tells how to sign in, naming a bundled glab by its full path. */
function signIn(result: { glab?: GlabLocation | null }, host: string | undefined): string {
  const flag = host && host !== 'gitlab.com' ? ` --hostname ${host}` : '';
  const command = result.glab && result.glab.source === 'bundled' ? `"${result.glab.path}" auth login${flag}` : `glab auth login${flag}`;
  return `Sign in to GitLab: in a terminal, run ${command}, then try again.`;
}

/** What GitLab says when something "has already been taken", without its status code and its "Not Found", or null. */
function takenSaid(text: string): string | null {
  const line = text.split('\n').find((one) => one.includes('has already been taken'));
  if (!line) return null;
  const end = line.indexOf(' Not Found');
  const said = (end < 0 ? line : line.slice(0, end)).trim();
  return said.startsWith('404 ') ? said.slice('404 '.length) : said;
}

/**
 * An error result for a glab run that failed, in words the view can show as they are.
 * glab writes the server's answer on stdout and "glab: <message> (HTTP <status>)" on stderr.
 */
export function glabFailure(result: GlabResult, host?: string): GlabError {
  const text = cleanGlabText(`${result.stderr || ''}\n${result.stdout || ''}`);
  if (/\(HTTP 401\)|\b401 Unauthorized|no token found|not logged in|glab auth login/i.test(text)) return { error: signIn(result, host), code: 'glab-auth' };
  if (/\(HTTP 403\)|\b403 Forbidden|insufficient_scope/i.test(text)) {
    return { error: 'GitLab does not let this account do that here: it may lack the role, or its token the "api" scope.', code: 'forbidden' };
  }
  // GitLab answers 404 for a second award of the same emoji: "404 Award Emoji Name has already been taken Not Found".
  const taken = takenSaid(text);
  if (taken) return { error: `GitLab refused it: ${taken}. Refresh to see how it stands.`, code: 'glab-failed' };
  if (/\(HTTP 404\)|\b404 [a-z ]*Not Found/i.test(text)) {
    return { error: 'GitLab does not know this project or item, or your account cannot see it.', code: 'not-found' };
  }
  if (/\(HTTP 429\)|Too Many Requests|Retry later|rate limit/i.test(text)) {
    return { error: 'GitLab asked the app to slow down (too many requests). Try again in a minute.', code: 'rate-limited' };
  }
  if (isNetworkFailure(text))
    return {
      error: `GitLab could not be reached: ${text
        .split('\n')
        .filter((line) => NETWORK.test(line))
        .join(' ')}`,
      code: 'network',
    };
  return { error: text.split('\n')[0] || `glab stopped with exit code ${result.code}`, code: 'glab-failed' };
}

/** A thrown error (glab missing, timed out, could not start) as a result. */
export function thrownFailure(err: unknown): GlabError {
  const e = fieldsIn(err);
  if (e.code === 'glab-missing') return { error: GLAB_MISSING, code: 'glab-missing' };
  return { error: String(e.message || err), code: 'glab-failed' };
}
