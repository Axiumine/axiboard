// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Folders and files for a phone. Choosing a folder, where the window would
// open the system's folder picker (browse-folder): the subfolders of one
// folder at a time. Listing, reading and saving files only inside a project's
// folder or a folder attached to one, with the same path checks as the
// window's file browser (project-files.js); the window's own save
// (save-file-for-panel) writes any path and stays off the phone.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { manageProjectEntry, trashProjectEntries, createProjectEntry, duplicateProjectEntry, pasteProjectEntry } from './file-management';
import { codeOf, messageOf } from '../common/unknown-values';
import { maybe } from '../common/maybe';
import * as fileTimeline from './file-timeline';
import { folderAnswers } from './remote-folder-probe';
import { FinishedUploads, readPiece, type ReadPiece } from './file-pieces';
import * as projectSearch from './project-search';
import type { PreviewFileResult, ProjectEntry } from './project-files';
import { resolveProjectEntry, isViewableFile, previewType, readProjectFile, listProjectDirectory, MAX_PREVIEW_BYTES } from './project-files';
import { saveText } from './versioned-save';
import { ownWrite } from './agent-setup/own-writes';
import { locatePath, type LocateResult } from './remote-locate';
import { uploadProjectFileChunk, type UploadPiece, type UploadResult } from './remote-uploads';

export { type UploadResult } from './remote-uploads';
/** @public The tests read these from here, by a path knip does not follow. */
export { uploadProjectFileChunk } from './remote-uploads';

/** The code of a caught error, when it has one. */
const errorCode = codeOf;
const errorMessage = messageOf;

/** The answer of every file action that did not work. */
interface Failure {
  ok: false;
  error: string;
  code?: string;
  version?: string;
}

/** A file that could not be read: its code is there also when the error has none. */
interface ReadFailure {
  ok: false;
  error: string;
  code: string | undefined;
}

interface FolderEntry {
  name: string;
  path: string;
}

/** The Electron shell calls the file actions use. */
interface FilesShell {
  showItemInFolder(filePath: string): void;
  openPath(filePath: string): Promise<string> | string;
  trashItem(filePath: string): Promise<void> | void;
}

interface PhoneFilesDeps {
  roots: () => string[];
  readRoots?: () => string[];
  shell: FilesShell;
  uploadsDir?: string | null;
}

interface PhoneClient {
  device?: { id?: string };
}

/** The files a phone may reach, each action answering { ok, ... } or { ok: false, error }. */
export interface PhoneFiles {
  list(projectPath: string, relativePath: string): Promise<Failure | { ok: true; entries: ProjectEntry[] }>;
  read(projectPath: string, relativePath: string): Failure | ReadFailure | ({ ok: true } & object);
  chunk(projectPath: string, relativePath: string, offset?: number): Failure | { ok: true; size: number; modified: number; base64: string };
  save(projectPath: string, relativePath: string, content: string, expectedVersion?: string): Failure | { ok: true; version: string };
  locate(filePath: string, cwd?: string): Promise<LocateResult>;
  manage(projectPath: string, relativePath: string, action: string, newName?: string): Promise<Failure | ({ ok: true } & object)>;
  upload(projectPath: string, folderRelative: string, name: string, piece: UploadPiece): Promise<Failure | UploadResult>;
  trashMany(projectPath: string, relativePaths: string[]): Promise<Failure | ({ ok: true } & object)>;
  create(projectPath: string, folderRelative: string, name: string, kind: string): Promise<Failure | ({ ok: true } & object)>;
  duplicate(projectPath: string, relativePath: string): Promise<Failure | ({ ok: true } & object)>;
  paste(sourcePath: string, sourceRelative: string, targetPath: string, targetRelative: string, mode: string): Promise<Failure | ({ ok: true } & object)>;
  timeline(projectPath: string, relativePath: string): Promise<Failure | ({ ok: true } & object)>;
  timelineDiff(projectPath: string, relativePath: string, hash: string | null | undefined, repoPath?: string, oldPath?: string): Promise<Failure | ({ ok: true } & object)>;
  search(projectPath: string, options: projectSearch.RawSearchOptions, client?: PhoneClient): Failure | Promise<projectSearch.SearchResult | projectSearch.ReplaceResult>;
  replace(projectPath: string, options: projectSearch.RawSearchOptions): Failure | Promise<projectSearch.SearchResult | projectSearch.ReplaceResult>;
}

// A phone gets the whole file in one message.
const MAX_PHONE_MEDIA_BYTES = 8 * 1024 * 1024;

/** A link to a folder is a folder you can pick. */
function isFolder(entry: fs.Dirent, full: string): boolean {
  if (entry.isDirectory()) return true;
  if (!entry.isSymbolicLink()) return false;
  try {
    return fs.statSync(full).isDirectory();
  } catch {
    return false;
  }
}

/** What a folder holds, or why it cannot be read. */
function entriesOf(folder: string): { entries: fs.Dirent[] } | { error: string } {
  try {
    if (!fs.statSync(folder).isDirectory()) return { error: 'Not a folder' };
    return { entries: fs.readdirSync(folder, { withFileTypes: true }) };
  } catch (err) {
    return { error: errorCode(err) === 'ENOENT' ? 'Folder not found' : errorMessage(err) };
  }
}

/** The folders among the entries of `parent`, the hidden ones only when asked, by name. */
function foldersAmong(parent: string, entries: fs.Dirent[], hidden: boolean): FolderEntry[] {
  const folders: FolderEntry[] = [];
  for (const entry of entries) {
    if (!hidden && entry.name.startsWith('.')) continue;
    const full = path.join(parent, entry.name);
    if (isFolder(entry, full)) folders.push({ name: entry.name, path: full });
  }
  return folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
}

/** { path, parent, folders: [{ name, path }] } for an absolute path (home by default), or { error }. */
export function listFolders(dir: string = os.homedir(), { hidden = false }: { hidden?: boolean } = {}): { error: string } | { path: string; parent: string | null; folders: FolderEntry[] } {
  if (!path.isAbsolute(dir)) return { error: 'The path must be absolute' };
  const resolved = path.resolve(dir);
  const read = entriesOf(resolved);
  if ('error' in read) return read;
  const parent = path.dirname(resolved);
  return { path: resolved, parent: parent === resolved ? null : parent, folders: foldersAmong(resolved, read.entries, hidden) };
}

/** How long a drive has to answer: one of a server that is gone takes its time. */
const DRIVE_TIMEOUT_MS = 1500;
// The drives being asked. One that does not answer holds a thread of Node's few until Windows
// gives up on it: it is not asked again meanwhile, or browsing would stop every file operation.
const asked = new Map<string, Promise<boolean>>();

/** The drives of a Windows computer that answer, as folders: "C:\\", "D:\\"… */
export async function listDrives(access: (dir: string) => Promise<unknown> = (dir) => fs.promises.access(dir)): Promise<FolderEntry[]> {
  const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const there = await Promise.all(
    letters.map(
      (letter) =>
        new Promise<boolean>((resolve) => {
          const dir = `${letter}:\\`;
          let answer = asked.get(dir);
          if (!answer) {
            answer = access(dir)
              .then(
                () => true,
                () => false,
              )
              .finally(() => asked.delete(dir));
            asked.set(dir, answer);
          }
          const timer = setTimeout(() => resolve(false), DRIVE_TIMEOUT_MS);
          void answer.then((found) => {
            clearTimeout(timer);
            resolve(found);
          });
        }),
    ),
  );
  return letters.filter((_, i) => there[i]).map((letter) => ({ name: `${letter}:\\`, path: `${letter}:\\` }));
}

/**
 * What `list` makes of the folder a phone chose, or { error } when that folder does not answer. It is asked off
 * the main thread first: one that does not answer must not freeze the app (remote-folder-probe.ts). A path that is
 * not absolute is not asked at all.
 */
async function listWhenAnswering(dir: string | undefined, options: { hidden?: boolean }, list: typeof listFolders, answers: (dir: string) => Promise<boolean>): Promise<ReturnType<typeof listFolders>> {
  const target = dir ?? os.homedir();
  if (path.isAbsolute(target) && !(await answers(target))) return { error: 'This folder is not answering: is its drive or server connected?' };
  return list(dir, options);
}

/**
 * listFolders for a phone, once the folder has answered off the main thread.
 * Windows has no folder above its drives: at the top of one, the others come
 * before its folders, or a phone could never leave it.
 */
export async function listFoldersForPhone(
  dir?: string,
  options: { hidden?: boolean } = {},
  { platform = process.platform, list = listFolders, drives = listDrives, answers = folderAnswers }: { platform?: NodeJS.Platform; list?: typeof listFolders; drives?: () => Promise<FolderEntry[]>; answers?: (dir: string) => Promise<boolean> } = {},
): Promise<ReturnType<typeof listFolders>> {
  const listing = await listWhenAnswering(dir, options, list, answers);
  if (platform !== 'win32' || 'error' in listing || listing.parent !== null) return listing;
  const here = listing.path.toUpperCase();
  const others = (await drives()).filter((drive) => drive.path.toUpperCase() !== here);
  return { ...listing, folders: [...others, ...listing.folders] };
}

/** One name for a new folder, without the blanks around it; null for what is none. */
function folderNameOf(name: unknown): string | null {
  const folderName = typeof name === 'string' ? name.trim() : '';
  return !folderName || folderName === '.' || folderName === '..' || /[/\\\0]/.test(folderName) ? null : folderName;
}

/** What a phone is told of a folder the system did not make, by the code of its error. */
const NOT_CREATED = new Map<string | undefined, string>([
  ['ENOENT', 'Folder not found'],
  ['EEXIST', 'A file or folder with that name already exists'],
  ['EACCES', 'No permission to create a folder here'],
  ['EPERM', 'No permission to create a folder here'],
]);

/**
 * A new empty folder `name` inside `dir`, the folder the phone's picker shows,
 * as New Folder does in the system's picker: { ok: true, path } or
 * { ok: false, error }. One name, not a path; nothing that exists is replaced.
 */
export function createFolder(dir: unknown, name: unknown): { ok: true; path: string } | Failure {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return { ok: false, error: 'The path must be absolute' };
  const folderName = folderNameOf(name);
  if (folderName === null) return { ok: false, error: 'Enter a folder name without slashes' };
  const parent = path.resolve(dir);
  try {
    if (!fs.statSync(parent).isDirectory()) return { ok: false, error: 'Not a folder' };
    const created = path.join(parent, folderName);
    fs.mkdirSync(created);
    return { ok: true, path: created };
  } catch (err) {
    return { ok: false, error: NOT_CREATED.get(errorCode(err)) ?? errorMessage(err) };
  }
}

/**
 * Replace the text of a file that already exists inside the project. With
 * `expectedVersion` (the sha1 the phone got when it read the file) the save
 * happens only if the file still has those bytes; otherwise nothing is
 * written and the answer says CHANGED, with the version now on disk. The
 * phone's texts are limited to what it can show (the window's are not).
 */
export function saveProjectFile(projectPath: string, relativePath: string, content: unknown, expectedVersion?: unknown): { ok: true; version: string } | Failure {
  try {
    if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_PREVIEW_BYTES) return { ok: false, error: 'The text is too long' };
    let resolved: string;
    try {
      ({ resolved } = resolveProjectEntry(projectPath, relativePath));
    } catch (err) {
      return { ok: false, error: errorCode(err) === 'ENOENT' ? 'The file does not exist' : errorMessage(err) };
    }
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) return { ok: false, error: 'This is not a file' };
    if (!isViewableFile(resolved, stat) || !['text', 'html'].includes(previewType(resolved))) return { ok: false, error: 'This is not a text file' };
    return ownWrite([resolved], () => saveText(resolved, content, typeof expectedVersion === 'string' ? expectedVersion : undefined));
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/** read-project-file without the desktop's own URLs, and with media small enough to send. */
export function readProjectFileForPhone(projectPath: string, relativePath: string, { maxMediaBytes = MAX_PHONE_MEDIA_BYTES }: { maxMediaBytes?: number } = {}): ({ ok: true } & object) | Failure | ReadFailure {
  try {
    // The answer is this call's own: what only the desktop opens is taken off it.
    const file: Partial<PreviewFileResult> = readProjectFile(projectPath, relativePath, { withVersion: true });
    delete file.filePath;
    delete file.fileUrl;
    delete file.previewUrl;
    if (file.base64 && file.base64.length * 0.75 > maxMediaBytes) {
      return { ok: false, error: 'File is too large to send to the phone', code: 'PREVIEW_UNAVAILABLE' };
    }
    return { ok: true, ...file };
  } catch (err) {
    return { ok: false, error: errorMessage(err), code: errorCode(err) };
  }
}

/**
 * A piece of any file inside the project, from byte `offset`, for a phone
 * that downloads it: { ok, size, modified, base64 }. The phone asks for the
 * next piece at the offset it got to, and stops if `size` or `modified`
 * change on the way (the file changed while it downloaded).
 */
export function readProjectFileChunk(projectPath: string, relativePath: string, offset: number = 0, { chunkBytes }: { chunkBytes?: number } = {}): ReadPiece {
  try {
    let resolved: string;
    try {
      ({ resolved } = resolveProjectEntry(projectPath, relativePath));
    } catch (err) {
      return { ok: false, error: errorCode(err) === 'ENOENT' ? 'The file does not exist' : errorMessage(err) };
    }
    return readPiece(resolved, offset, chunkBytes);
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/**
 * The folders a phone may reach: it manages the files of `roots()`, and may
 * also open and save those of `readRoots()`.
 */
function createScope(roots: () => string[], readRoots: () => string[]) {
  const refused: Failure = { ok: false, error: 'Not a folder of a project' };
  const known = (projectPath: unknown): projectPath is string => typeof projectPath === 'string' && roots().includes(projectPath);
  const readable = (projectPath: unknown): projectPath is string => known(projectPath) || (typeof projectPath === 'string' && readRoots().includes(projectPath));
  async function guard<T extends object>(paths: unknown[], fn: () => T | Promise<T>): Promise<Failure | ({ ok: true } & T)> {
    if (!paths.every(known)) return refused;
    try {
      return { ok: true, ...(await fn()) };
    } catch (err) {
      return { ok: false, error: errorMessage(err) };
    }
  }
  return { refused, known, readable, guard, listed: (): string[] => [...roots(), ...readRoots()] };
}

type Scope = ReturnType<typeof createScope>;

/** Listing, reading, saving and finding files. */
function readingFiles({ refused, known, readable, listed }: Scope): Pick<PhoneFiles, 'list' | 'read' | 'chunk' | 'save' | 'locate'> {
  return {
    async list(projectPath, relativePath) {
      if (!known(projectPath)) return refused;
      try {
        return { ok: true, entries: await listProjectDirectory(projectPath, relativePath) };
      } catch (err) {
        return { ok: false, error: errorMessage(err) };
      }
    },
    read: (projectPath, relativePath) => (readable(projectPath) ? readProjectFileForPhone(projectPath, relativePath) : refused),
    /** Any file, not only one the phone can show: a piece of it, to download. */
    chunk: (projectPath, relativePath, offset) => (readable(projectPath) ? readProjectFileChunk(projectPath, relativePath, offset) : refused),
    save: (projectPath, relativePath, content, expectedVersion) => (readable(projectPath) ? saveProjectFile(projectPath, relativePath, content, expectedVersion) : refused),
    locate: (filePath, cwd) => locatePath(listed, filePath, cwd),
  };
}

/** Renaming, uploading and moving to the Trash. */
function changingFiles({ refused, known }: Scope, shell: FilesShell, uploadsDir: string | null): Pick<PhoneFiles, 'manage' | 'upload' | 'trashMany'> {
  const finishedUploads = new FinishedUploads<UploadResult>();
  return {
    /**
     * Rename or move to the Trash. Revealing in Finder or opening a folder
     * would act on the Mac's screen, so they are not offered. The phone has
     * asked its user about the Trash already, so there is no dialog here.
     */
    async manage(projectPath, relativePath, action, newName) {
      if (!known(projectPath)) return refused;
      if (action !== 'rename' && action !== 'trash') return { ok: false, error: 'Unknown file action' };
      try {
        const result = await manageProjectEntry(projectPath, relativePath, { action, newName }, { shell, confirmTrash: () => Promise.resolve(true) });
        return { ok: true, ...result };
      } catch (err) {
        return { ok: false, error: errorMessage(err) };
      }
    },
    /** A piece of a file the phone uploads into a folder (uploadProjectFileChunk); the phone has asked about a replace already. */
    async upload(projectPath, folderRelative, name, piece) {
      if (!known(projectPath)) return refused;
      if (!uploadsDir) return { ok: false, error: 'This computer does not take uploads' };
      const sent = maybe(piece);
      const id = sent?.upload;
      const finished = sent?.abort ? undefined : finishedUploads.get(id);
      if (finished) return finished;
      const result = await uploadProjectFileChunk({ projectPath, folderRelative, name }, piece, { uploadsDir, trash: (p) => shell.trashItem(p) });
      if (result.ok && result.relativePath) finishedUploads.keep(id, result);
      return result;
    },
    /** Several entries to the Trash at once; the phone has asked its user already. */
    async trashMany(projectPath, relativePaths) {
      if (!known(projectPath)) return refused;
      try {
        return { ok: true, ...(await trashProjectEntries(projectPath, relativePaths, { shell, confirm: () => Promise.resolve(true) })) };
      } catch (err) {
        return { ok: false, error: errorMessage(err) };
      }
    },
  };
}

/** The explorer's other actions, as in the window's Files tab, and search and replace. */
function explorerFiles({ refused, known, guard }: Scope): Pick<PhoneFiles, 'create' | 'duplicate' | 'paste' | 'timeline' | 'timelineDiff' | 'search' | 'replace'> {
  return {
    create: (projectPath, folderRelative, name, kind) => guard([projectPath], () => createProjectEntry(projectPath, folderRelative, name, kind)),
    duplicate: (projectPath, relativePath) => guard([projectPath], () => duplicateProjectEntry(projectPath, relativePath)),
    paste: (...[sourcePath, sourceRelative, targetPath, targetRelative, mode]: Parameters<PhoneFiles['paste']>) => guard([sourcePath, targetPath], () => pasteProjectEntry({ projectPath: sourcePath, relativePath: sourceRelative }, { projectPath: targetPath, folderRelative: targetRelative }, mode)),
    timeline: (projectPath, relativePath) => guard([projectPath], () => fileTimeline.getFileTimeline(projectPath, relativePath)),
    timelineDiff: (...[projectPath, relativePath, hash, repoPath, oldPath]: Parameters<PhoneFiles['timelineDiff']>) => guard([projectPath], () => fileTimeline.getFileTimelineDiff(projectPath, relativePath, hash, { repoPath, oldPath })),
    // Search and replace across one of the folders; a phone's new search stops its previous one.
    search: (projectPath, options, client) => (known(projectPath) ? projectSearch.search(projectPath, options, { caller: `phone:${client?.device?.id || 'phone'}` }) : refused),
    replace: (projectPath, options) => (known(projectPath) ? projectSearch.replace(projectPath, options) : refused),
  };
}

/**
 * File access for a phone, inside the folders `roots()` lists (project roots
 * and attached folders) and nowhere else, whatever root the phone names.
 * `readRoots()` are folders whose files a phone may also open and save,
 * without managing them (Claude's plans folder). `shell` (Electron's) moves
 * an item to the Trash. `uploadsDir` holds the files phones are uploading.
 */
export function createPhoneFiles({ roots, readRoots = () => [], shell, uploadsDir = null }: PhoneFilesDeps): PhoneFiles {
  const scope = createScope(roots, readRoots);
  return { ...readingFiles(scope), ...changingFiles(scope, shell, uploadsDir), ...explorerFiles(scope) };
}
