// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories of a project (projects.ts): the Git tab's boundary, the state of the attached folders, and the project
// folder as a repository of its own.
//
// A project folder the user put under Git is one of the Git tab's
// repositories, first and called "project". It counts only with a .git entry
// of its own (a folder, or a file for a worktree): a project folder inside
// some other repository (a home kept in Git) is not one, or every action would
// land on that other repository.

import fs from 'fs';
import path from 'path';
import { ENV_FILE_NAME } from '../../shared/src/env-files-model';
import { isInside, realOrResolved } from './real-path';
import { REPOS_DIR } from './project-layout';
import { readRepositories } from './git-overview';
import { messageOf as errMessage } from '../common/unknown-values';
import { git, state } from './projects-state';
import { isDirectory } from './projects-fs';
import { LEGACY_ENV_FILE_NAME } from './projects-env';
import type { ProjectFolderRow, ProjectRow } from './projects-types';
import { fileText, type FileText } from './text-bytes';

// The block Axiboard keeps in the .gitignore of a project folder that is a Git
// repository: the project's own local files and the repositories inside it.
const GITIGNORE_FILE = '.gitignore';
const GITIGNORE_START = "# axiboard:managed start (the project folder's local files and the repositories inside it; kept by Axiboard)";
const GITIGNORE_END = '# axiboard:managed end';
/** What a project folder's Git tab calls it. */
const PROJECT_REPO_LABEL = 'project';

/** An attached folder, or the project folder when it is a repository (project: true). */
type GitFolder = ProjectFolderRow & { project?: boolean };

function hasGitEntry(dir: string): boolean {
  try {
    fs.lstatSync(path.join(dir, '.git'));
    return true;
  } catch {
    return false;
  }
}

/** Whether the project folder is a Git repository of its own. */
function projectRootIsRepo(project: ProjectRow | null | undefined): boolean {
  const root: unknown = project?.root;
  return typeof root === 'string' && path.isAbsolute(root) && hasGitEntry(root);
}

/**
 * The project's repositories for the Git tab: the project folder first when it
 * is a repository, then the attached folders in their order. A project folder
 * also attached is listed once, as the attached folder (its path is the one
 * its settings are kept under).
 */
export function projectGitFolders(projectId: string): GitFolder[] {
  const project = state.db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  const attached = state.db.listProjectFolders(projectId);
  if (!projectRootIsRepo(project)) return attached;
  const root = realOrResolved(project.root);
  const same = attached.find((folder) => realOrResolved(folder.path) === root) || null;
  const first: GitFolder = same ? { ...same, project: true } : { projectId, path: project.root, mode: 'in-place', sourcePath: null, branch: null, sortOrder: -1, project: true };
  return [first, ...attached.filter((folder) => folder !== same)];
}

// Every Git call re-checks one of these boundaries before doing anything with
// folderPath: a folderPath argument from the renderer is only ever used once it
// exactly matches a path they returned themselves.

/** Throws when folderPath is not attached to projectId (the Knowledge tab's boundary too). */
export function requireAttachedFolder(projectId: string, folderPath: string): ProjectFolderRow {
  if (!state.db.getProject(projectId)) throw new Error('Project not found');
  const folder = state.db.listProjectFolders(projectId).find((item) => item.path === folderPath);
  if (!folder) throw new Error('Repository is not attached to this project');
  return folder;
}

/**
 * The boundary of every Git call: one of projectGitFolders(projectId), by its
 * exact path (the project folder only while it is a repository of its own).
 * Throws like requireAttachedFolder otherwise.
 */
export function requireGitFolder(projectId: string, folderPath: string): GitFolder {
  const folders = projectGitFolders(projectId);
  const folder = folders.find((item) => item.path === folderPath);
  if (!folder) throw new Error('Repository is not attached to this project');
  return folder;
}

/** One name of a path as a .gitignore pattern holds it: its special characters and its last spaces escaped. */
function escapedName(name: string): string {
  const escaped = name.replace(/[\\*?[\]!#]/g, '\\$&');
  let end = escaped.length;
  while (end > 0 && escaped[end - 1] === ' ') end -= 1;
  return escaped.slice(0, end) + '\\ '.repeat(escaped.length - end);
}

/** A path as an anchored .gitignore pattern for a folder: /a/b c/ with its special characters escaped. */
function gitignoreFolderPattern(rel: string): string {
  return `/${rel.split('/').map(escapedName).join('/')}/`;
}

/** What the project folder's .gitignore block leaves out: its local files, repos/ and every attached folder inside it. */
function projectGitignoreLines(project: ProjectRow): string[] {
  const lines = [`/${ENV_FILE_NAME}`, `/${LEGACY_ENV_FILE_NAME}`, `/${REPOS_DIR}/`];
  const root = realOrResolved(project.root);
  const repos = path.join(root, REPOS_DIR);
  for (const folder of state.db.listProjectFolders(project.id)) {
    const real = realOrResolved(folder.path);
    if (real === root || !isInside(real, root) || isInside(real, repos)) continue;
    const pattern = gitignoreFolderPattern(path.relative(root, real).split(path.sep).join('/'));
    if (!lines.includes(pattern)) lines.push(pattern);
  }
  return lines;
}

/** The .gitignore as it is, empty when there is none; null when it is to be left alone (a link, or it cannot be read). */
function currentGitignore(file: string): FileText | null {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(file);
  } catch {
    return fileText(Buffer.alloc(0));
  }
  if (!stat.isFile()) return null;
  try {
    return fileText(fs.readFileSync(file));
  } catch {
    return null;
  }
}

function withoutBlock(text: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() === GITIGNORE_START);
  if (start < 0) return text;
  let end = lines.findIndex((line, i) => i > start && line.trim() === GITIGNORE_END);
  if (end < 0) end = start;
  return [...lines.slice(0, start), ...lines.slice(end + 1)].join('\n');
}

/**
 * Keep the block of the project folder's .gitignore that leaves out its local
 * files and the repositories inside it. The block goes first, so a rule of the
 * user's after it can take a file back; the rest of the file is kept as it is.
 * Written only when the folder is a repository and the block changed; a
 * .gitignore that is a link is left alone. Returns whether it wrote.
 */
export function ensureProjectGitignore(project: ProjectRow): boolean {
  if (!projectRootIsRepo(project)) return false;
  const file = path.join(project.root, GITIGNORE_FILE);
  const read = currentGitignore(file);
  if (read === null) return false;
  const { text, into, bytes } = read;
  const block = into([GITIGNORE_START, ...projectGitignoreLines(project), GITIGNORE_END].join('\n'));
  const tail = withoutBlock(text).replace(/^\n+/, '');
  const rest = tail ? `\n${tail}` : '';
  const next = `${block}\n${rest}`;
  if (next === text) return false;
  try {
    fs.writeFileSync(file, bytes(next));
  } catch (err) {
    state.log.error?.(`[projects] could not write ${file}`, errMessage(err));
    return false;
  }
  return true;
}

// --- Live git state of attached folders ---
// A worktree's branch is stored when it is attached, but an in-place folder is
// on whatever its owner has checked out right now, so the renderer asks for
// this and shows it beside the folder. Cached per path so a page that
// re-renders often does not shell out to git each time.
const GIT_STATUS_TTL_MS = 30 * 1000;
const gitStatusCache = new Map<string, { at: number; status: Record<string, unknown> }>(); // folder path → { at, status }

/** { git: false } | { git: true, branch, dirty, ahead, behind } for one folder, cached briefly. */
export async function folderGitInfo(folderPath: string, { force = false }: { force?: boolean } = {}): Promise<Record<string, unknown>> {
  const cached = gitStatusCache.get(folderPath);
  if (!force && cached && Date.now() - cached.at < GIT_STATUS_TTL_MS) return cached.status;
  let status: Record<string, unknown> = { git: false };
  try {
    if (await git.isGitRepo(folderPath)) status = { git: true, ...(await git.status(folderPath)) };
  } catch (err) {
    state.log.info?.('[projects] git status failed for', folderPath, errMessage(err));
  }
  gitStatusCache.set(folderPath, { at: Date.now(), status });
  return status;
}

/** { ok, byPath: { [folderPath]: folderGitInfo(folderPath) } } for every folder of a project. */
export async function folderGitStatus(projectId: string, { force = false }: { force?: boolean } = {}) {
  if (!state.db.getProject(projectId)) throw new Error('Project not found');
  const byPath: Record<string, Record<string, unknown>> = {};
  await Promise.all(
    state.db.listProjectFolders(projectId).map(async (folder) => {
      byPath[folder.path] = await folderGitInfo(folder.path, { force });
    }),
  );
  return { ok: true, byPath };
}

/** { ok, path, git } for the project folder: whether it is a Git repository of its own. */
export function projectFolderGit(projectId: string) {
  const project = state.db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  return { ok: true, path: project.root, git: projectRootIsRepo(project) };
}

/** Put the project folder under Git (git init, no commit) with its .gitignore block. */
export async function initProjectGit(projectId: string) {
  const project = state.db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  if (!isDirectory(project.root)) return { ok: false, error: `The project folder is missing: ${project.root}` };
  if (projectRootIsRepo(project)) return { ok: false, error: 'The project folder is already a Git repository' };
  try {
    await git.run(['init'], project.root);
  } catch (err) {
    return { ok: false, error: errMessage(err) };
  }
  ensureProjectGitignore(project);
  gitStatusCache.delete(project.root);
  return { ok: true, path: project.root };
}

function keepGitignore(projectId: string): void {
  const project = state.db.getProject(projectId);
  if (project) ensureProjectGitignore(project);
}

/** Detailed, read-only Git information for the project's repositories (projectGitFolders). */
export async function projectGitInfo(projectId: string, { patient = false }: { patient?: boolean } = {}) {
  const folders = projectGitFolders(projectId);
  if (folders[0]?.project) keepGitignore(projectId);
  const read = (...args: unknown[]) => git.snapshot(...args);
  const repositories = await readRepositories(folders, { projectLabel: PROJECT_REPO_LABEL, read, patient });
  // Whether the project folder is a repository: the History offers git init there when it is not.
  const { path: rootPath, git: rootGit } = projectFolderGit(projectId);
  return { ok: true, repositories, projectFolder: { path: rootPath, git: rootGit } };
}
