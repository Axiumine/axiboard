// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths a phone sends and receives, as the computer it drives writes them:
// /home/… on macOS and Linux, C:\… on Windows. Every remote-*.ts checks its
// path parameters with these, so one rule holds for all of them.
import { isList } from '../common/unknown-values';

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
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, with nothing repeated, on 4096 characters at most
  return platform === 'win32' ? DRIVE_PATH.test(v) : v.startsWith('/');
}

/**
 * Whether `v` is a path inside some folder ('' is the folder itself). On
 * Windows neither from a drive, its current folder (C:name) included, nor from
 * a root or a server. The methods still check that it stays inside.
 */
export function isRelativePathOn(v: unknown, platform: NodeJS.Platform): v is string {
  if (typeof v !== 'string' || v.length > MAX_PATH || v.startsWith('/')) return false;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, two characters, with nothing repeated
  return platform !== 'win32' || (!v.startsWith('\\') && !/^[A-Za-z]:/.test(v));
}

/** A full path on this computer. */
export const isPath = (v: unknown): v is string => isFullPathOn(v, process.platform);
/** A path inside a folder of this computer. */
export const isRelative = (v: unknown): v is string => isRelativePathOn(v, process.platform);

// The builders of a method's parameter checks, one set for every remote-*.ts.

/** A string of 1 to `max` characters. */
export const isString =
  (max: number): Check =>
  (v) =>
    typeof v === 'string' && v.length > 0 && v.length <= max;
/** A string of up to `max` characters, empty too. */
export const isText =
  (max: number): Check =>
  (v) =>
    typeof v === 'string' && v.length <= max;
export const isBool: Check = (v) => typeof v === 'boolean';
export const isInt =
  (min: number, max: number): Check =>
  (v) =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
/** How old a list may be, in milliseconds (forge-answers.ts). */
export const isMaxAge = isInt(0, 60_000);
export const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || v === null || check(v);
/** An array of up to `max` items, each passing the check. */
export const arrayOf =
  (check: Check, max: number): Check =>
  (v) =>
    isList(v) && v.length <= max && v.every(check);
export const oneOf =
  (...values: unknown[]): Check =>
  (v) =>
    values.includes(v);
/** An object with only these keys, each passing its check; `required` keys must be there. */
export const fields = (checks: Record<string, Check>, required: string[] = []): Check => {
  const allowed = Object.entries(checks);
  return (v) => isPlainObject(v) && required.every((key) => v[key] !== undefined) && Object.entries(v).every(([key, value]) => allowed.some(([name, check]) => name === key && check(value)));
};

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
  return JSON.parse(text, (key, value: unknown) => (typeof value === 'string' && (RELATIVE_KEYS.has(key) || (pathToo && key === 'path' && !DRIVE_PATH.test(value))) ? value.replace(/\\/g, '/') : value));
}
