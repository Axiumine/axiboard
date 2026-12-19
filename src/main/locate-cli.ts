// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a command line tool the app runs for its tabs is (the GitHub CLI, the GitLab CLI): the same three places for each.
import path from 'path';

/** Which copy of the tool runs: its path and where it came from. */
export interface CliLocation {
  path: string;
  source: 'override' | 'installed' | 'bundled';
}

/** What the lookup reads: the environment's override, the finder in use, the app's resources, the file test, the platform. */
export interface CliLookup {
  override: string | undefined;
  finder: (name: string) => string | null;
  resourcesPath: string | undefined;
  exists: (p: string) => boolean;
  platform: string;
}

/**
 * The tool `name` the app runs: the override when it names one, then one installed on the computer (PATH, then Homebrew's
 * folders: the finder), then the one in the app (resources/bin). Null when there is none.
 */
export function locateCli(name: string, { override, finder, resourcesPath, exists, platform }: CliLookup): CliLocation | null {
  const exe = platform === 'win32' ? `${name}.exe` : name;
  if (override && exists(override)) return { path: override, source: 'override' };
  const installed = finder(exe);
  if (installed) return { path: installed, source: 'installed' };
  const bundled = resourcesPath ? path.join(resourcesPath, 'bin', exe) : null;
  if (bundled && exists(bundled)) return { path: bundled, source: 'bundled' };
  return null;
}
