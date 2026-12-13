// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths a phone sends and receives, as the computer it drives writes them:
// /home/… on macOS and Linux, C:\… on Windows. Every remote-*.ts checks its
// path parameters with these, so one rule holds for all of them.

/** One check for a parameter: true when the value is acceptable. */
export type Check = (v: unknown) => boolean;

const MAX_PATH = 4096;
const DRIVE_PATH = /^[A-Za-z]:[\\/]/;

/**
 * Whether `v` is a full path on `platform`. On Windows only one on a drive: a
 * network path (\\server\share) would make this computer sign in to a server
 * a phone names.
 */
export function isFullPathOn(v: unknown, platform: NodeJS.Platform): v is string {
  if (typeof v !== 'string' || !v || v.length > MAX_PATH) return false;
  return platform === 'win32' ? DRIVE_PATH.test(v) : v.startsWith('/');
}

/**
 * Whether `v` is a path inside some folder ('' is the folder itself). On
 * Windows neither from a drive, its current folder (C:name) included, nor from
 * a root or a server. The methods still check that it stays inside.
 */
export function isRelativePathOn(v: unknown, platform: NodeJS.Platform): v is string {
  if (typeof v !== 'string' || v.length > MAX_PATH || v.startsWith('/')) return false;
  return platform !== 'win32' || (!v.startsWith('\\') && !/^[A-Za-z]:/.test(v));
}

/** A full path on this computer. */
export const isPath = (v: unknown): v is string => isFullPathOn(v, process.platform);
/** A path inside a folder of this computer. */
export const isRelative = (v: unknown): v is string => isRelativePathOn(v, process.platform);

// What names a path inside a folder in an answer, and the methods whose `path` is one too.
const RELATIVE_KEYS = new Set(['relativePath', 'newRelativePath']);
const RELATIVE_PATH_METHODS = new Set(['search-project-files', 'replace-in-project-files', 'list-recent-project-files']);

/**
 * An answer as the phone decodes it: through JSON, and the paths inside a
 * folder with / on Windows too, as a phone splits them. Full paths stay as
 * Windows writes them: they come back as they are and must match.
 */
export function forPhone(method: string, result: unknown, platform: NodeJS.Platform = process.platform): unknown {
  if (result === undefined) return null;
  const text = JSON.stringify(result);
  if (platform !== 'win32') return JSON.parse(text);
  const pathToo = RELATIVE_PATH_METHODS.has(method);
  return JSON.parse(text, (key, value) => (
    typeof value === 'string' && (RELATIVE_KEYS.has(key) || (pathToo && key === 'path' && !DRIVE_PATH.test(value))) ? value.replace(/\\/g, '/') : value
  ));
}
