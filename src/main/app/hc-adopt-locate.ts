// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Finds the hc to run: the one the user installed, else the copy shipped in the
// app (locateHc). hc-adopt.ts hands it on.

import { execFileSync } from 'child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, renameSync } from 'fs';
import type * as FsModule from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';

// The API this code was written against (terminal.run env/size/labels, attach history).
type Version = [number, number, number];
const MIN_VERSION: Version = [0, 1, 20];

type ExecFn = (file: string, args: string[], options: { encoding: 'utf8'; timeout: number; stdio: ['ignore', 'pipe', 'ignore']; windowsHide: true }) => string;

/** The file system calls locateHc makes. */
type HcFs = Pick<typeof FsModule, 'existsSync' | 'mkdirSync' | 'copyFileSync' | 'chmodSync' | 'renameSync' | 'cpSync'>;

/** The hc that locateHc found. */
export interface HcLocation {
  path: string;
  version: string;
  source: 'override' | 'installed' | 'bundled';
}

export function parseVersion(text: string | null | undefined): Version | null {
  const m = /(\d{1,9})\.(\d{1,9})\.(\d{1,9})/.exec(text || '');
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function versionAtLeast(version: Version | null | undefined, min: Version = MIN_VERSION): boolean {
  if (!version) return false;
  const [major, minor, patch] = version;
  const [wantMajor, wantMinor, wantPatch] = min;
  if (major !== wantMajor) return major > wantMajor;
  if (minor !== wantMinor) return minor > wantMinor;
  return patch >= wantPatch;
}

function readVersion(bin: string, exec: ExecFn): Version | null {
  try {
    // herdr-core is a console program: on Windows, without windowsHide, each run opens a console window.
    return parseVersion(exec(bin, ['--version'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }));
  } catch {
    return null;
  }
}

/** Where herdr-core's own installer puts it on this computer, in the order to try (the override comes before these). */
function installedHcPaths({ windows, home, localAppData }: { windows: boolean; home: string; localAppData: string | undefined }): string[] {
  if (!windows) {
    return [
      join(home, '.local', 'bin', 'herdr-core'),
      join(home, '.local', 'bin', 'hc'),
      '/opt/homebrew/bin/herdr-core',
      '/opt/homebrew/bin/hc',
      '/usr/local/bin/herdr-core',
      '/usr/local/bin/hc',
    ];
  }
  if (!localAppData) return [];
  return [
    join(localAppData, 'Programs', 'herdr-core', 'herdr-core.exe'),
    join(localAppData, 'Programs', 'herdr-core', 'hc.exe'),
  ];
}

/** The shipped program copied to `copy`, through a temporary name, with what it loads from beside it on Windows. */
function copyBundledHc(fsImpl: HcFs, bundled: string, copy: string, windows: boolean): void {
  fsImpl.mkdirSync(dirname(copy), { recursive: true });
  // What it loads from beside it goes first: a copy that has the program has the rest.
  const conpty = join(dirname(bundled), 'conpty');
  if (windows && fsImpl.existsSync(conpty)) fsImpl.cpSync(conpty, join(dirname(copy), 'conpty'), { recursive: true, force: true });
  fsImpl.copyFileSync(bundled, copy + '.tmp');
  // Only its owner runs it, from a folder of the app's own.
  fsImpl.chmodSync(copy + '.tmp', 0o700);
  fsImpl.renameSync(copy + '.tmp', copy);
}

/** What locateHc takes; each one is the computer's own when it is left out. */
interface LocateOptions {
  home?: string;
  resourcesPath?: string;
  userDataDir?: string;
  override?: string;
  exec?: ExecFn;
  fsImpl?: HcFs;
  platform?: NodeJS.Platform;
  /** %LOCALAPPDATA%, where herdr-core's installer for Windows puts it. */
  localAppData?: string;
}

/** The options of locateHc, with this computer's values for those left out. */
function withDefaults({ home = homedir(), resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath, userDataDir, override = process.env.AXIBOARD_HC, exec = execFileSync, fsImpl = { existsSync, mkdirSync, copyFileSync, chmodSync, renameSync, cpSync }, platform = process.platform, localAppData = process.env.LOCALAPPDATA }: LocateOptions) {
  return { home, resourcesPath, userDataDir, override, exec, fsImpl, windows: platform === 'win32', localAppData };
}

type Resolved = ReturnType<typeof withDefaults>;

/** The first of `candidates` that is there and recent enough: the override, else one the installer put. */
function findInstalled(candidates: string[], { override, exec, fsImpl }: Resolved): HcLocation | null {
  for (const candidate of candidates) {
    if (!fsImpl.existsSync(candidate)) continue;
    const version = readVersion(candidate, exec);
    if (version && versionAtLeast(version)) return { path: candidate, version: version.join('.'), source: candidate === override ? 'override' : 'installed' };
  }
  return null;
}

/** The copy shipped in the app, run from a copy in `userDataDir`; the shipped one itself when it cannot be copied. */
function findBundled({ resourcesPath, userDataDir, windows, exec, fsImpl }: Resolved): HcLocation | null {
  const program = windows ? 'herdr-core.exe' : 'herdr-core';
  const bundled = resourcesPath ? join(resourcesPath, 'bin', program) : null;
  if (!bundled || !userDataDir || !fsImpl.existsSync(bundled)) return null;
  const version = readVersion(bundled, exec);
  if (!version || !versionAtLeast(version)) return null;
  const copy = join(userDataDir, 'hc', version.join('.'), program);
  try {
    if (!fsImpl.existsSync(copy)) copyBundledHc(fsImpl, bundled, copy, windows);
    return { path: copy, version: version.join('.'), source: 'bundled' };
  } catch {
    return { path: bundled, version: version.join('.'), source: 'bundled' };
  }
}

/**
 * The hc to use: one installed on this computer first (its updates are the
 * user's), else the copy shipped inside the app. The shipped copy runs from a
 * copy in userData, so replacing the app never pulls the binary from under a
 * running core: on Windows an installer cannot replace a program that runs,
 * and a core run from the app's folder would hold the update back, or be
 * ended by it. There the copy takes the ConPTY that herdr-core loads from
 * beside it (conpty\, scripts/after-pack-herdr.js) too. Null when there is
 * none, or none recent enough.
 */
export function locateHc(options: LocateOptions = {}): HcLocation | null {
  const resolved = withDefaults(options);
  const { home, override, windows, localAppData } = resolved;
  const candidates = [override, ...installedHcPaths({ windows, home, localAppData })]
    .filter((candidate): candidate is string => Boolean(candidate));
  return findInstalled(candidates, resolved) ?? findBundled(resolved);
}
