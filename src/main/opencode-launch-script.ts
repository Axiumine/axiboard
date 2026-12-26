// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The script an OpenCode session starts through (opencode-launch.ts says when and why), and the folders of
// its launches.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { codeOf } from '../common/unknown-values';

export const SCRIPT_NAME = 'opencode-launch.sh';
export const NOT_STARTED = 'Axiboard could not set the model for this session, so OpenCode was not started.';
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
