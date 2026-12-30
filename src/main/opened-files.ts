// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of the sidebar's Files tab that are not agent files: those opened
// by dropping them on the sidebar, most recent first. And the files pinned at
// the top of that tab, in the order the user gave them: any file of the tab,
// an opened one or an agent file (CLAUDE.md, AGENTS.md, memory…). And the
// project groups pinned above the others, in the order the user gave them.
//
// Kept in the settings under `openedFiles` as
//   { opened: [{ filePath, openedAt }], pinned: [filePath, …],
//     pinnedProjects: [group key, …] }
// The functions here only shape that value; main.js reads and writes it.

import fs from 'fs';
import path from 'path';
import { fileLookup, inTurns, listsChanged, lookEach, missed } from './file-lookup';
import { fieldsOf, isList, textOr } from '../common/unknown-values';

interface OpenedEntry {
  filePath: string;
  openedAt: string;
}
interface OpenedFilesState {
  opened: OpenedEntry[];
  pinned: string[];
  pinnedProjects: string[];
}
interface StatLike {
  isFile(): boolean;
  isDirectory(): boolean;
  mtime: Date;
}
type StatSync = (filePath: string) => StatLike;
/** A stat off the main thread, which rejects for a path that is missing or does not answer. */
type StatFile = (filePath: string) => Promise<StatLike>;
type RealPath = (filePath: string) => Promise<string>;
/** `again`: told once a file refused untried can be looked up, so the lists are read again. */
interface DescribeOptions {
  home?: string;
  stat?: StatFile;
  again?: () => void;
}
/** `unreachable`: it does not answer, which is not to say it is gone (`exists` is false for both). */
interface DescribedFile {
  filePath: string;
  filename: string;
  displayPath: string;
  modified: string | null;
  exists: boolean;
  unreachable?: true;
}
interface DescribedOpenedFiles {
  opened: Array<DescribedFile & { openedAt: string }>;
  pinned: DescribedFile[];
  pinnedProjects: string[];
}
/** `linked`: [path asked, real path] of the files that came under another path; left out when there is none. */
interface DroppedPaths {
  files: string[];
  rejected: Array<{ filePath: string; reason: string }>;
  linked?: Array<[string, string]>;
}

const OPENED_FILES_SETTING = 'openedFiles';
// Opened files the list keeps. Pinned ones are kept beyond it.
const MAX_OPENED_FILES = 200;
const MAX_PINNED_FILES = 200;
const MAX_PINNED_PROJECTS = 200;
const MAX_PATH_LENGTH = 4096;

function isFilePath(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_PATH_LENGTH && path.isAbsolute(value);
}

/** A project group of the tab: the name of its folder under ~/.claude/projects. */
function isProjectKey(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_PATH_LENGTH;
}

/** The valid values of a stored list, once each, up to `max`. */
function uniqueValid<T>(list: unknown, valid: (value: unknown) => value is T, max: number): T[] {
  const out: T[] = [];
  for (const value of (Array.isArray(list) ? list : []) as unknown[]) {
    if (!valid(value) || out.includes(value)) continue;
    out.push(value);
    if (out.length >= max) break;
  }
  return out;
}

function validDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

/** Drop what the oldest opened files beyond the limit take, never a pinned one. */
function capOpened(opened: OpenedEntry[], pinned: string[]): OpenedEntry[] {
  if (opened.length <= MAX_OPENED_FILES) return opened;
  const keep = new Set(pinned);
  let room = MAX_OPENED_FILES - opened.filter((e) => keep.has(e.filePath)).length;
  return opened.filter((entry) => {
    if (keep.has(entry.filePath)) return true;
    if (room <= 0) return false;
    room--;
    return true;
  });
}

/** The stored value as it should be: known fields, absolute paths, no repeats. */

function normalizeOpenedFiles(value: unknown): OpenedFilesState {
  const source: { opened?: unknown; pinned?: unknown; pinnedProjects?: unknown } = value && typeof value === 'object' ? value : {};
  const pinned = uniqueValid(source.pinned, isFilePath, MAX_PINNED_FILES);
  const pinnedProjects = uniqueValid(source.pinnedProjects, isProjectKey, MAX_PINNED_PROJECTS);
  const opened: OpenedEntry[] = [];
  const seen = new Set<string>();
  for (const item of isList(source.opened) ? source.opened : []) {
    const entry = fieldsOf(item);
    const filePath = entry.filePath;
    if (!isFilePath(filePath) || seen.has(filePath)) continue;
    seen.add(filePath);
    opened.push({ filePath, openedAt: validDate(entry.openedAt) ? entry.openedAt : new Date(0).toISOString() });
  }
  return { opened: capOpened(opened, pinned), pinned, pinnedProjects };
}

/** The state with each opened entry saved under a linked path, and its pin, under the real one. */
function underRealPaths(state: unknown, linked: NonNullable<DroppedPaths['linked']>): OpenedFilesState {
  const current = normalizeOpenedFiles(state);
  const saved = new Set(current.opened.map((entry) => entry.filePath));
  const real = new Map(linked.filter(([asked]) => saved.has(asked)));
  const under = (filePath: string): string => real.get(filePath) ?? filePath;
  return normalizeOpenedFiles({
    ...current,
    opened: current.opened.map((entry) => ({ ...entry, filePath: under(entry.filePath) })),
    pinned: current.pinned.map(under),
  });
}

/** These files opened now: at the top of the list, in the order given, in place of what was saved under a link to one. */
function addOpened(state: unknown, filePaths: unknown, now: Date = new Date(), linked: NonNullable<DroppedPaths['linked']> = []): OpenedFilesState {
  const current = underRealPaths(state, linked);
  const fresh: string[] = [];
  for (const filePath of (Array.isArray(filePaths) ? filePaths : []) as unknown[]) {
    if (isFilePath(filePath) && !fresh.includes(filePath)) fresh.push(filePath);
  }
  if (!fresh.length) return current;
  const openedAt = now.toISOString();
  const rest = current.opened.filter((entry) => !fresh.includes(entry.filePath));
  const opened = [...fresh.map((filePath) => ({ filePath, openedAt })), ...rest];
  return { ...current, opened: capOpened(opened, current.pinned) };
}

/** As if the file had never been opened in the app: out of the list and of the pins. */
function removeOpened(state: unknown, filePath: unknown): OpenedFilesState {
  const current = normalizeOpenedFiles(state);
  return {
    ...current,
    opened: current.opened.filter((entry) => entry.filePath !== filePath),
    pinned: current.pinned.filter((p) => p !== filePath),
  };
}

/** `list` with `value` added at its end, or taken out. The same list when nothing changes. */
function withPin(list: string[], value: string, pinned: boolean, max: number): string[] {
  if (!pinned) return list.includes(value) ? list.filter((v) => v !== value) : list;
  if (list.includes(value) || list.length >= max) return list;
  return [...list, value];
}

/** `list` with `value` moved to `toIndex` (clamped). The same list when nothing moves. */
function movedTo(list: string[], value: string, toIndex: unknown): string[] {
  const from = list.indexOf(value);
  if (from < 0) return list;
  const index = Number.isFinite(Number(toIndex)) ? Math.trunc(Number(toIndex)) : from;
  const to = Math.max(0, Math.min(list.length - 1, index));
  if (to === from) return list;
  const next = list.slice();
  next.splice(from, 1);
  next.splice(to, 0, value);
  return next;
}

/** Pin a file (at the end of the pinned ones) or unpin it. */
function setPinned(state: unknown, filePath: unknown, pinned: boolean): OpenedFilesState {
  const current = normalizeOpenedFiles(state);
  if (!isFilePath(filePath)) return current;
  return { ...current, pinned: withPin(current.pinned, filePath, pinned, MAX_PINNED_FILES) };
}

/** A pinned file moved to `toIndex` among the pinned ones (clamped). */
function movePinned(state: unknown, filePath: string, toIndex: unknown): OpenedFilesState {
  const current = normalizeOpenedFiles(state);
  return { ...current, pinned: movedTo(current.pinned, filePath, toIndex) };
}

/** Pin a project group (at the end of the pinned ones) or unpin it. */
function setProjectPinned(state: unknown, key: unknown, pinned: boolean): OpenedFilesState {
  const current = normalizeOpenedFiles(state);
  if (!isProjectKey(key)) return current;
  return { ...current, pinnedProjects: withPin(current.pinnedProjects, key, pinned, MAX_PINNED_PROJECTS) };
}

/** A pinned project group moved to `toIndex` among the pinned ones (clamped). */
function movePinnedProject(state: unknown, key: string, toIndex: unknown): OpenedFilesState {
  const current = normalizeOpenedFiles(state);
  return { ...current, pinnedProjects: movedTo(current.pinnedProjects, key, toIndex) };
}

/** The folder a file is in, as the list shows it: under `~` when it is in the home folder. */
function displayFolder(filePath: string, home?: string): string {
  const dir = path.dirname(filePath);
  if (home && (dir === home || dir.startsWith(home + path.sep))) return '~' + dir.slice(home.length);
  return dir;
}

/** A file as a row of the list shows it, looked up on disk now. */
async function describeFile(filePath: string, { home = '', stat = fileLookup.stat, again = listsChanged }: DescribeOptions = {}): Promise<DescribedFile> {
  let exists = false;
  let modified: string | null = null;
  let away: { unreachable?: true } = {};
  try {
    const found = await stat(filePath);
    exists = found.isFile();
    modified = found.mtime.toISOString();
  } catch (err) {
    away = missed(err, again);
  }
  return { filePath, filename: path.basename(filePath), displayPath: displayFolder(filePath, home), modified, exists, ...away };
}

/** A row of a file nothing has been found about yet. */
const notLookedUp = (filePath: string, home?: string): DescribedFile => ({ filePath, filename: path.basename(filePath), displayPath: displayFolder(filePath, home), modified: null, exists: false });

/**
 * What the renderer gets: every opened and pinned file described. `read` gives
 * the stored value, and is asked again once the files are looked up, so the
 * answer is of the lists as they are when it is given, never of older ones.
 */
async function describeOpenedFiles(read: () => unknown, options: DescribeOptions = {}): Promise<DescribedOpenedFiles> {
  const paths = (): string[] => {
    const state = normalizeOpenedFiles(read());
    return [...state.opened.map((entry) => entry.filePath), ...state.pinned];
  };
  // A file that is opened and pinned is looked up on disk once.
  return lookEach(
    paths,
    (filePath) => describeFile(filePath, options),
    (looked) => {
      const current = normalizeOpenedFiles(read());
      // Every path of the lists was looked up (lookEach): what was found of it is what its row says.
      const describe = (filePath: string): DescribedFile => Object.assign(notLookedUp(filePath, options.home), looked.get(filePath));
      return {
        opened: current.opened.map((entry) => ({ ...describe(entry.filePath), openedAt: entry.openedAt })),
        pinned: current.pinned.map(describe),
        pinnedProjects: current.pinnedProjects,
      };
    },
  );
}

/** `filePath` when it is an absolute path to an existing file, else null. */
function existingFilePath(filePath: unknown, { statSync = fs.statSync }: { statSync?: StatSync } = {}): string | null {
  if (!isFilePath(filePath)) return null;
  try {
    return statSync(filePath).isFile() ? filePath : null;
  } catch {
    return null;
  }
}

/** Where a path really is, off the main thread and with the same patience as the stat of a file the user opens. */
const realPathAsked = (filePath: string): Promise<string> => fileLookup.run(filePath, () => fs.promises.realpath(filePath), { timeoutMs: 30000, spare: 1 });

/**
 * What a dropped path is: a file to open, under its real path (a link to it, /var on macOS or another case on Windows would
 * else list it twice), or why it is not one.
 */
async function droppedPath(filePath: unknown, stat: StatFile, realpath: RealPath): Promise<{ filePath: string; reason?: string; asked?: string }> {
  if (!isFilePath(filePath)) return { filePath: textOr(filePath), reason: 'Not an absolute path' };
  try {
    const found = await stat(filePath);
    if (found.isFile()) return { filePath: await realpath(filePath).catch(() => filePath), asked: filePath };
    return { filePath, reason: found.isDirectory() ? 'Folders cannot be opened' : 'Not a file' };
  } catch (err) {
    // Refused untried or not: the user is told, and drops it again.
    const late = missed(err).unreachable;
    return { filePath, reason: late ? 'The file cannot be reached' : 'File not found' };
  }
}

const dropInTurn = inTurns();

/**
 * The dropped paths split into the files to open and the rest (folders,
 * missing paths), each with the reason it was left out. Drops are answered in
 * the order they came, also when a later one is quicker to look up; each is
 * looked up at once, so one before it that does not answer costs it no more
 * than that one's own time.
 */
function checkDroppedPaths(paths: unknown, { stat = fileLookup.statAsked, realpath = realPathAsked }: { stat?: StatFile; realpath?: RealPath } = {}): Promise<DroppedPaths> {
  const looking = Promise.all(((Array.isArray(paths) ? paths : []) as unknown[]).map((filePath) => droppedPath(filePath, stat, realpath)));
  return dropInTurn(async () => {
    const looked = await looking;
    const files: string[] = [];
    const rejected: DroppedPaths['rejected'] = [];
    const linked: NonNullable<DroppedPaths['linked']> = [];
    for (const { filePath, reason, asked } of looked) {
      if (reason) {
        rejected.push({ filePath, reason });
        continue;
      }
      if (asked && asked !== filePath) linked.push([asked, filePath]);
      if (!files.includes(filePath)) files.push(filePath);
    }
    return { files, rejected, ...(linked.length ? { linked } : {}) };
  });
}

export { OPENED_FILES_SETTING, MAX_OPENED_FILES, MAX_PINNED_FILES, MAX_PINNED_PROJECTS, isFilePath, isProjectKey, normalizeOpenedFiles, displayFolder, describeFile, describeOpenedFiles };
/** @public The handlers of the opened files, of a dropped file and of the file window call these on the module object they are handed, which Knip does not follow. */
export { addOpened, removeOpened, setPinned, movePinned, setProjectPinned, movePinnedProject, existingFilePath, checkDroppedPaths };
export type { OpenedEntry, OpenedFilesState, DescribeOptions, DescribedFile, DescribedOpenedFiles, DroppedPaths, StatLike, StatSync, StatFile };
