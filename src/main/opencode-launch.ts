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
import { codeOf, textOr } from '../common/unknown-values';

export { OPTIONAL_DEADLINE_MS, REQUIRED_DEADLINE_MS, prepareOpencodeLaunch } from './opencode-launch-prepare';
export type { AgentEntry, PrepareLink, PrepareOptions, PrepareResult, Timers } from './opencode-launch-prepare';

export const SCRIPT_NAME = 'opencode-launch.sh';
export const NOT_STARTED = 'Axiboard could not set up this session, so OpenCode was not started.';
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
  '  printf \'%s\' "$ax_text"',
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
    if (codeOf(err) === 'ENOENT') return null;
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
  try {
    fs.rmSync(folder, { recursive: true, force: true });
  } catch {
    // A folder that cannot go now is looked at again at the next start of the app.
  }
}

/** Remove the launch folders in `dir` that `isOld` says, all of them by default. */
export function removeLaunchFolders(dir: string, isOld: (folder: string) => boolean = () => true): void {
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    // No folder of launches yet: nothing to remove.
  }
  for (const name of names) if (isOld(path.join(dir, name))) removeLaunchFolder(path.join(dir, name));
}

// --- The command ---

export interface LaunchCommandOptions {
  shell: string;
  binary: string;
  args: string[];
  customArgs?: string | undefined;
  preLaunchCmd?: string | undefined;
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
export function runsOwnServer(customArgs?: unknown): boolean {
  // A window sends it and the settings keep it: not surely a string.
  return OWN_SERVER.test(
    textOr(customArgs)
      .replace(/\$(?=['"])/g, '')
      .replace(/['"\\]/g, ''),
  );
}

/**
 * Can a session start through the script? Only in bash, zsh and sh, which can
 * run it, never on Windows or in WSL, where its service and files are not the
 * app's, and not when OpenCode runs its own server.
 */
export function canUseScript({ shell, platform = process.platform, customArgs = '' }: { shell: string; platform?: string; customArgs?: unknown }): boolean {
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
export function launchCommand({ shell, binary, args, customArgs, preLaunchCmd, script, launchFolder, mode }: LaunchCommandOptions): string {
  const quote = (value: unknown): string => quoteArgForShell(shell, value);
  const custom = customArgs ? ` ${customArgs}` : '';
  const wrapper = `/bin/sh ${quote(script)} ${quote(launchFolder)} ${mode}`;
  if (preLaunchCmd) return `${preLaunchCmd} ${wrapper} ${binary} ${args.map(quote).join(' ')}${custom}`;
  // The app need not wait for the script: it is told at once that the script is not used.
  const told = path.join(launchFolder, 'state.plain');
  const tellApp = `{ command printf '%s\\n%s\\n' "\${XDG_STATE_HOME:-$HOME/.local/state}" plain >${quote(told)}` + ` && command mv -f ${quote(told)} ${quote(path.join(launchFolder, 'state'))}; } 2>/dev/null; `;
  const fallback = mode === 'required' ? `printf '%s\\n' ${quote(NOT_STARTED)} >&2; exit 1` : `${tellApp}${binary} "$@"${custom}`;
  return [`{ set -- ${args.map(quote).join(' ')}`, `case "$(command -v ${quote(binary)})" in /*) ${wrapper} ${binary} "$@"${custom}`, `;; *) ${fallback}`, ';; esac', '}'].join('\n');
}
