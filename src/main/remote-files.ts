// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Folders and files for a phone. Choosing a folder, where the window would
// open the system's folder picker (browse-folder): the subfolders of one
// folder at a time. Listing, reading and saving files only inside a project's
// folder or a folder attached to one, with the same path checks as the
// window's file browser (project-files.js); the window's own save
// (save-file-for-panel) writes any path and stays off the phone.

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  manageProjectEntry, trashProjectEntries, createProjectEntry, duplicateProjectEntry, pasteProjectEntry,
  checkEntryName, entryExists, resolveTargetFolder,
} from './file-management';
import * as fileTimeline from './file-timeline';
import { findFilesByName } from './file-name-search';
import * as projectSearch from './project-search';
import type { ProjectEntry } from './project-files';
import { resolveProjectEntry, isViewableFile, previewType, readProjectFile, listProjectDirectory, MAX_PREVIEW_BYTES } from './project-files';

/** An Error from fs, which may carry a Node error code. */
type CodedError = Error & { code?: string };

/** The code of a caught error, when it has one. */
const errorCode = (err: unknown): string | undefined => (err as CodedError).code;
const errorMessage = (err: unknown): string => (err as Error).message;

/** The answer of every file action that did not work. */
interface Failure {
  ok: false;
  error: string;
  code?: string;
  version?: string;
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

/** One piece of an upload, as the phone sends it. */
interface UploadPiece {
  upload?: unknown;
  offset: number;
  base64?: string;
  last?: boolean;
  conflict?: string;
  abort?: boolean;
}

export interface UploadResult {
  ok: boolean;
  error?: string;
  aborted?: true;
  received?: number;
  relativePath?: string;
  name?: string;
  size?: number;
}

interface LocatedFile {
  root: string;
  relativePath: string;
}

interface LocateResult {
  ok: boolean;
  error?: string;
  root?: string;
  relativePath?: string;
  type?: 'directory' | 'file';
  choices?: LocatedFile[];
}

/** A folder of the project, with its real path. */
interface RealFolder {
  folder: string;
  real: string;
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
  list(projectPath: string, relativePath: string): Failure | { ok: true; entries: ProjectEntry[] };
  read(projectPath: string, relativePath: string): Failure | ({ ok: true } & object);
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

/** { path, parent, folders: [{ name, path }] } for an absolute path (home by default), or { error }. */
export function listFolders(dir: string = os.homedir(), { hidden = false }: { hidden?: boolean } = {}): { error: string } | { path: string; parent: string | null; folders: FolderEntry[] } {
  if (!path.isAbsolute(dir)) return { error: 'The path must be absolute' };
  const resolved = path.resolve(dir);
  let entries: fs.Dirent[];
  try {
    if (!fs.statSync(resolved).isDirectory()) return { error: 'Not a folder' };
    entries = fs.readdirSync(resolved, { withFileTypes: true });
  } catch (err) {
    return { error: errorCode(err) === 'ENOENT' ? 'Folder not found' : errorMessage(err) };
  }
  const folders: FolderEntry[] = [];
  for (const entry of entries) {
    if (!hidden && entry.name.startsWith('.')) continue;
    const full = path.join(resolved, entry.name);
    let isFolder = entry.isDirectory();
    // A link to a folder is a folder you can pick.
    if (!isFolder && entry.isSymbolicLink()) {
      try { isFolder = fs.statSync(full).isDirectory(); } catch {}
    }
    if (isFolder) folders.push({ name: entry.name, path: full });
  }
  folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  const parent = path.dirname(resolved);
  return { path: resolved, parent: parent === resolved ? null : parent, folders };
}

/** How long a drive has to answer: one of a server that is gone takes its time. */
const DRIVE_TIMEOUT_MS = 1500;
// The drives being asked. One that does not answer holds a thread of Node's few until Windows
// gives up on it: it is not asked again meanwhile, or browsing would stop every file operation.
const asked = new Map<string, Promise<boolean>>();

/** The drives of a Windows computer that answer, as folders: "C:\\", "D:\\"… */
export async function listDrives(access: (dir: string) => Promise<unknown> = (dir) => fs.promises.access(dir)): Promise<FolderEntry[]> {
  const letters = [...'CDEFGHIJKLMNOPQRSTUVWXYZ'];
  const there = await Promise.all(letters.map((letter) => new Promise<boolean>((resolve) => {
    const dir = `${letter}:\\`;
    let answer = asked.get(dir);
    if (!answer) {
      answer = access(dir).then(() => true, () => false).finally(() => asked.delete(dir));
      asked.set(dir, answer);
    }
    const timer = setTimeout(() => resolve(false), DRIVE_TIMEOUT_MS);
    void answer.then((found) => { clearTimeout(timer); resolve(found); });
  })));
  return letters.filter((_, i) => there[i]).map((letter) => ({ name: `${letter}:\\`, path: `${letter}:\\` }));
}

/**
 * listFolders for a phone. Windows has no folder above its drives: at the top
 * of one, the others come before its folders, or a phone could never leave it.
 */
export async function listFoldersForPhone(
  dir?: string, options: { hidden?: boolean } = {},
  { platform = process.platform, list = listFolders, drives = listDrives }: { platform?: NodeJS.Platform; list?: typeof listFolders; drives?: () => Promise<FolderEntry[]> } = {},
): Promise<ReturnType<typeof listFolders>> {
  const listing = list(dir, options);
  if (platform !== 'win32' || 'error' in listing || listing.parent !== null) return listing;
  const here = listing.path.toUpperCase();
  const others = (await drives()).filter((drive) => drive.path.toUpperCase() !== here);
  return { ...listing, folders: [...others, ...listing.folders] };
}

/**
 * A new empty folder `name` inside `dir`, the folder the phone's picker shows,
 * as New Folder does in the system's picker: { ok: true, path } or
 * { ok: false, error }. One name, not a path; nothing that exists is replaced.
 */
export function createFolder(dir: unknown, name: unknown): { ok: true; path: string } | Failure {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return { ok: false, error: 'The path must be absolute' };
  const folderName = typeof name === 'string' ? name.trim() : '';
  if (!folderName || folderName === '.' || folderName === '..' || /[/\\\0]/.test(folderName)) {
    return { ok: false, error: 'Enter a folder name without slashes' };
  }
  const parent = path.resolve(dir);
  try {
    if (!fs.statSync(parent).isDirectory()) return { ok: false, error: 'Not a folder' };
    const created = path.join(parent, folderName);
    fs.mkdirSync(created);
    return { ok: true, path: created };
  } catch (err) {
    const code = errorCode(err);
    if (code === 'ENOENT') return { ok: false, error: 'Folder not found' };
    if (code === 'EEXIST') return { ok: false, error: 'A file or folder with that name already exists' };
    if (code === 'EACCES' || code === 'EPERM') return { ok: false, error: 'No permission to create a folder here' };
    return { ok: false, error: errorMessage(err) };
  }
}

const sha1 = (data: string | Buffer): string => crypto.createHash('sha1').update(data).digest('hex');

/**
 * Replace the text of a file that already exists inside the project. With
 * `expectedVersion` (the sha1 the phone got when it read the file) the save
 * happens only if the file still has those bytes; otherwise nothing is
 * written and the answer says CHANGED, with the version now on disk.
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
    if (typeof expectedVersion === 'string') {
      const current = sha1(fs.readFileSync(resolved));
      if (current !== expectedVersion) return { ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: current };
    }
    fs.writeFileSync(resolved, content, 'utf8');
    return { ok: true, version: sha1(Buffer.from(content, 'utf8')) };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/** read-project-file without the desktop's own URLs, and with media small enough to send. */
export function readProjectFileForPhone(projectPath: string, relativePath: string, { maxMediaBytes = MAX_PHONE_MEDIA_BYTES }: { maxMediaBytes?: number } = {}): ({ ok: true } & object) | Failure {
  try {
    const { filePath, fileUrl, previewUrl, ...file } = readProjectFile(projectPath, relativePath, { withVersion: true });
    if (file.base64 && file.base64.length * 0.75 > maxMediaBytes) {
      return { ok: false, error: 'File is too large to send to the phone', code: 'PREVIEW_UNAVAILABLE' };
    }
    return { ok: true, ...file };
  } catch (err) {
    return { ok: false, error: errorMessage(err), code: errorCode(err) };
  }
}

// A download to the phone comes in pieces this big: one message each, well
// under the protocol's 16 MB frame limit once in base64.
const DOWNLOAD_CHUNK_BYTES = 2 * 1024 * 1024;

/**
 * A piece of any file inside the project, from byte `offset`, for a phone
 * that downloads it: { ok, size, modified, base64 }. The phone asks for the
 * next piece at the offset it got to, and stops if `size` or `modified`
 * change on the way (the file changed while it downloaded).
 */
export function readProjectFileChunk(projectPath: string, relativePath: string, offset: number = 0, { chunkBytes = DOWNLOAD_CHUNK_BYTES }: { chunkBytes?: number } = {}): { ok: true; size: number; modified: number; base64: string } | Failure {
  try {
    let resolved: string;
    try {
      ({ resolved } = resolveProjectEntry(projectPath, relativePath));
    } catch (err) {
      return { ok: false, error: errorCode(err) === 'ENOENT' ? 'The file does not exist' : errorMessage(err) };
    }
    // Checked before opening: opening a named pipe would wait for a writer.
    if (!fs.statSync(resolved).isFile()) return { ok: false, error: 'This is not a file' };
    const fd = fs.openSync(resolved, 'r');
    try {
      const stat = fs.fstatSync(fd);
      if (!Number.isInteger(offset) || offset < 0 || offset > stat.size) return { ok: false, error: 'The file changed on the computer' };
      const buffer = Buffer.alloc(Math.min(chunkBytes, stat.size - offset));
      const read = buffer.length ? fs.readSync(fd, buffer, 0, buffer.length, offset) : 0;
      return { ok: true, size: stat.size, modified: stat.mtimeMs, base64: buffer.subarray(0, read).toString('base64') };
    } finally {
      fs.closeSync(fd);
    }
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

// --- Uploads from a phone ---

// A phone sends a file a piece at a time (one message each, well under the
// protocol's frame limit). The pieces go into a part file under the data
// folder, named after the upload; the last one moves it into the project
// folder, so a file half sent never shows up there.
const UPLOAD_ID = /^[A-Za-z0-9_-]{16,64}$/;
// A part file nobody finished (the phone gave up, the app quit) goes after this long.
const STALE_UPLOAD_MS = 24 * 60 * 60 * 1000;
const UPLOAD_INTERRUPTED = 'The upload was interrupted. Try again.';

/** `name`, or "name (1).ext", "name (2).ext"… when `folder` has an entry of that name already. */
function freeEntryName(folder: string, name: string): string {
  if (!entryExists(path.join(folder, name))) return name;
  // extname is '' for ".env", so a dotfile keeps its whole name as the stem.
  const ext = path.extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  for (let n = 1; n < 10000; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!entryExists(path.join(folder, candidate))) return candidate;
  }
  throw new Error('Could not find a free name for the file');
}

function removeStaleUploads(dir: string, now: number = Date.now()): void {
  let names: string[];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names) {
    if (!name.endsWith('.part')) continue;
    const file = path.join(dir, name);
    try { if (now - fs.statSync(file).mtimeMs > STALE_UPLOAD_MS) fs.rmSync(file, { force: true }); } catch {}
  }
}

/** The part file into the folder: a rename, or a copy when the folder is on another volume. */
function moveIntoPlace(part: string, target: string): void {
  try {
    fs.renameSync(part, target);
  } catch (err) {
    if (errorCode(err) !== 'EXDEV') throw err;
    fs.copyFileSync(part, target);
    fs.rmSync(part, { force: true });
  }
}

/**
 * One piece of a file a phone uploads into `folderRelative` of the project,
 * as `name`. `piece` is { upload, offset, base64, last, conflict, abort }:
 * pieces come in order from offset 0, and a piece sent again (its answer got
 * lost) is written again at its offset. With `last` the file goes into the
 * folder: beside an entry of that name ('keep-both', the default, as
 * "name (1).ext") or in its place ('replace': the old file goes to the Trash
 * through `trash`; a folder is never replaced). `abort` drops what came so
 * far. Resolves { ok, received }, with { relativePath, name, size } after the
 * last piece, or { ok: false, error }.
 */
export async function uploadProjectFileChunk(projectPath: string, folderRelative: string, name: string, piece: UploadPiece | null | undefined, { uploadsDir, trash }: { uploadsDir: string; trash: (target: string) => Promise<void> | void }): Promise<UploadResult> {
  try {
    const { upload, offset, base64 = '', last = false, conflict = 'keep-both', abort = false } = (piece || {}) as UploadPiece;
    if (typeof upload !== 'string' || !UPLOAD_ID.test(upload)) return { ok: false, error: 'Invalid upload' };
    const part = path.join(uploadsDir, `${upload}.part`);
    if (abort) {
      fs.rmSync(part, { force: true });
      return { ok: true, aborted: true };
    }
    if (!Number.isInteger(offset) || offset < 0) return { ok: false, error: 'Invalid upload' };
    checkEntryName(name);
    const { root, folder } = resolveTargetFolder(projectPath, folderRelative);
    const data = Buffer.from(base64, 'base64');
    if (offset === 0) {
      fs.mkdirSync(uploadsDir, { recursive: true });
      removeStaleUploads(uploadsDir);
      fs.writeFileSync(part, data);
    } else {
      let fd: number;
      try {
        fd = fs.openSync(part, 'r+');
      } catch (err) {
        if (errorCode(err) === 'ENOENT') return { ok: false, error: UPLOAD_INTERRUPTED };
        return { ok: false, error: errorMessage(err) };
      }
      try {
        if (fs.fstatSync(fd).size < offset) return { ok: false, error: UPLOAD_INTERRUPTED };
        // A piece sent again replaces what it wrote the first time.
        fs.ftruncateSync(fd, offset);
        if (data.length) fs.writeSync(fd, data, 0, data.length, offset);
      } finally {
        fs.closeSync(fd);
      }
    }
    const received = offset + data.length;
    if (!last) return { ok: true, received };
    let target = path.join(folder, name);
    if (entryExists(target)) {
      if (conflict === 'replace') {
        if (fs.lstatSync(target).isDirectory()) return { ok: false, error: `A folder called "${name}" is already there` };
        await trash(target);
      } else {
        target = path.join(folder, freeEntryName(folder, name));
      }
    }
    moveIntoPlace(part, target);
    return { ok: true, received, relativePath: path.relative(root, target), name: path.basename(target), size: received };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/** `child` is `folder` or inside it (both real paths). */
const isInside = (folder: string, child: string): boolean => child === folder || child.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep);

// Uploads finished lately, by id: the last piece sent again (its answer got
// lost) gets the same answer instead of an interrupted upload.
const FINISHED_UPLOADS_KEPT = 100;

/**
 * File access for a phone, inside the folders `roots()` lists (project roots
 * and attached folders) and nowhere else, whatever root the phone names.
 * `readRoots()` are folders whose files a phone may also open and save,
 * without managing them (Claude's plans folder). `shell` (Electron's) moves
 * an item to the Trash. `uploadsDir` holds the files phones are uploading.
 */
export function createPhoneFiles({ roots, readRoots = () => [], shell, uploadsDir = null }: PhoneFilesDeps): PhoneFiles {
  const refused: Failure = { ok: false, error: 'Not a folder of a project' };
  const finishedUploads = new Map<unknown, UploadResult>();
  const known = (projectPath: unknown): projectPath is string => typeof projectPath === 'string' && roots().includes(projectPath);
  const readable = (projectPath: unknown): projectPath is string => known(projectPath) || (typeof projectPath === 'string' && readRoots().includes(projectPath));
  return {
    list(projectPath, relativePath) {
      if (!known(projectPath)) return refused;
      try { return { ok: true, entries: listProjectDirectory(projectPath, relativePath) }; } catch (err) { return { ok: false, error: errorMessage(err) }; }
    },
    read: (projectPath, relativePath) => (readable(projectPath) ? readProjectFileForPhone(projectPath, relativePath) : refused),
    /** Any file, not only one the phone can show: a piece of it, to download. */
    chunk: (projectPath, relativePath, offset) => (readable(projectPath) ? readProjectFileChunk(projectPath, relativePath, offset) : refused),
    save: (projectPath, relativePath, content, expectedVersion) => (readable(projectPath)
      ? saveProjectFile(projectPath, relativePath, content, expectedVersion) : refused),
    /**
     * Where a path a session mentions is, for a phone to open it: { ok, root,
     * relativePath, type } with `root` one of the folders above, as they are
     * listed. An absolute or ~/ path is taken as is; a relative one is looked
     * for in the session's folder (`cwd`), then in each folder. A relative
     * one that is not there (only a file's name, or the end of its path) is
     * the file whose path ends with it, in those folders; when there are
     * several, `choices` lists them all ({ root, relativePath }), the first
     * one being the answer itself.
     */
    async locate(filePath, cwd) {
      if (typeof filePath !== 'string' || !filePath.trim()) return { ok: false, error: 'No path' };
      const home = os.homedir();
      const wanted = filePath === '~' ? home : filePath.startsWith('~/') ? path.join(home, filePath.slice(2)) : filePath;
      const folders: RealFolder[] = [];
      for (const folder of [...roots(), ...readRoots()]) {
        try { folders.push({ folder, real: fs.realpathSync(folder) }); } catch {}
      }
      // The deepest folder first: a file of an attached folder inside the project opens there.
      folders.sort((a, b) => b.real.length - a.real.length);
      const candidates = path.isAbsolute(wanted) ? [wanted] : [
        ...(typeof cwd === 'string' && path.isAbsolute(cwd) ? [path.resolve(cwd, wanted)] : []),
        ...folders.map(({ folder }) => path.resolve(folder, wanted)),
      ];
      let outside = false;
      for (const candidate of candidates) {
        let real: string;
        try { real = fs.realpathSync(candidate); } catch { continue; }
        const match = folders.find(({ real: folder }) => isInside(folder, real));
        if (!match) { outside = true; continue; }
        const type = fs.statSync(real).isDirectory() ? 'directory' : 'file';
        return { ok: true, root: match.folder, relativePath: path.relative(match.real, real), type };
      }
      if (!path.isAbsolute(wanted) && !wanted.startsWith('~')) {
        const placed = await locateByName(wanted, cwd, folders);
        if (placed.length) return { ok: true, ...placed[0], type: 'file', ...(placed.length > 1 ? { choices: placed } : {}) };
      }
      return { ok: false, error: outside ? 'This file is outside the folders of your projects' : `${filePath} was not found` };
    },
    /**
     * Rename or move to the Trash. Revealing in Finder or opening a folder
     * would act on the Mac's screen, so they are not offered. The phone has
     * asked its user about the Trash already, so there is no dialog here.
     */
    async manage(projectPath, relativePath, action, newName) {
      if (!known(projectPath)) return refused;
      if (action !== 'rename' && action !== 'trash') return { ok: false, error: 'Unknown file action' };
      try {
        const result = await manageProjectEntry(projectPath, relativePath, action, newName, { shell, confirmTrash: async () => true });
        return { ok: true, ...result };
      } catch (err) {
        return { ok: false, error: errorMessage(err) };
      }
    },
    /** A piece of a file the phone uploads into a folder (uploadProjectFileChunk); the phone has asked about a replace already. */
    async upload(projectPath, folderRelative, name, piece) {
      if (!known(projectPath)) return refused;
      if (!uploadsDir) return { ok: false, error: 'This computer does not take uploads' };
      const id = piece?.upload;
      if (!piece?.abort && finishedUploads.has(id)) return finishedUploads.get(id) as UploadResult;
      const result = await uploadProjectFileChunk(projectPath, folderRelative, name, piece, { uploadsDir, trash: (p) => shell.trashItem(p) });
      if (result.ok && result.relativePath) {
        finishedUploads.set(id, result);
        if (finishedUploads.size > FINISHED_UPLOADS_KEPT) finishedUploads.delete(finishedUploads.keys().next().value);
      }
      return result;
    },
    /** Several entries to the Trash at once; the phone has asked its user already. */
    async trashMany(projectPath, relativePaths) {
      if (!known(projectPath)) return refused;
      try {
        return { ok: true, ...await trashProjectEntries(projectPath, relativePaths, { shell, confirm: async () => true }) };
      } catch (err) {
        return { ok: false, error: errorMessage(err) };
      }
    },
    // The explorer's other actions, as in the window's Files tab.
    create: (projectPath, folderRelative, name, kind) => guard([projectPath], () => createProjectEntry(projectPath, folderRelative, name, kind)),
    duplicate: (projectPath, relativePath) => guard([projectPath], () => duplicateProjectEntry(projectPath, relativePath)),
    paste: (sourcePath, sourceRelative, targetPath, targetRelative, mode) => guard([sourcePath, targetPath],
      () => pasteProjectEntry(sourcePath, sourceRelative, targetPath, targetRelative, mode)),
    timeline: (projectPath, relativePath) => guard([projectPath], () => fileTimeline.getFileTimeline(projectPath, relativePath)),
    timelineDiff: (projectPath, relativePath, hash, repoPath, oldPath) => guard([projectPath],
      () => fileTimeline.getFileTimelineDiff(projectPath, relativePath, hash, repoPath, oldPath)),
    // Search and replace across one of the folders; a phone's new search stops its previous one.
    search: (projectPath, options, client) => (known(projectPath)
      ? projectSearch.search(projectPath, options, { caller: `phone:${client?.device?.id || 'phone'}` }) : refused),
    replace: (projectPath, options) => (known(projectPath) ? projectSearch.replace(projectPath, options) : refused),
  };

  /**
   * The files of the folders whose path ends with `name`, as { root,
   * relativePath }: the session's folder first (when it is one of them or
   * inside one), then the folders in the order they are listed.
   */
  async function locateByName(name: string, cwd: unknown, folders: RealFolder[]): Promise<LocatedFile[]> {
    const listed = [...roots(), ...readRoots()];
    const searched: string[] = [];
    if (typeof cwd === 'string' && path.isAbsolute(cwd)) {
      try {
        const real = fs.realpathSync(cwd);
        if (folders.some(({ real: folder }) => isInside(folder, real))) searched.push(cwd);
      } catch {}
    }
    for (const folder of listed) if (folders.some(entry => entry.folder === folder)) searched.push(folder);
    const placed: LocatedFile[] = [];
    for (const match of await findFilesByName(name, searched)) {
      let real: string;
      try { real = fs.realpathSync(match.filePath); } catch { continue; }
      const owner = folders.find(({ real: folder }) => isInside(folder, real));
      if (owner) placed.push({ root: owner.folder, relativePath: path.relative(owner.real, real) });
    }
    return placed;
  }

  async function guard<T extends object>(paths: unknown[], fn: () => T | Promise<T>): Promise<Failure | ({ ok: true } & T)> {
    if (!paths.every(known)) return refused;
    try {
      return { ok: true, ...await fn() };
    } catch (err) {
      return { ok: false, error: errorMessage(err) };
    }
  }
}
