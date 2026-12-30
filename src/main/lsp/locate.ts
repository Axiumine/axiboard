// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/locate.js — finding the language servers installed on this computer.
//
// An app opened from the Finder gets a short PATH: no nvm, pyenv, cargo, go or
// dotnet folders, and on macOS not even Homebrew's. So the PATH a login shell
// gives (read once, with a marker around it and a timeout) comes first, then
// the app's own PATH, Homebrew's folders and the folders the usual installers
// use. A command can ask to be run once with `verify` (rust-analyzer: rustup
// leaves a shim in ~/.cargo/bin even when the component is not installed).

import fs from 'fs';
import os from 'os';
import path from 'path';
import childProcess from 'child_process';
import { HOMEBREW_BINS } from '../find-binary';
import { commandArgs } from './servers';
import type { ArgsContext, ServerDef } from './servers';

/** The shape of child_process.execFile used here (tests give a fake). */
export type ExecFileFn = (file: string, args: string[], options: object, callback: (err: Error | null, stdout: string | Buffer) => void) => unknown;

export interface LocatedServer {
  bin: string;
  path: string;
  args: string[];
}
export interface SearchOptions {
  login?: string | null;
  envPath?: string;
  home?: string;
  platform?: NodeJS.Platform;
}

const LOGIN_PATH_TIMEOUT = 5000;
// How long after the limit the answer is given even if the shell's pipes are still held open.
const LOGIN_PATH_GRACE = 1000;
// A login shell that gave no PATH is asked again after this long, not never.
const LOGIN_PATH_RETRY_MS = 60_000;
const VERIFY_TIMEOUT = 8000;
export const MARK = '__AX_LOGIN_PATH__';

/** The folders installers put programs in, under `home`. */
export function wellKnownDirs(home: string, platform: NodeJS.Platform = process.platform): string[] {
  const dirs = [
    path.join(home, '.local', 'bin'),
    path.join(home, '.cargo', 'bin'),
    path.join(home, 'go', 'bin'),
    path.join(home, '.dotnet', 'tools'),
    path.join(home, '.ghcup', 'bin'),
    path.join(home, '.local', 'share', 'coursier', 'bin'),
    path.join(home, 'Library', 'Application Support', 'Coursier', 'bin'),
    path.join(home, '.bun', 'bin'),
    path.join(home, '.volta', 'bin'),
    path.join(home, '.npm-global', 'bin'),
    path.join(home, '.pub-cache', 'bin'),
    path.join(home, '.opam', 'default', 'bin'),
  ];
  if (platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    dirs.push(path.join(appData, 'npm'));
  } else {
    dirs.push(...HOMEBREW_BINS, '/usr/bin', '/usr/local/sbin');
  }
  return dirs;
}

/** The text between the markers of a login shell's output: its PATH. */
export function parseLoginPath(output: string): string | null {
  const start = output.indexOf(MARK);
  const end = output.indexOf(MARK, start + MARK.length);
  if (start < 0 || end < 0) return null;
  const value = output.slice(start + MARK.length, end).trim();
  return value || null;
}

/** The PATH of the user's login shell, or null (Windows, no shell, a shell that hangs). */
export function readLoginPath({ shell = process.env.SHELL, run = childProcess.execFile as ExecFileFn, platform = process.platform }: { shell?: string; run?: ExecFileFn; platform?: NodeJS.Platform } = {}): Promise<string | null> {
  if (platform === 'win32') return Promise.resolve(null);
  const program = shell || (platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
  return new Promise((resolve) => {
    // SIGKILL: an interactive shell ignores SIGTERM. A program its rc file started may still hold the pipes,
    // and then the callback waits for it, so the answer is given when the grace is over all the same.
    const giveUp = setTimeout(() => resolve(null), LOGIN_PATH_TIMEOUT + LOGIN_PATH_GRACE);
    giveUp.unref();
    run(
      program,
      ['-l', '-i', '-c', `printf '%s%s%s' '${MARK}' "$PATH" '${MARK}'`],
      {
        timeout: LOGIN_PATH_TIMEOUT,
        killSignal: 'SIGKILL',
        env: { ...process.env, TERM: 'dumb' },
        maxBuffer: 1024 * 1024,
      },
      (err, stdout) => {
        clearTimeout(giveUp);
        resolve(parseLoginPath(String(stdout || '')));
      },
    );
  });
}

let loginPathPromise: Promise<string | null> | null = null;
let loginPathFailedAt = 0;

/** The login shell's PATH, read once for the app's life; when the shell gave none, again after a minute. */
export function loginPath(): Promise<string | null> {
  if (loginPathFailedAt && Date.now() - loginPathFailedAt >= LOGIN_PATH_RETRY_MS) loginPathPromise = null;
  if (!loginPathPromise) {
    loginPathFailedAt = 0;
    loginPathPromise = readLoginPath().then((value) => {
      if (value === null) loginPathFailedAt = Date.now();
      return value;
    });
  }
  return loginPathPromise;
}

/** Every folder to search, in order, each once. */
export function searchDirs({ login = null, envPath = process.env.PATH || '', home = os.homedir(), platform = process.platform }: SearchOptions = {}): string[] {
  const dirs = [...(login ? login.split(path.delimiter) : []), ...envPath.split(path.delimiter), ...wellKnownDirs(home, platform)].filter(Boolean);
  return [...new Set(dirs)];
}

/** The PATH a server is started with: the same folders, so it finds node, go, cargo… */
export function serverPath(options?: SearchOptions): string {
  return searchDirs(options).join(path.delimiter);
}

/** Where `name` is among `dirs` (with .exe, .cmd, .bat on Windows), or null. */
export function findExecutable(name: string, dirs: string[], { platform = process.platform, exists = isExecutable }: { platform?: NodeJS.Platform | undefined; exists?: ((file: string) => boolean) | undefined } = {}): string | null {
  const names = platform === 'win32' && !path.extname(name) ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`, name] : [name];
  for (const dir of dirs) {
    for (const candidate of names) {
      const full = path.join(dir, candidate);
      if (exists(full)) return full;
    }
  }
  return null;
}

function isExecutable(file: string): boolean {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return false;
    if (process.platform === 'win32') return true;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Run `file args` and say whether it exits 0 within the time. */
function runsOk(file: string, args: string[], { run = childProcess.execFile as ExecFileFn, env }: { run?: ExecFileFn | undefined; env?: NodeJS.ProcessEnv | undefined } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    run(file, args, { timeout: VERIFY_TIMEOUT, env, windowsHide: true }, (err) => resolve(!err));
  });
}

/**
 * The first command of `server` installed here: { bin, path, args } or null.
 * `context` gives the arguments of the servers that depend on the folder
 * ({ root, dataDir }).
 */
export async function locateServer(server: ServerDef, context: ArgsContext = { root: '', dataDir: '' }, { dirs = null, exists, run, platform }: { dirs?: string[] | null; exists?: (file: string) => boolean; run?: ExecFileFn; platform?: NodeJS.Platform } = {}): Promise<LocatedServer | null> {
  const where = dirs || searchDirs({ login: await loginPath() });
  for (const command of server.commands) {
    const file = findExecutable(command.bin, where, { platform, exists });
    if (!file) continue;
    if (command.verify && !(await runsOk(file, command.verify, { run, env: { ...process.env, PATH: where.join(path.delimiter) } }))) continue;
    return { bin: command.bin, path: file, args: commandArgs(command, context) };
  }
  return null;
}
