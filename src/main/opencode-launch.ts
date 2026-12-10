// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How an OpenCode session that gets Axiboard's tools starts (design 5b).
//
// The tools are on a connection of the app to OpenCode's shared service
// (opencode-mcp-host.js). For the session's first turn to have them, they must
// be there before OpenCode sends its first request, so the session starts
// through a small script, inside the user's environment and preLaunchCmd:
//
//   <preLaunchCmd> /bin/sh opencode-launch.sh <launch folder> <mode> opencode <argument...>
//
// The script starts the service in the session's own shell, so the service
// gets the environment it always got, and writes where the service keeps its
// registration into the launch folder (`state`), with what it did:
//   recent     2.4.1 or newer, and it started the service: it waits for the app
//   unstarted  2.4.1 or newer, but OpenCode did not say clearly that the user had
//              not turned the service off, so it was not started
//   old        an older version, which cannot have the tools
//   unknown    no version (none in 3 s, or not one)
// and `plain` comes from the command itself when the user's shell has an alias
// or a function called opencode, which the script could not run. Meanwhile the
// app connects, sets the model and effort that were chosen (a new session gets
// them in the one request that creates it, a resumed one before OpenCode opens
// it), writes its instructions, adds the code graph's server for the folder
// (design 5d, when the graph is on and OpenCode has no CBM of its own), and
// then creates `ready`. Only after `recent` does the script wait for it, then
// it runs OpenCode with exec:
//   optional  3 s at most, then OpenCode starts anyway
//   required  (a model or effort was chosen) 10 s at most; without `ready`,
//             OpenCode does not start, and the session ends with exit status 1
// The script is written at run time into the data folder (like shell-env.js's
// startup files), so the package does not change. A launch folder is random,
// for this user only, and holds no secret.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { isPosixShell, quoteArgForShell } from './shell-profiles';

export const SCRIPT_NAME = 'opencode-launch.sh';
export const NOT_STARTED = 'Axiboard could not set the model for this session, so OpenCode was not started.';
// The app's own deadlines, inside the script's waits (3 s and 10 s).
export const OPTIONAL_DEADLINE_MS = 2500;
export const REQUIRED_DEADLINE_MS = 9500;
const STATE_WAIT_MS = 30_000; // for the user's shell to start, and the script with it
const STATE_POLL_MS = 50;
const RETRY_MS = 100;
// How long the list of models may be waited for, when it does not have the chosen one yet.
const CHOICE_WAIT_MS = 3000;
// The code graph's server (opencode-graph.js) is waited for as long as an optional start waits at most,
// and `ready` comes this long before that: it never delays a start more, nor makes it fail.
const GRAPH_SPARE_MS = 100;
const MAX_STATE_BYTES = 4096;
const LAUNCH_FOLDER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const SCRIPT = [
  '#!/bin/sh',
  '# Written by Axiboard, which rewrites it. An OpenCode session that',
  "# gets Axiboard's tools starts through it:",
  '#   /bin/sh opencode-launch.sh <launch folder> <optional|required> <opencode> [argument...]',
  "# It starts OpenCode's service in the session's own shell, so the service has",
  "# the session's environment, says where the service is, and waits for",
  '# Axiboard before OpenCode starts. It prints nothing but the sentence of a',
  '# required start that failed, and it runs nothing from the launch folder.',
  'ax_launch=$1',
  'ax_mode=$2',
  'shift 2',
  '',
  "# One of OpenCode's own commands, with no input, for $1 seconds at most.",
  'ax_within() {',
  '  ax_limit=$1',
  '  shift',
  '  "$@" </dev/null 2>/dev/null &',
  '  ax_pid=$!',
  '  (',
  '    trap \'kill "$ax_sleep" 2>/dev/null; exit 0\' TERM',
  '    sleep "$ax_limit" &',
  '    ax_sleep=$!',
  '    wait "$ax_sleep"',
  '    kill "$ax_pid" 2>/dev/null',
  '  ) </dev/null >/dev/null 2>&1 &',
  '  ax_dog=$!',
  '  wait "$ax_pid"',
  '  ax_status=$?',
  '  kill "$ax_dog" 2>/dev/null',
  '  wait "$ax_dog" 2>/dev/null',
  '  return "$ax_status"',
  '}',
  '',
  "# $1 without colour codes (ESC [ ... m): OpenCode prints them when the terminal's",
  '# FORCE_COLOR says so, even into a pipe.',
  'ax_plain() {',
  '  ax_text=$1',
  "  ax_esc=$(printf '\\033')",
  '  while :; do',
  '    case $ax_text in',
  '      *"${ax_esc}["*m*) ax_rest=${ax_text#*"${ax_esc}["}; ax_text=${ax_text%%"${ax_esc}["*}${ax_rest#*m} ;;',
  '      *) break ;;',
  '    esac',
  '  done',
  "  printf '%s' \"$ax_text\"",
  '}',
  '',
  '# What `opencode --version` printed, $1, by its last word: 0 for 2.4.1 or',
  '# newer, 1 for an older version, 2 for what is not a version.',
  'ax_version_of() {',
  '  ax_version=${1##*[[:space:]]}',
  '  ax_version=${ax_version#v}',
  '  case $ax_version in',
  '    [0-9]*.[0-9]*.[0-9]*) ;;',
  '    *) return 2 ;;',
  '  esac',
  '  ax_major=${ax_version%%.*}',
  '  ax_rest=${ax_version#*.}',
  '  ax_minor=${ax_rest%%.*}',
  '  ax_patch=${ax_rest#*.}',
  '  ax_patch=${ax_patch%%[!0-9]*}',
  '  case $ax_major$ax_minor in *[!0-9]*) return 2 ;; esac',
  "  case $ax_patch in ''|*[!0-9]*) return 2 ;; esac",
  '  if [ "$ax_major" -ne 2 ]; then [ "$ax_major" -gt 2 ] && return 0; return 1; fi',
  '  if [ "$ax_minor" -ne 4 ]; then [ "$ax_minor" -gt 4 ] && return 0; return 1; fi',
  '  [ "$ax_patch" -ge 1 ] && return 0',
  '  return 1',
  '}',
  '',
  'ax_kind=unknown',
  'if [ -d "$ax_launch" ]; then',
  '  # What is read is asked for without colour, and its codes are taken away anyway.',
  '  # Not the start of the service: it keeps the environment of the session.',
  '  ax_version_of "$(ax_plain "$(ax_within 3 env NO_COLOR=1 FORCE_COLOR=0 "$1" --version)")"',
  '  case $? in',
  '    0)',
  '      ax_kind=unstarted',
  '      # Only when OpenCode says, without an error, that the user has not turned it off.',
  '      if ax_disabled=$(ax_within 3 env NO_COLOR=1 FORCE_COLOR=0 "$1" service get disabled) && [ "$(ax_plain "$ax_disabled")" = false ]; then',
  '        ax_within 5 "$1" service start >/dev/null',
  '        ax_kind=recent',
  '      fi',
  '      ;;',
  '    1) ax_kind=old ;;',
  '  esac',
  'fi',
  '{ printf \'%s\\n%s\\n\' "${XDG_STATE_HOME:-$HOME/.local/state}" "$ax_kind" >"$ax_launch/state.$$" && mv -f "$ax_launch/state.$$" "$ax_launch/state"; } 2>/dev/null',
  '',
  'if [ "$ax_kind" = recent ]; then',
  '  ax_wait=3',
  '  [ "$ax_mode" = required ] && ax_wait=10',
  '  sleep "$ax_wait" </dev/null >/dev/null 2>&1 &',
  '  ax_timer=$!',
  '  while [ ! -e "$ax_launch/ready" ] && kill -0 "$ax_timer" 2>/dev/null; do',
  '    sleep 0.05 2>/dev/null || sleep 1',
  '  done',
  '  kill "$ax_timer" 2>/dev/null',
  '  wait "$ax_timer" 2>/dev/null',
  'fi',
  'if [ "$ax_mode" = required ] && [ ! -e "$ax_launch/ready" ]; then',
  `  printf '%s\\n' '${NOT_STARTED}' >&2`,
  '  exit 1',
  'fi',
  'exec "$@"',
  '',
].join('\n');

// --- Files ---

function lookAt(file: string): fs.Stats | null {
  try {
    return fs.lstatSync(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** A folder for this user only, never through a link. */
function privateFolder(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!fs.lstatSync(dir).isDirectory()) throw new Error(`${dir} is not a folder`);
  fs.chmodSync(dir, 0o700); // it may have been there, and the umask may have taken some away
}

/** Write the script into `dir` when it is missing or not as it must be; returns its path. */
export function ensureWrapper(dir: string): string {
  privateFolder(dir);
  const file = path.join(dir, SCRIPT_NAME);
  const found = lookAt(file);
  if (found && !found.isFile()) throw new Error(`${file} is not a file`);
  if (found && (found.mode & 0o777) === 0o600 && fs.readFileSync(file, 'utf8') === SCRIPT) return file;
  const temporary = path.join(dir, `${SCRIPT_NAME}.${crypto.randomUUID()}`);
  try {
    fs.writeFileSync(temporary, SCRIPT, { mode: 0o600, flag: 'wx' });
    fs.renameSync(temporary, file);
  } catch (err) {
    fs.rmSync(temporary, { force: true });
    throw err;
  }
  return file;
}

/** A new, random folder in `dir` for one launch. */
export function createLaunchFolder(dir: string): string {
  privateFolder(dir);
  const folder = path.join(dir, crypto.randomUUID());
  fs.mkdirSync(folder, { mode: 0o700 });
  fs.chmodSync(folder, 0o700);
  return folder;
}

/** Remove a launch folder, and only one. A link in it is removed, not followed. Never throws. */
export function removeLaunchFolder(folder: string | null | undefined): void {
  if (!folder || !LAUNCH_FOLDER.test(path.basename(folder))) return;
  try { fs.rmSync(folder, { recursive: true, force: true }); } catch {}
}

/** Remove the launch folders in `dir` that `isOld` says, all of them by default. */
export function removeLaunchFolders(dir: string, isOld: (folder: string) => boolean = () => true): void {
  let names: string[] = [];
  try { names = fs.readdirSync(dir); } catch {}
  for (const name of names) if (isOld(path.join(dir, name))) removeLaunchFolder(path.join(dir, name));
}

// --- The command ---

export interface LaunchCommandOptions {
  shell: string;
  binary: string;
  args: string[];
  customArgs?: string;
  preLaunchCmd?: string;
  script: string;
  launchFolder: string;
  mode: string;
}

const OWN_SERVER = /(^|[\s;&|()<>])--(server|standalone)(?=$|[=\s;&|()<>])/;

/**
 * Do the custom arguments make OpenCode run a server of its own? Then the
 * session is not on the shared service, which the tools reach. They are
 * shell: quotes and backslashes may be anywhere in an option.
 */
export function runsOwnServer(customArgs?: string | null): boolean {
  return OWN_SERVER.test(String(customArgs || '').replace(/\$(?=['"])/g, '').replace(/['"\\]/g, ''));
}

/**
 * Can a session start through the script? Only in bash, zsh and sh, which can
 * run it, never on Windows or in WSL, where its service and files are not the
 * app's, and not when OpenCode runs its own server.
 */
export function canUseScript(
  { shell, platform = process.platform, customArgs = '' }: { shell: string; platform?: NodeJS.Platform | string; customArgs?: string },
): boolean {
  return platform !== 'win32' && isPosixShell(shell) && !runsOwnServer(customArgs);
}

/**
 * The command of a session that starts through the script: what open-terminal
 * would run, with the script between preLaunchCmd and OpenCode. `args` are the
 * harness's, quoted here; `customArgs` and `preLaunchCmd` are raw shell, as
 * always. preLaunchCmd runs OpenCode as a program anyway. Without it, the
 * user's shell may have an alias or a function called opencode, which the
 * script could not run: then the command runs it as before, without the
 * script, and a required start ends with the sentence and exit status 1.
 */
export function launchCommand(
  { shell, binary, args, customArgs, preLaunchCmd, script, launchFolder, mode }: LaunchCommandOptions,
): string {
  const quote = (value: unknown): string => quoteArgForShell(shell, value);
  const custom = customArgs ? ` ${customArgs}` : '';
  const wrapper = `/bin/sh ${quote(script)} ${quote(launchFolder)} ${mode}`;
  if (preLaunchCmd) return `${preLaunchCmd} ${wrapper} ${binary} ${args.map(quote).join(' ')}${custom}`;
  // The app need not wait for the script: it is told at once that the script is not used.
  const told = path.join(launchFolder, 'state.plain');
  const tellApp = `{ command printf '%s\\n%s\\n' "\${XDG_STATE_HOME:-\$HOME/.local/state}" plain >${quote(told)}`
    + ` && command mv -f ${quote(told)} ${quote(path.join(launchFolder, 'state'))}; } 2>/dev/null; `;
  const fallback = mode === 'required' ? `printf '%s\\n' ${quote(NOT_STARTED)} >&2; exit 1` : `${tellApp}${binary} "$@"${custom}`;
  return [
    `{ set -- ${args.map(quote).join(' ')}`,
    `case "$(command -v ${quote(binary)})" in /*) ${wrapper} ${binary} "$@"${custom}`,
    `;; *) ${fallback}`,
    ';; esac',
    '}',
  ].join('\n');
}

// --- What the app does meanwhile ---

// Why nothing is prepared when the script does not wait (see the top of this file).
const NOT_WAITING: Record<string, string> = {
  unknown: 'the launch script could not tell the version of OpenCode',
  unstarted: "the launch script did not start OpenCode's service",
  plain: "the user's shell runs its own opencode, without the launch script",
};

/** What the script (or the command, for `plain`) wrote: { stateHome, kind }, or null when it is not that. */
function parseState(text: unknown): { stateHome: string; kind: string } | null {
  if (typeof text !== 'string' || text.length > MAX_STATE_BYTES) return null;
  const [stateHome, kind] = text.split('\n') as [string, string];
  if (!path.isAbsolute(stateHome) || stateHome.includes('\0') || !(kind === 'recent' || kind === 'old' || Object.hasOwn(NOT_WAITING, kind))) return null;
  return { stateHome, kind };
}

export interface PrepareOptions {
  launchFolder: string;
  openCodeId: string;
  directory: string;
  isNew?: boolean;
  tools?: boolean;
  graph?: boolean;
  model?: string;
  variant?: string;
  asked?: { model?: string; variant?: string } | null;
  isChecked?: boolean;
  checkedIn?: string | null;
  deadlineMs: number;
  signal?: AbortSignal;
}

export type StepResult = { ok: true } | { ok: false; error: string; refusal?: string };

export type ChooseResult = { ok: true; model?: string; variant?: string } | { ok: false; error: string; refusal?: string };

/** The part of the connection (opencode-service, opencode-sessions, opencode-mcp-host) that is used here. */
export interface PrepareLink {
  service: {
    discover: () => Promise<{ ok: boolean }> | { ok: boolean };
    supportsClientMcp: () => Promise<string> | string;
  };
  sessions: {
    choose: (options: {
      id: string; directory: string; isNew?: boolean; model?: string; variant?: string; waitMs?: number; signal?: AbortSignal;
    }) => Promise<ChooseResult>;
    state: (id: string, directory: string) => Promise<string> | string;
    setModel: (id: string, directory: string, choice: { model?: string; variant?: string }) => Promise<StepResult>;
    create: (options: { id: string; directory: string; model?: string; variant?: string }) => Promise<StepResult>;
    setInstructions: (id: string, directory: string, text: string) => Promise<StepResult>;
  };
  attach: (directory: string) => string | null;
  ready: (folder: string) => Promise<unknown>;
  instructions: (folder: string) => string;
  tooOld: () => void;
  graph: (folder: string) => Promise<unknown>;
}

export interface Timers {
  now: () => number;
  setTimeout: (callback: () => void, ms: number) => NodeJS.Timeout;
  clearTimeout: (timer: NodeJS.Timeout) => void;
}

export interface PrepareDeps {
  fs?: Pick<typeof fs, 'readFileSync' | 'writeFileSync'>;
  timers: Timers;
  connect: (stateHome: string) => PrepareLink;
  realpath?: (path: string) => string;
}

export type PrepareFailure = { ok: false; error: string; refusal?: string };
export type PrepareResult = { ok: true } | PrepareFailure;

/**
 * Prepare the start of a session that waits in the script, once the script
 * says where the service is. Resolves { ok: true } once `ready` is there, or
 * { ok: false, error } (for the log) when it is not created, with `refusal`
 * when a chosen name is wrong: then a session in `optional` starts without the
 * guarantee, and one in `required` does not start.
 * Each step comes only once the one before has succeeded:
 *   the connection of the folder (`tools`) → the model and effort checked against
 *   the folder's list, unless that was done before the start with the service of
 *   the state folder the script names (`isChecked`, `checkedIn`; else what was
 *   `asked` is checked, so that another service gives an effort alone its model) → for
 *   a resumed session, while it is idle, its new model → for a new one, one POST
 *   that creates it, with its model and effort (not for the code graph alone:
 *   OpenCode creates it, as without the script) → its instructions (`tools`) → `ready`
 * The code graph's server (`graph`) is asked for as soon as the folder is known,
 * alongside the rest, and waited for before `ready` only while an optional
 * start would wait: it never fails the start.
 * Nothing is created after the deadline, which starts when the script has spoken.
 *   connect(stateHome)  { service, sessions, attach(directory) → real folder | null,
 *                       ready(folder), instructions(folder), tooOld(),
 *                       graph(folder) → a promise }
 *   signal              aborted when the session ends
 */
export async function prepareOpencodeLaunch(
  { launchFolder, openCodeId, directory, isNew, tools, graph = false, model, variant, asked = null, isChecked = false, checkedIn = null, deadlineMs, signal }: PrepareOptions,
  { fs: files = fs, timers, connect, realpath = fs.realpathSync }: PrepareDeps,
): Promise<PrepareResult> {
  // `refusal`: the sentence for whoever chose a name that the service does not have.
  const failed = (error: string, refusal?: string): PrepareFailure => ({ ok: false, error, ...(refusal && { refusal }) });
  const sleep = (ms: number): Promise<void> => new Promise<void>((resolve) => { timers.setTimeout(resolve, ms); });

  let state: { stateHome: string; kind: string } | null = null;
  const giveUpAt = timers.now() + STATE_WAIT_MS;
  for (;;) {
    let text: string | null = null;
    try { text = files.readFileSync(path.join(launchFolder, 'state'), 'utf8'); } catch {}
    if (text !== null) {
      state = parseState(text);
      break;
    }
    if (signal?.aborted || timers.now() >= giveUpAt) break;
    await sleep(STATE_POLL_MS);
  }
  if (!state) return failed('the launch script did not say where the service is');

  const deadline = timers.now() + deadlineMs;
  const left = (): number => deadline - timers.now();
  /** Ask again every 100 ms until the answer will do, or the time is over: the last answer. */
  const untilDone = async <T>(ask: () => Promise<T> | T, isDone: (answer: T) => boolean): Promise<T> => {
    for (;;) {
      const answer = await ask();
      if (isDone(answer) || left() <= 0) return answer;
      await sleep(Math.min(RETRY_MS, left()));
    }
  };
  /** A promise's value, or false once the time is over (`spareMs` before the deadline, and at most `forMs` from now). */
  const inTime = (promise: Promise<unknown>, { spareMs = 0, forMs = Infinity }: { spareMs?: number; forMs?: number } = {}): Promise<unknown> => new Promise((resolve) => {
    const timer = timers.setTimeout(() => resolve(false), Math.max(0, Math.min(left() - spareMs, forMs)));
    promise.then((value) => { timers.clearTimeout(timer); resolve(value); }, () => resolve(false));
  });
  const graphUntil = timers.now() + OPTIONAL_DEADLINE_MS - GRAPH_SPARE_MS;
  let graphDone: Promise<unknown> | null = null;

  // Connected in any case: the tools may still come later, from this service.
  const link = connect(state.stateHome);
  if (state.kind === 'old') {
    link.tooOld();
    return failed('OpenCode is older than 2.4.1');
  }
  if (state.kind !== 'recent') return failed(NOT_WAITING[state.kind]);
  const found = await untilDone(() => link.service.discover(), answer => answer.ok);
  if (!found.ok) return failed('the service was not found in time');

  let folder: string | null;
  if (tools) {
    const support = await untilDone(() => link.service.supportsClientMcp(), answer => answer !== 'unknown');
    if (support === 'no') {
      link.tooOld();
      return failed('the service has no route for the tools');
    }
    if (support !== 'yes') return failed('the service did not say in time whether it has the route');
    folder = link.attach(directory);
    if (!folder) return failed('the folder is not there');
    if (graph) graphDone = link.graph(folder);
    if (!(await inTime(link.ready(folder)))) return failed('the tools were not ready in time');
  } else {
    try { folder = realpath(directory); } catch { return failed('the folder is not there'); }
    if (graph) graphDone = link.graph(folder);
  }
  // A session that has ended meanwhile gets nothing more.
  if (signal?.aborted) return failed('the session ended');
  // The model and effort chosen, checked before anything is created or changed.
  if (model !== undefined || variant !== undefined) {
    if (!isChecked || checkedIn !== state.stateHome) {
      const waitMs = Math.max(0, Math.min(CHOICE_WAIT_MS, left() - 1000));
      const wanted = asked ?? { model, variant };
      const chosen = await link.sessions.choose({ id: openCodeId, directory: folder, isNew, model: wanted.model, variant: wanted.variant, waitMs, signal });
      if (!chosen.ok) return failed(chosen.error, chosen.refusal);
      ({ model, variant } = chosen);
    }
    if (!isNew) {
      // Never in the middle of a turn: what a turn uses must not change under it.
      const now = await link.sessions.state(openCodeId, folder);
      if (now !== 'idle') return failed(`the session is ${now}`);
      if (signal?.aborted) return failed('the session ended');
      if (left() <= 0) return failed('it was too late to set the model');
      const set = await link.sessions.setModel(openCodeId, folder, { model, variant });
      if (!set.ok) return failed(set.error);
    }
  }
  if (isNew && (tools || model !== undefined || variant !== undefined)) {
    if (left() <= 0) return failed('it was too late to create the session');
    const created = await link.sessions.create({ id: openCodeId, directory: folder, model, variant });
    if (!created.ok) return failed(created.error);
  }
  if (tools) {
    const written = await link.sessions.setInstructions(openCodeId, folder, link.instructions(folder));
    if (!written.ok) return failed(written.error);
  }
  if (graphDone) await inTime(Promise.resolve(graphDone), { spareMs: GRAPH_SPARE_MS, forMs: graphUntil - timers.now() });
  if (signal?.aborted) return failed('the session ended');
  if (left() <= 0) return failed('it was too late to start OpenCode');
  try {
    files.writeFileSync(path.join(launchFolder, 'ready'), '', { flag: 'wx', mode: 0o600 });
  } catch {
    return failed('ready could not be written');
  }
  return { ok: true };
}

