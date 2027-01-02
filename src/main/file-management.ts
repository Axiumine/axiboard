// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'fs';
import path from 'path';
import { resolveProjectEntry } from './project-files';
import { emptyWordDocument } from './documents/new-word';
import { copyEntry, inOrder, moveEntry } from './entry-copy';
import { topLevelPicks } from '../../shared/src/file-selection';
import { codeOf, messageOf } from '../common/unknown-values';

/** The Electron shell calls the file actions use. */
interface ManageShell {
  showItemInFolder(filePath: string): void;
  openPath(filePath: string): Promise<string> | string;
  trashItem(filePath: string): Promise<void> | void;
}

interface ManageDeps {
  shell: ManageShell;
  confirmTrash: (filePath: string, isDirectory: boolean) => Promise<boolean> | boolean;
}

interface TrashManyDeps {
  shell: Pick<ManageShell, 'trashItem'>;
  confirm: (entries: Array<{ rel: string; isDir: boolean }>) => Promise<boolean> | boolean;
}

export interface ManagedEntry {
  root: string;
  filePath: string;
  stat: fs.Stats;
}

export interface ManageResult {
  action: string;
  projectPath: string;
  relativePath: string;
  filePath: string;
  newFilePath?: string;
  newRelativePath?: string;
  cancelled?: boolean;
}

/** What manageProjectEntry is asked to do with the entry. */
export interface ManageRequest {
  action: string;
  newName: string | undefined;
}

/** The entry to paste: a path relative to a project folder. */
export interface PasteSource {
  projectPath: string;
  relativePath: string;
}

/** The folder to paste into: '' is the project folder itself. */
export interface PasteTarget {
  projectPath: string;
  folderRelative: string;
}

export interface TrashChange {
  action: 'trash';
  projectPath: string;
  relativePath: string;
  filePath: string;
}

export interface TrashManyResult {
  action: 'trash-many';
  projectPath: string;
  removed: string[];
  failed: Array<{ rel: string; error: string }>;
  changes: TrashChange[];
  cancelled?: boolean;
}

// Resolve the parent, not the leaf: renaming/trashing a symlink must act on
// the link itself. Parents still have to resolve inside the project.
function resolveManagedEntry(projectPath: string, relativePath: string): ManagedEntry {
  if (typeof relativePath !== 'string' || !relativePath || path.isAbsolute(relativePath)) {
    throw new Error('Invalid project-relative path');
  }
  const { root } = resolveProjectEntry(projectPath);
  const candidate = path.resolve(root, relativePath);
  if (candidate === root) throw new Error('The project folder itself cannot be changed');
  const { resolved: parent } = resolveProjectEntry(root, path.relative(root, path.dirname(candidate)));
  const filePath = path.join(parent, path.basename(candidate));
  const stat = fs.lstatSync(filePath);
  return { root, filePath, stat };
}

// The same file or folder, not only one at the same path. An item deleted and
// made again gets a new inode, but ext4 hands a freed inode number straight
// back, so the number alone cannot tell them apart: its creation time can,
// once the clock has moved on (a few milliseconds). Where the file system
// keeps no creation time it reads 0 on both sides and the inode decides;
// where Node has no statx it reads the change time, so an edit made during
// the question refuses too: the safe side.
function sameEntry(a: fs.Stats, b: fs.Stats): boolean {
  return a.ino === b.ino && a.dev === b.dev && a.birthtimeMs === b.birthtimeMs;
}

async function openFolder(shell: ManageShell, filePath: string, stat: fs.Stats): Promise<void> {
  if (!stat.isDirectory()) throw new Error('Not a folder');
  const error = await shell.openPath(filePath);
  if (error) throw new Error(error);
}

/** A name a file or a folder may be given: one, and not the folder or the one above. */
function isEntryName(name: unknown): name is string {
  return typeof name === 'string' && !!name.trim() && name !== '.' && name !== '..' && !/[/\\\0]/.test(name);
}

// lstat also catches dangling symlinks, which existsSync would miss.
function isTaken(filePath: string): boolean {
  try {
    fs.lstatSync(filePath);
    return true;
  } catch (err) {
    if (codeOf(err) !== 'ENOENT') throw err;
    return false;
  }
}

function renameEntry(result: ManageResult, newName: string | undefined): ManageResult {
  if (!isEntryName(newName)) throw new Error('Enter a file or folder name without path separators');
  const newFilePath = path.join(path.dirname(result.filePath), newName);
  if (newFilePath === result.filePath) return { ...result, cancelled: true };
  if (isTaken(newFilePath)) throw new Error('A file or folder with that name already exists');
  fs.renameSync(result.filePath, newFilePath);
  result.newFilePath = newFilePath;
  result.newRelativePath = path.join(path.dirname(result.relativePath), newName);
  return result;
}

/** To the Trash, after the question. */
async function trashEntry(result: ManageResult, stat: fs.Stats, { shell, confirmTrash }: ManageDeps): Promise<ManageResult> {
  const { projectPath, relativePath, filePath } = result;
  if (!(await confirmTrash(filePath, stat.isDirectory()))) return { ...result, cancelled: true };
  // A native confirmation is asynchronous. Recheck before acting in case
  // the item or one of its parents was replaced while the dialog was open.
  const current = resolveManagedEntry(projectPath, relativePath);
  if (current.filePath !== filePath || !sameEntry(current.stat, stat)) {
    throw new Error('The item changed while confirming. Refresh the files and try again.');
  }
  await shell.trashItem(filePath);
  return result;
}

export async function manageProjectEntry(projectPath: string, relativePath: string, { action, newName }: ManageRequest, { shell, confirmTrash }: ManageDeps): Promise<ManageResult> {
  const { filePath, stat } = resolveManagedEntry(projectPath, relativePath);
  const result: ManageResult = { action, projectPath, relativePath, filePath };
  switch (action) {
    case 'reveal':
      shell.showItemInFolder(filePath);
      return result;
    case 'open-folder':
      await openFolder(shell, filePath, stat);
      return result;
    case 'rename':
      return renameEntry(result, newName);
    case 'trash':
      return trashEntry(result, stat, { shell, confirmTrash });
    default:
      throw new Error('Unknown file action');
  }
}

/** An entry picked for the Trash, as it was before the question. */
interface Picked {
  rel: string;
  filePath: string;
  stat: fs.Stats;
}

const whyNotTrashed = (err: unknown): string => (codeOf(err) === 'ENOENT' ? 'No longer exists' : messageOf(err));

/** Moves one entry to the Trash, unless it changed during the question; what became of it goes into `result`. */
async function trashPicked(result: TrashManyResult, { rel, filePath, stat }: Picked, shell: TrashManyDeps['shell']): Promise<void> {
  const { projectPath } = result;
  try {
    const current = resolveManagedEntry(projectPath, rel);
    if (current.filePath !== filePath || !sameEntry(current.stat, stat)) {
      result.failed.push({ rel, error: 'Changed while confirming' });
      return;
    }
    await shell.trashItem(filePath);
    result.removed.push(rel);
    result.changes.push({ action: 'trash', projectPath, relativePath: rel, filePath });
  } catch (err) {
    result.failed.push({ rel, error: whyNotTrashed(err) });
  }
}

/**
 * Move several entries of a project folder to the Trash after one question.
 * A folder takes what is inside it, so ticked entries inside a ticked folder
 * are not trashed twice. Each entry is checked again after the question, as
 * manageProjectEntry does; one that cannot be moved does not stop the others.
 * Resolves { action: 'trash-many', projectPath, removed, failed, changes },
 * where `changes` are the single trash changes the views know how to follow.
 */
export async function trashProjectEntries(projectPath: string, relativePaths: string[], { shell, confirm }: TrashManyDeps): Promise<TrashManyResult> {
  if (!Array.isArray(relativePaths) || !relativePaths.length) throw new Error('Nothing to move to the Trash');
  const result: TrashManyResult = { action: 'trash-many', projectPath, removed: [], failed: [], changes: [] };
  const entries: Picked[] = [];
  for (const rel of topLevelPicks(relativePaths)) {
    try {
      const { filePath, stat } = resolveManagedEntry(projectPath, rel);
      entries.push({ rel, filePath, stat });
    } catch (err) {
      result.failed.push({ rel, error: whyNotTrashed(err) });
    }
  }
  if (!entries.length) return result;
  if (!(await confirm(entries.map(({ rel, stat }) => ({ rel, isDir: stat.isDirectory() }))))) return { ...result, cancelled: true };
  for (const entry of entries) await trashPicked(result, entry, shell);
  return result;
}

// The viewer panels also open files outside any project (plans, memory), so
// this takes an absolute path rather than a project-relative one. It only
// shows the item in its folder, so a renderer value can never launch a file.
export function revealFile(filePath: string, { shell }: { shell: Pick<ManageShell, 'showItemInFolder'> }): { filePath: string } {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw new Error('Invalid file path');
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) throw new Error('File does not exist');
  shell.showItemInFolder(resolved);
  return { filePath: resolved };
}

// Hand a viewer panel's file to the system share menu. Takes an absolute path,
// since those panels also open files outside any project, and only shares a
// file that exists.
export function shareFile(filePath: string, { share }: { share: (filePath: string) => void }): { filePath: string } {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw new Error('Invalid file path');
  let resolved: string;
  try {
    resolved = fs.realpathSync(filePath);
  } catch {
    throw new Error('The file does not exist');
  }
  if (!fs.statSync(resolved).isFile()) throw new Error('Not a file');
  share(resolved);
  return { filePath: resolved };
}

// --- Explorer actions: new file or folder, duplicate, copy / cut and paste ---

export function checkEntryName(name: unknown): void {
  if (typeof name !== 'string' || !name.trim() || name === '.' || name === '..' || /[/\\\0]/.test(name)) {
    throw new Error('Enter a file or folder name without path separators');
  }
}

export function entryExists(filePath: string): boolean {
  // lstat also catches dangling symlinks, which existsSync would miss.
  try {
    fs.lstatSync(filePath);
    return true;
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return false;
    throw err;
  }
}

/** The folder a new or pasted entry goes into: the root itself for ''. */
export function resolveTargetFolder(projectPath: string, folderRelative: string = ''): { root: string; folder: string } {
  if (typeof folderRelative !== 'string' || path.isAbsolute(folderRelative)) throw new Error('Invalid project-relative path');
  const { root, resolved } = resolveProjectEntry(projectPath, folderRelative);
  if (!fs.statSync(resolved).isDirectory()) throw new Error('Not a folder');
  return { root, folder: resolved };
}

/**
 * Create an empty file or a folder inside `folderRelative`. The name may hold
 * "/" to create the folders on the way (as an editor's New File does), each
 * part checked like a rename; nothing that already exists is touched.
 */
export function createProjectEntry(projectPath: string, folderRelative: string, name: string, kind: string): { action: string; kind: string; projectPath: string; relativePath: string; filePath: string } {
  if (kind !== 'file' && kind !== 'folder') throw new Error('Unknown kind of entry');
  if (typeof name !== 'string') throw new Error('Enter a name');
  const parts = name
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) throw new Error('Enter a name');
  parts.forEach(checkEntryName);
  const { root, folder } = resolveTargetFolder(projectPath, folderRelative);
  const filePath = path.join(folder, ...parts);
  if (entryExists(filePath)) throw new Error('A file or folder with that name already exists');
  const parent = path.dirname(filePath);
  fs.mkdirSync(parent, { recursive: true });
  // The folders on the way must still be inside the root once created.
  resolveProjectEntry(root, path.relative(root, parent));
  if (kind === 'folder') fs.mkdirSync(filePath);
  // A new Word document has to be one: an empty file would not open.
  else fs.writeFileSync(filePath, path.extname(filePath).toLowerCase() === '.docx' ? emptyWordDocument() : '', { flag: 'wx' });
  return { action: 'create', kind, projectPath, relativePath: path.relative(root, filePath), filePath };
}

/** "name copy.ext", then "name copy 2.ext", … in `folder`, as Finder and VS Code name a copy. */
export function copyName(folder: string, name: string, isDirectory: boolean): string {
  // extname is '' for ".env", so a dotfile keeps its whole name as the stem.
  const ext = isDirectory ? '' : path.extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  for (let n = 1; n < 10000; n++) {
    const number = n === 1 ? '' : ` ${n}`;
    const candidate = `${stem} copy${number}${ext}`;
    if (!entryExists(path.join(folder, candidate))) return candidate;
  }
  throw new Error('Could not find a free name for the copy');
}

/** A copy of a file or folder next to it. */
export async function duplicateProjectEntry(projectPath: string, relativePath: string): Promise<{ action: string; projectPath: string; relativePath: string; filePath: string; newFilePath: string; newRelativePath: string }> {
  const { root, filePath, stat } = resolveManagedEntry(projectPath, relativePath);
  const folder = path.dirname(filePath);
  return inOrder(folder, async () => {
    const newFilePath = path.join(folder, copyName(folder, path.basename(filePath), stat.isDirectory()));
    await copyEntry(filePath, newFilePath);
    return { action: 'duplicate', projectPath, relativePath, filePath, newFilePath, newRelativePath: path.relative(root, newFilePath) };
  });
}

/**
 * Paste an entry copied or cut in the file explorer into a folder, possibly
 * of another root (the project folder or an attached folder). A copy that
 * lands next to its own name gets a "copy" name; a move never replaces
 * anything. The answer has the old and new paths, for open editors. The work
 * does not stop the app, and two pastes into one folder run one after the other.
 */
export async function pasteProjectEntry(from: PasteSource, to: PasteTarget, mode: string): Promise<ManageResult & { newProjectPath: string }> {
  if (mode !== 'copy' && mode !== 'move') throw new Error('Unknown paste mode');
  const source = resolveManagedEntry(from.projectPath, from.relativePath);
  const { root, folder } = resolveTargetFolder(to.projectPath, to.folderRelative);
  const name = path.basename(source.filePath);
  const realSource = source.stat.isSymbolicLink() ? source.filePath : fs.realpathSync(source.filePath);
  if (source.stat.isDirectory() && (folder === realSource || folder.startsWith(realSource + path.sep))) {
    throw new Error('A folder cannot be pasted inside itself');
  }
  const result: ManageResult & { newProjectPath: string } = { action: mode, projectPath: from.projectPath, relativePath: from.relativePath, filePath: source.filePath, newProjectPath: to.projectPath };
  return inOrder(folder, async () => {
    let newFilePath = path.join(folder, name);
    if (mode === 'move') {
      if (newFilePath === source.filePath) return { ...result, cancelled: true };
      if (entryExists(newFilePath)) throw new Error(`"${name}" already exists in that folder`);
      await moveEntry(source.filePath, newFilePath);
    } else {
      if (entryExists(newFilePath)) newFilePath = path.join(folder, copyName(folder, name, source.stat.isDirectory()));
      await copyEntry(source.filePath, newFilePath);
    }
    return { ...result, newFilePath, newRelativePath: path.relative(root, newFilePath) };
  });
}
