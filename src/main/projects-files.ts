// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of a project folder (projects.ts): the ones the page opens, the note, and the added files.

import fs from 'fs';
import path from 'path';
import { ADDED_FILES_DIR } from './project-layout';
import { GENERATED_NOTE, isWritten, NOTE_FILE } from './project-note';
import { recentFilesIn } from './recent-files';
import { PLAN_FILES } from './plan-migration';
import { isList, messageOf as errMessage } from '../common/unknown-values';
import { state } from './projects-state';
import { readTextOrEmpty, shown } from './projects-fs';
import type { ProjectRow } from './projects-types';

export const PLAN_FILE = 'plan.md';

// The plan (its phases with their items) and its todos are in the database
// since 1.6 (plan-store.ts), with no free text since 1.7: agents change them
// with Axiboard's tools (read_plan, update_plan), and the rules say to read
// them only when the user brings the plan or the todos up. plan.md, plan-tracker.md and todos.md are
// the files they were kept in before, moved once by plan-migration.ts; a phone
// still names them. memory.md is the agent's to create when it first needs it.
// note.md is the user's own notes pad (the Note button), made when first opened.
const PROJECT_FILES = ['plan.md', 'plan-tracker.md', 'todos.md', 'memory.md', 'note.md'];

export const hasNote = (root: string): boolean => isWritten(readTextOrEmpty(path.join(root, NOTE_FILE)));

/** A note that still holds only the title it was made with is emptied: the pad is the user's. */
function emptyUntouchedNote(filePath: string): void {
  try {
    if (GENERATED_NOTE.test(fs.readFileSync(filePath, 'utf8'))) fs.writeFileSync(filePath, '', 'utf8');
  } catch {
    /* a note that cannot be read stays as it is */
  }
}

/**
 * The phases and the todos are in the database once moved (plan-store.ts):
 * no file is made, or a session would read it as one written with the old
 * rules. The plan has no text: one sent for plan.md (an older phone) goes
 * into the project's note, not lost.
 */
function fileInDatabase(project: ProjectRow, name: string, content: unknown) {
  const filePath = path.join(project.root, name);
  if (name === PLAN_FILE && typeof content === 'string' && content.trim() && state.planMigration) {
    try {
      state.planMigration.addToNote(project, [{ heading: `plan.md sent on ${new Date().toISOString().slice(0, 10)}`, text: content }]);
    } catch (err) {
      return { error: errMessage(err) };
    }
  }
  return { ok: true, filePath, created: false, inDatabase: true };
}

/** The text a file starts with: the one given, nothing for the note, its title for the others. */
function firstText(project: ProjectRow, name: string, content: unknown): string {
  if (typeof content === 'string') return content;
  if (name === NOTE_FILE) return '';
  const label = name.replace(/\.md$/, '').replace(/-/g, ' ');
  return `# ${project.name} ${label}\n\n`;
}

/**
 * Create one of the agent-owned files when the user opens it from the page
 * before any session has. Only the known names, only when missing. The
 * agent's files start with their title; the note (note.md, there is one per
 * project) starts empty.
 */
export function createProjectFile(projectId: string, name: string, content?: unknown) {
  const project = state.db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  if (!PROJECT_FILES.includes(name)) return { error: `Not a project file: ${name}` };
  const filePath = path.join(project.root, name);
  if ((PLAN_FILES as readonly string[]).includes(name) && project.planStore === 'db') return fileInDatabase(project, name, content);
  if (fs.existsSync(filePath)) {
    if (name === NOTE_FILE) emptyUntouchedNote(filePath);
    return { ok: true, filePath, created: false };
  }
  try {
    fs.writeFileSync(filePath, firstText(project, name, content), 'utf8');
  } catch (err) {
    return { error: errMessage(err) };
  }
  return { ok: true, filePath, created: true };
}

interface AddedFile {
  name: string;
  relativePath: string;
  type: string;
  size: number;
  modified: string;
}

function addedFile(dirPath: string, name: string): AddedFile | null {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(path.join(dirPath, name));
  } catch {
    return null;
  }
  return { name, relativePath: path.join(ADDED_FILES_DIR, name), type: 'file', size: stat.size, modified: stat.mtime.toISOString() };
}

/** Files the user has dropped into this project's durable context folder. */
export function addedFilesAtRoot(root: string): { dirPath: string; files: AddedFile[] } {
  const dirPath = path.join(root, ADDED_FILES_DIR);
  let entries: fs.Dirent[] = [];
  try {
    if (!fs.lstatSync(dirPath).isDirectory()) return { dirPath, files: [] };
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    /* no folder yet: nothing was added */
  }
  const files: AddedFile[] = [];
  for (const entry of entries) {
    const file = entry.isFile() ? addedFile(dirPath, entry.name) : null;
    if (file) files.push(file);
  }
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return { dirPath, files };
}

/** The newest files in the project folder, by when each came (recent-files.ts), so a plan edited every hour does not crowd out a file added today. */
export async function listRecentProjectFiles(projectId: string, limit: unknown = 5) {
  const project = state.db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  const { files } = await recentFilesIn(project.root, Math.max(1, Math.min(50, Number(limit) || 5)));
  return { ok: true, files: files.map(({ addedMs, ...file }) => ({ ...file, added: new Date(addedMs).toISOString() })) };
}

export function listAddedFiles(projectId: string) {
  const project = state.db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  return { ok: true, ...addedFilesAtRoot(project.root) };
}

/** Pick a non-destructive destination such as "brief (2).pdf" on collisions. */
function uniqueAddedFilePath(dirPath: string, name: string): string {
  const first = path.join(dirPath, name);
  if (!fs.existsSync(first)) return first;
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 2; ; n++) {
    const candidate = path.join(dirPath, `${stem} (${n})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
}

/** Make <project>/added-files if it is missing; why it cannot take files (not a regular folder, or out of the project), or null. */
async function addedFilesFolderProblem(root: string, dirPath: string): Promise<string | null> {
  await fs.promises.mkdir(dirPath, { recursive: true });
  if (!(await fs.promises.lstat(dirPath)).isDirectory()) return `${ADDED_FILES_DIR} must be a regular folder`;
  const [rootReal, dirReal] = await Promise.all([fs.promises.realpath(root), fs.promises.realpath(dirPath)]);
  return path.dirname(dirReal) === rootReal ? null : `${ADDED_FILES_DIR} must be inside the project folder`;
}

/** What one call added, and what it could not. */
interface Adding {
  root: string;
  added: string[];
  errors: string[];
}

const adding = (root: string): Adding => ({ root, added: [], errors: [] });

/** Copy one dropped file into the project's added files. */
async function addDropped(into: Adding, source: string, label: string): Promise<void> {
  const dirPath = path.join(into.root, ADDED_FILES_DIR);
  try {
    if (!(await fs.promises.lstat(source)).isFile()) {
      into.errors.push(`${label}: Only files can be added`);
      return;
    }
    const problem = await addedFilesFolderProblem(into.root, dirPath);
    if (problem) {
      into.errors.push(`${label}: ${problem}`);
      return;
    }
    const destination = uniqueAddedFilePath(dirPath, label);
    await fs.promises.copyFile(source, destination, fs.constants.COPYFILE_EXCL);
    into.added.push(path.basename(destination));
  } catch (err) {
    into.errors.push(`${label}: ${errMessage(err)}`);
  }
}

/** The answer of both ways of adding files; the views are told when something was added. */
function added({ root, added: names, errors }: Adding) {
  if (names.length) state.notifyRendererProjectsChanged();
  return { ok: true, ...addedFilesAtRoot(root), added: names, errors };
}

/** One dropped path, once: what is not an absolute path is told as an error. */
async function addRaw(into: Adding, raw: unknown, seen: Set<string>): Promise<void> {
  const source = typeof raw === 'string' && path.isAbsolute(raw) ? path.resolve(raw) : '';
  if (!source) {
    const given: unknown = raw || 'File';
    into.errors.push(`${path.basename(shown(given)) || 'File'}: Source path must be absolute`);
    return;
  }
  if (seen.has(source)) return;
  seen.add(source);
  await addDropped(into, source, path.basename(source) || shown(raw));
}

/**
 * Copy dropped files into <project>/added-files without overwriting anything.
 * Source paths come from Electron's webUtils.getPathForFile; main still
 * validates every one before touching the project folder.
 */
export async function addProjectFiles(projectId: string, sourcePaths: unknown) {
  const project = state.db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  if (!isList(sourcePaths) || !sourcePaths.length) return { error: 'No files were dropped' };

  const into = adding(project.root);
  const seen = new Set<string>();
  for (const raw of sourcePaths) await addRaw(into, raw, seen);
  return added(into);
}

const isPlainName = (name: unknown): name is string => typeof name === 'string' && !!name && name !== '.' && name !== '..' && !name.includes('\0') && path.basename(name) === name && !name.includes('\\');

async function writeAdded(into: Adding, name: string, bytes: Buffer): Promise<void> {
  const dirPath = path.join(into.root, ADDED_FILES_DIR);
  try {
    const problem = await addedFilesFolderProblem(into.root, dirPath);
    if (problem) into.errors.push(`${name}: ${problem}`);
    else {
      const destination = uniqueAddedFilePath(dirPath, name);
      // 'wx' fails rather than overwrite, as COPYFILE_EXCL does for dropped files.
      await fs.promises.writeFile(destination, bytes, { flag: 'wx' });
      into.added.push(path.basename(destination));
    }
  } catch (err) {
    into.errors.push(`${name}: ${errMessage(err)}`);
  }
}

/**
 * Put uploaded bytes into <project>/added-files under a base name, with the
 * same rules and answer as addProjectFiles: nothing is overwritten (a clash
 * becomes "name (2).ext"), the folder must be a real one inside the project.
 */
export async function addProjectFileBytes(projectId: string, name: unknown, bytes: unknown) {
  const project = state.db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  if (!Buffer.isBuffer(bytes)) return { error: 'No file was sent' };
  if (!isPlainName(name)) return { error: 'The name must be a file name without folders' };
  const into = adding(project.root);
  await writeAdded(into, name, bytes);
  return added(into);
}
