// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isViewableFile } from './project-files';
import { findFilesByName } from './file-name-search';
import { isList } from '../common/unknown-values';
import { present } from '../common/present';

/** A line and column parsed off the end of a path or URI (1-based). */
interface FileLocation {
  path: string;
  line?: number;
  column?: number;
}

/** A local file a terminal reference points at, with the place in it when one was given. */
export interface TerminalFileTarget {
  filePath: string;
  line?: number;
  column?: number | undefined;
}

export interface TerminalFileChoice extends TerminalFileTarget {
  label: string;
}

export type TerminalFileResolution = TerminalFileTarget | { choices: TerminalFileChoice[] } | null;

/** Where a reference is read from: the session's folder, the project's, and the attached ones. */
export interface TerminalFileContext {
  cwd?: unknown;
  projectRoot?: unknown;
  folders?: unknown;
}

interface ParseOptions {
  platform?: NodeJS.Platform;
  home?: string;
  cwd?: unknown;
}

const EDITOR_SCHEMES = new Set(['vscode:', 'vscode-insiders:', 'cursor:', 'windsurf:']);

// A place at the end of a path: ":12:5" or ":12"; or "#L12", "#L12C5", "#L12-L20" (where a range ends is left out).
// A text can end in only one of the two forms.
const COLON_PLACE = /(?::(\d+):(\d+)|:(\d+))$/;
// eslint-disable-next-line security/detect-unsafe-regex -- each optional part starts with a character of its own (C, -), so there is one way to read it: linear
const HASH_PLACE = /#L(\d+)(?:C(\d+))?(?:-L?\d+(?:C\d+)?)?$/i;

export function splitFileLocation(value: string): FileLocation {
  const match = COLON_PLACE.exec(value) ?? HASH_PLACE.exec(value);
  if (!match) return { path: value };
  const line = Number(match[1] || match[3]);
  const column = Number(match[2] || 1);
  if (!Number.isSafeInteger(line) || !Number.isSafeInteger(column) || line < 1 || column < 1) return { path: value };
  return { path: value.slice(0, match.index), line, column };
}

/** The ways to read a reference: a literal name first (an existing "notes#L10"), then a citation of a place in a file. */
function readings(value: string): FileLocation[] {
  const location = splitFileLocation(value);
  return [{ path: value }, ...(location.path !== value ? [location] : [])];
}

/** The path a file or editor URI names, or null when it names none on this computer or does not decode. */
function pathOfUrl(url: URL, reference: string, platform: NodeJS.Platform): string | null {
  try {
    if (url.protocol === 'file:') {
      // Only this computer: any other host fails here, and URL reads localhost as an empty host.
      if (!/^file:\/\/(?:localhost)?\//i.test(reference)) return null;
      return fileURLToPath(url, { windows: platform === 'win32' });
    }
    if (url.hostname !== 'file') return null;
    let value = decodeURIComponent(url.pathname);
    if (platform === 'win32') value = value.replace(/^\/([a-z]:[/\\])/i, '$1');
    return value;
  } catch {
    return null;
  }
}

// eslint-disable-next-line no-control-regex -- the control characters are what is refused
const CONTROL = /[\x00-\x1f\x7f]/;

// nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one character class, on 4096 characters at most
const isReference = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= 4096 && !CONTROL.test(value);

/** The scheme of a reference that is a URI: a drive letter is a path, not a scheme, and so is a name before its line. */
function uriScheme(value: string): string | null {
  const scheme = /^[a-z][a-z\d+.-]*:/i.exec(value)?.[0].toLowerCase();
  if (!scheme || /^[a-z]:[/\\]/i.test(value) || /^[^:/\\]+(?::\d+:\d+|:\d+)$/.test(value)) return null;
  return scheme;
}

/** A reference as a path, with the place a URI's fragment gives. */
interface Named {
  path: string;
  location: Partial<FileLocation>;
}

/** What a file or editor URI names; null for any other URI, and for one that names no file of this computer. */
function namedByUri(reference: string, scheme: string, platform: NodeJS.Platform): Named | null {
  if (scheme !== 'file:' && !EDITOR_SCHEMES.has(scheme)) return null;
  let url: URL;
  try {
    url = new URL(reference);
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  const location = splitFileLocation(url.hash).line ? splitFileLocation(url.hash) : {};
  if (url.search) return null;
  url.hash = '';
  const named = pathOfUrl(url, reference, platform);
  return named === null ? null : { path: named, location };
}

function namedBy(reference: string, platform: NodeJS.Platform): Named | null {
  const scheme = uriScheme(reference);
  return scheme ? namedByUri(reference, scheme, platform) : { path: reference, location: {} };
}

const pathsOf = (platform: NodeJS.Platform): path.PlatformPath => (platform === 'win32' ? path.win32 : path.posix);

/** A path that starts at the home folder, written out. */
function fromHome(value: string, platform: NodeJS.Platform, home: string): string {
  const isHome = value.startsWith('~/') || (platform === 'win32' && value.startsWith('~\\'));
  return isHome ? pathsOf(platform).join(home, value.slice(2)) : value;
}

/** A relative path read from `cwd`; null when there is no folder to read it from. */
function fromFolder(file: string, paths: path.PlatformPath, cwd: unknown): string | null {
  if (paths.isAbsolute(file)) return file;
  if (file.startsWith('~') || typeof cwd !== 'string' || !paths.isAbsolute(cwd)) return null;
  return paths.resolve(cwd, file);
}

/** The absolute path a reading names on this platform, or null when it cannot name one. */
function absoluteFile(file: string, platform: NodeJS.Platform, cwd: unknown): string | null {
  const isWindows = platform === 'win32';
  // A drive letter is none off Windows, and one with no separator after it names no one place.
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, three characters, with nothing repeated
  if (!file || (isWindows ? /^[a-z]:[^/\\]/i : /^[a-z]:[/\\]/i).test(file)) return null;
  const paths = pathsOf(platform);
  const full = fromFolder(file, paths, cwd);
  if (full === null || (isWindows && !/^[a-z]:[/\\]/i.test(full))) return null;
  return paths.normalize(full);
}

/** A target with its place: the one a URI gave stands over the one written after the path. */
function targetAt(filePath: string, own: Partial<FileLocation>, ofUri: Partial<FileLocation>): TerminalFileTarget {
  return { filePath, ...(own.line ? { line: own.line, column: own.column } : {}), ...(ofUri.line ? { line: ofUri.line, column: ofUri.column } : {}) };
}

/** Parse only local files and known editor URIs; never send a URI to a shell. */
export function parseTerminalFileReference(reference: unknown, { platform = process.platform, home = os.homedir(), cwd }: ParseOptions = {}): TerminalFileTarget[] {
  if (!isReference(reference)) return [];
  const named = namedBy(reference, platform);
  if (!named || CONTROL.test(named.path) || /^[/\\]{2}/.test(named.path)) return [];
  return readings(fromHome(named.path, platform, home)).flatMap((reading) => {
    const filePath = absoluteFile(reading.path, platform, cwd);
    return filePath === null ? [] : [targetAt(filePath, reading, named.location)];
  });
}

/** The folders a name is looked for in: the session's, the project's, then its attached folders. */
function searchFolders(context: TerminalFileContext | null | undefined): string[] {
  const folders: unknown[] = [context?.cwd, context?.projectRoot, ...(isList(context?.folders) ? context.folders : [])];
  return [...new Set(folders.filter((folder): folder is string => typeof folder === 'string' && path.isAbsolute(folder)))].slice(0, 32);
}

/**
 * A relative reference that is not where it says (`ChatView.tsx`,
 * `components/ChatView.tsx:12`): the files of `folders` whose path ends with
 * it. One is the target; several are choices, labeled with their folder.
 */
async function resolveByName(reference: unknown, folders: string[]): Promise<TerminalFileResolution> {
  if (typeof reference !== 'string' || !folders.length) return null;
  for (const candidate of readings(reference)) {
    const matches = await findFilesByName(candidate.path, folders);
    if (!matches.length) continue;
    const at = candidate.line ? { line: candidate.line, column: candidate.column } : {};
    if (matches.length === 1) return { filePath: present(matches[0], 'match').filePath, ...at };
    return { choices: matches.map((match) => ({ filePath: match.filePath, ...at, label: `${path.basename(match.folder)}/${match.relativePath}` })) };
  }
  return null;
}

/** A folder a reference may be read from, and what a choice found in it is called. */
interface Base {
  cwd: unknown;
  label: string;
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(file)).isFile();
  } catch {
    return false;
  }
}

/** The first file a reference names from `cwd`, with its real path; null when it names none there. */
async function fileFrom(reference: unknown, cwd: string): Promise<{ target: TerminalFileTarget; realPath: string } | null> {
  for (const target of parseTerminalFileReference(reference, { cwd })) {
    try {
      if (!(await fs.promises.stat(target.filePath)).isFile()) continue;
      return { target, realPath: await fs.promises.realpath(target.filePath) };
    } catch {
      // Not there, or not to be read: another reading of the reference may be.
    }
  }
  return null;
}

/** The files a reference names from each of the folders, one choice for each file. */
async function choicesFrom(reference: unknown, bases: Base[]): Promise<TerminalFileChoice[]> {
  const choices: TerminalFileChoice[] = [];
  const realPaths = new Set<string>();
  for (const { cwd, label } of bases) {
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) continue;
    const found = await fileFrom(reference, cwd);
    if (!found || realPaths.has(found.realPath)) continue;
    realPaths.add(found.realPath);
    choices.push({ ...found.target, label });
  }
  return choices;
}

async function resolveReference(reference: unknown, bases: Base[], folders: string[]): Promise<TerminalFileResolution> {
  for (const candidate of parseTerminalFileReference(reference)) {
    if (await isFile(candidate.filePath)) return candidate;
  }
  const targets = await choicesFrom(reference, bases);
  if (targets.length) return targets.length > 1 ? { choices: targets } : present(targets[0], 'target');
  // Only a name, or the end of a path: look for it in the project's folders.
  if (parseTerminalFileReference(reference).length) return null;
  return resolveByName(reference, folders);
}

export async function resolveTerminalFiles(references: unknown, context: TerminalFileContext | null = {}): Promise<TerminalFileResolution[]> {
  if (!isList(references) || references.length > 32) return [];
  const bases = [
    { cwd: context?.cwd, label: 'Session working directory' },
    { cwd: context?.projectRoot, label: 'Project folder' },
  ];
  const folders = searchFolders(context);
  return Promise.all(references.map((reference) => resolveReference(reference, bases, folders)));
}

/**
 * The file or folder a link of the document `fromFile` points at, a relative
 * one from that file's folder; null when there is none. `viewable`: the app
 * can show it.
 */
export async function resolveDocumentLink(reference: unknown, fromFile: unknown): Promise<(TerminalFileTarget & { directory?: true; viewable?: boolean }) | null> {
  if (typeof fromFile !== 'string' || !path.isAbsolute(fromFile)) return null;
  for (const candidate of parseTerminalFileReference(reference, { cwd: path.dirname(fromFile) })) {
    try {
      const stat = await fs.promises.stat(candidate.filePath);
      if (stat.isDirectory()) return { ...candidate, directory: true };
      if (stat.isFile()) return { ...candidate, viewable: isViewableFile(candidate.filePath, stat) };
    } catch {
      // Not there, or not to be read: another reading of the link may be.
    }
  }
  return null;
}
