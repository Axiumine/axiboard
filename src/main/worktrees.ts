// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees.js — the Worktrees tab: every git worktree of a project's repositories.
//
// A project attaches folders. Each one is a repository, sits inside one, or
// (like a workspace folder) holds several side by side. This module finds
// those repositories, lists their worktrees with `git worktree list`, and runs
// the tab's actions on them.
//
// Every action re-checks that the path it was handed is a worktree of one of
// the project's repositories, so the renderer can never point git at a folder
// of its own choosing.
//
// The commands run after creating or before removing a worktree come from the
// project's Worktrees settings only, never from a file in a repository:
// opening a repository runs nothing.
//
// Like projects.js this is a singleton initialised with init(ctx) so tests can
// hand it a fake db.

import cp from 'child_process';
import type { ChildProcessByStdio } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Readable } from 'stream';
import { buildPtyEnv } from './pty-env';

// --- Shapes of what this module is handed or reads ---

/** What the project tables hold for a project (db.getProject). */
interface ProjectRow {
  root: string;
}

/** An attached folder of a project (db.listProjectFolders). */
interface ProjectFolder {
  path: string;
  mode?: string | null;
  sourcePath?: string | null;
  branch?: string | null;
}

interface WorktreeDb {
  getProject(projectId: string): ProjectRow | null | undefined;
  listProjectFolders(projectId: string): ProjectFolder[];
  getSetting(key: string): unknown;
  setSetting(key: string, value: unknown): unknown;
}

/** The answer of a projects.js action: an error, or what the action returns. */
interface ActionResult {
  error?: string;
  [key: string]: unknown;
}

interface WorktreeProjects {
  realOrResolved(p: string): string;
  isInside(child: string, parent: string): boolean;
  copyEnvFiles(source: string, target: string, names: string[]): { copied: string[]; skipped: string[] };
  registerWorktreeFolder(projectId: string, spec: { path: string; sourcePath: string; branch?: string }): Promise<ActionResult>;
  detachFolder(projectId: string, folderPath: string): Promise<ActionResult>;
  moveFolderPath(projectId: string, fromPath: string, toPath: string): Promise<unknown>;
  attachFolder(projectId: string, spec: { path: string; mode: string }): Promise<ActionResult>;
}

interface WorktreeLog {
  info?(...args: unknown[]): void;
  error?(...args: unknown[]): void;
}

export interface WorktreeInitContext {
  db: WorktreeDb;
  log?: WorktreeLog;
  projects: WorktreeProjects;
  commandEnv?: () => NodeJS.ProcessEnv;
  codexHome?: () => string;
}

/** One entry of `git worktree list` (git.worktreeList). */
export interface GitWorktree {
  path: string;
  head: string;
  branch: string;
  detached: boolean;
  bare: boolean;
  locked: boolean;
  lockReason: string;
  prunable: boolean;
  prunableReason: string;
  isMain?: boolean;
}

interface GitCommit {
  hash: string;
  time: number;
  subject: string;
}

interface GitStatus {
  dirty: boolean;
  ahead: number | null;
  behind: number | null;
  changed?: string[];
}

interface GitSnapshot {
  git: boolean;
  changes?: unknown[];
  branch: string;
  detached: boolean;
  head: string;
  operation: unknown;
  ahead: number | null;
  behind: number | null;
  stats: unknown;
  commits?: unknown[];
}

interface GitBranches {
  local: Array<{ name: string; head: string; upstream: string }>;
  remote: Array<{ name: string; remote: string; head: string }>;
}

interface WorktreeAddOptions {
  createBranch?: boolean;
  startPoint?: string;
  track?: boolean;
  detach?: boolean;
}

// git.js is still CommonJS and may be replaced by its typed version at any time:
// a typed require reads only the functions this module calls, at call time.
interface GitApi {
  run(args: string[], cwd: string): Promise<string>;
  isGitRepo(dir: string): Promise<boolean>;
  gitCommonDir(dir: string): Promise<string>;
  status(dir: string, opts?: { withPaths?: boolean }): Promise<GitStatus>;
  lastCommit(dir: string): Promise<GitCommit | null>;
  worktreeList(dir: string): Promise<GitWorktree[]>;
  listBranches(repo: string): Promise<GitBranches>;
  defaultBranch(repo: string): Promise<string>;
  isValidBranchName(repo: string, name: string): Promise<boolean>;
  branchExists(repo: string, name: string): Promise<boolean>;
  worktreeAdd(repo: string, targetPath: string, branch: string, options?: WorktreeAddOptions): Promise<void>;
  worktreeRemove(repo: string, targetPath: string, opts?: { force?: boolean; prune?: boolean }): Promise<void>;
  worktreeLock(repo: string, targetPath: string, reason?: string): Promise<void>;
  worktreeUnlock(repo: string, targetPath: string): Promise<void>;
  worktreeMove(repo: string, fromPath: string, toPath: string): Promise<void>;
  worktreePrune(repo: string): Promise<unknown[]>;
  worktreeRepair(repo: string, paths?: string[]): Promise<string>;
  deleteBranch(repo: string, name: string, opts?: { force?: boolean }): Promise<void>;
  mergedBranches(repo: string, base: string): Promise<string[]>;
  isDirtyWorktreeError(err: unknown): boolean;
  isUnmergedBranchError(err: unknown): boolean;
  snapshot(dir: string, opts?: { commitLimit?: number }): Promise<GitSnapshot>;
  unpushedCommits(dir: string, opts?: { fallbackBase?: string }): Promise<unknown>;
  fileDiff(dir: string, filePath: string): Promise<Record<string, unknown>>;
}
const git = require('./git') as GitApi;

const SETTINGS_PREFIX = 'worktrees:';
export const DEFAULT_PATH_TEMPLATE = '$BASE_PATH.worktrees/$REF_NAME';
const START_OPTIONS = new Set(['none', 'claude', 'codex', 'opencode', 'terminal']);
const SORT_ORDERS = new Set(['default', 'modifiedDesc', 'modifiedAsc', 'createdDesc', 'createdAsc', 'nameAsc', 'nameDesc', 'changesFirst']);
// Changed files looked at for a worktree's last modification; past these, the rest are left out.
const MODIFIED_STAT_LIMIT = 500;
const CREATE_MODES = new Set(['new', 'existing', 'remote', 'detached']);
const PATTERN_MAX = 50;
const PATTERN_LENGTH_MAX = 200;
const COMMAND_LENGTH_MAX = 2000;
const LOCK_REASON_MAX = 200;

// Looking for repositories inside an attached folder that is not one.
const SCAN_DEPTH = 3;
const SCAN_MAX_DIRS = 3000;
const SCAN_MAX_REPOS = 40;
const SCAN_SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'vendor', 'target', 'venv', '__pycache__']);
// Hidden folders are skipped, except the ones tools keep worktrees in.
const SCAN_HIDDEN = new Set(['.claude', '.codex', '.repos', '.worktrees']);
/** What the project folder's own repository is called, as in the other Git views. */
const PROJECT_REPO_NAME = 'project';

// Copying files a fresh checkout lacks (.env, local config).
const COPY_SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', 'vendor', 'dist', 'build']);
const COPY_MAX_ENTRIES = 50000;

const HOOK_TIMEOUT_MS = 15 * 60 * 1000;
const HOOK_OUTPUT_MAX = 4000;
const HOOK_KILL_GRACE_MS = 3000;
const HOOK_PIPE_WAIT_MS = 500;
const STATUS_CONCURRENCY = 6;

let db: WorktreeDb;
let log: WorktreeLog;
let projects: WorktreeProjects;
let commandEnv: () => NodeJS.ProcessEnv;
let codexHome: () => string;

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function init(ctx: WorktreeInitContext): void {
  db = ctx.db;
  log = ctx.log || console;
  projects = ctx.projects;
  // The environment user commands run in; main strips Electron's own variables.
  commandEnv = ctx.commandEnv || (() => buildPtyEnv(process.env));
  codexHome = ctx.codexHome || (() => process.env.CODEX_HOME || path.join(os.homedir(), '.codex'));
}

// --- Paths ---

function isDirectory(p: string): boolean {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function samePath(a: string, b: string): boolean {
  return projects.realOrResolved(a) === projects.realOrResolved(b);
}

function expandHome(p: string): string {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~' + path.sep)) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** A path the user typed: ~ expanded, relative to base, and absolute. */
function resolveUserPath(value: unknown, base: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return '';
  return path.resolve(base, expandHome(text));
}

// --- Settings ---

function cleanPatterns(value: unknown): string[] {
  const list: unknown[] = Array.isArray(value) ? value : String(value || '').split('\n');
  const out: string[] = [];
  for (const item of list) {
    const pattern = typeof item === 'string' ? item.trim().replace(/\\/g, '/') : '';
    if (!pattern || pattern.length > PATTERN_LENGTH_MAX) continue;
    // Patterns are relative to the repository and stay inside it.
    if (path.posix.isAbsolute(pattern) || /^[A-Za-z]:/.test(pattern) || pattern.split('/').includes('..')) continue;
    if (!out.includes(pattern)) out.push(pattern);
    if (out.length >= PATTERN_MAX) break;
  }
  return out;
}

function cleanCommand(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, COMMAND_LENGTH_MAX) : '';
}

/** A project's Worktrees settings, cleaned. */
export interface WorktreeSettings {
  pathTemplate: string;
  copyPatterns: string[];
  copyIgnores: string[];
  postCreateCmd: string;
  preRemoveCmd: string;
  startAfterCreate: string;
  sortOrder: string;
  collapsedGroups: string[];
}

export function normalizeSettings(raw?: unknown): WorktreeSettings {
  const source: Record<string, unknown> = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const template = typeof source.pathTemplate === 'string' && source.pathTemplate.trim()
    ? source.pathTemplate.trim().slice(0, 500)
    : DEFAULT_PATH_TEMPLATE;
  return {
    pathTemplate: template,
    copyPatterns: cleanPatterns(source.copyPatterns),
    copyIgnores: cleanPatterns(source.copyIgnores),
    postCreateCmd: cleanCommand(source.postCreateCmd),
    preRemoveCmd: cleanCommand(source.preRemoveCmd),
    startAfterCreate: typeof source.startAfterCreate === 'string' && START_OPTIONS.has(source.startAfterCreate) ? source.startAfterCreate : 'none',
    sortOrder: typeof source.sortOrder === 'string' && SORT_ORDERS.has(source.sortOrder) ? source.sortOrder : 'default',
    collapsedGroups: Array.isArray(source.collapsedGroups)
      ? source.collapsedGroups.filter((id): id is string => typeof id === 'string' && id.length < 1000).slice(0, 100)
      : [],
  };
}

function requireProject(projectId: string): ProjectRow {
  const project = db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  return project;
}

export function getSettings(projectId: string) {
  requireProject(projectId);
  return { ok: true, settings: normalizeSettings(db.getSetting(SETTINGS_PREFIX + projectId)), defaults: normalizeSettings({}) };
}

export function setSettings(projectId: string, patch?: unknown) {
  requireProject(projectId);
  const current = normalizeSettings(db.getSetting(SETTINGS_PREFIX + projectId));
  const next = normalizeSettings({ ...current, ...(patch && typeof patch === 'object' ? patch as Record<string, unknown> : {}) });
  db.setSetting(SETTINGS_PREFIX + projectId, next);
  return { ok: true, settings: next };
}

function settingsFor(projectId: string): WorktreeSettings {
  return normalizeSettings(db.getSetting(SETTINGS_PREFIX + projectId));
}

// --- Finding the project's repositories ---

function hasGitEntry(dir: string): boolean {
  try { fs.lstatSync(path.join(dir, '.git')); return true; } catch { return false; }
}

/** Whether the project folder is a Git repository of its own (a .git entry there, as projects.js reads it). */
function projectRootIsRepo(project: ProjectRow): boolean {
  return typeof project.root === 'string' && path.isAbsolute(project.root) && hasGitEntry(project.root);
}

/** Whether a worktree is the project folder, while that is a repository of its own. */
function isProjectFolder(project: ProjectRow, worktreePath: string): boolean {
  return projectRootIsRepo(project) && samePath(worktreePath, project.root);
}

/**
 * The folders the project's repositories are looked for in: the attached
 * ones, and the project folder first when it is a repository of its own (and
 * not attached as well). The project folder is not searched for repositories
 * inside it: those are the attached folders under repos/.
 */
function discoveryFolders(project: ProjectRow, folders: ProjectFolder[]): ProjectFolder[] {
  if (!projectRootIsRepo(project) || folders.some(f => samePath(f.path, project.root))) return folders;
  return [{ path: project.root, mode: 'in-place' }, ...folders];
}

/**
 * Repositories inside a folder that is not one: every directory with a .git
 * entry (a folder for a clone, a file for a worktree), at most SCAN_DEPTH
 * levels down. A repository found is not searched further: its own
 * worktrees come from git.
 */
export function findNestedRepos(root: string): string[] {
  const found: string[] = [];
  const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  let visited = 0;
  while (queue.length && visited < SCAN_MAX_DIRS && found.length < SCAN_MAX_REPOS) {
    const { dir, depth } = queue.shift() as { dir: string; depth: number };
    visited += 1;
    if (depth > 0 && hasGitEntry(dir)) { found.push(dir); continue; }
    if (depth >= SCAN_DEPTH) continue;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      // A symlink's dirent is not a directory, so links are never followed.
      if (!entry.isDirectory() || SCAN_SKIP.has(entry.name)) continue;
      if (entry.name.startsWith('.') && !SCAN_HIDDEN.has(entry.name)) continue;
      queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
    }
  }
  return found;
}

/**
 * The project's repositories, one per shared .git directory: an attached
 * worktree and the clone it came from are the same repository.
 * [{ commonDir, dirs, attachedFolders, nested }]
 */
interface RepoGroup {
  commonDir: string;
  dirs: string[];
  attachedFolders: string[];
  nested: boolean;
}

interface RepoCandidate {
  dir: string;
  folder: string;
  nested: boolean;
  commonDir?: string | null;
}

async function discoverRepos(folders: ProjectFolder[]): Promise<RepoGroup[]> {
  const candidates: RepoCandidate[] = [];
  for (const folder of folders) {
    if (!isDirectory(folder.path)) continue;
    if (await git.isGitRepo(folder.path)) candidates.push({ dir: folder.path, folder: folder.path, nested: false });
    else for (const dir of findNestedRepos(folder.path)) candidates.push({ dir, folder: folder.path, nested: true });
  }
  await Promise.all(candidates.map(async (candidate) => {
    try { candidate.commonDir = projects.realOrResolved(await git.gitCommonDir(candidate.dir)); } catch { candidate.commonDir = null; }
  }));
  const groups = new Map<string, RepoGroup>();
  for (const candidate of candidates) {
    if (!candidate.commonDir) continue;
    let group = groups.get(candidate.commonDir);
    if (!group) {
      group = { commonDir: candidate.commonDir, dirs: [], attachedFolders: [], nested: true };
      groups.set(candidate.commonDir, group);
    }
    group.dirs.push(candidate.dir);
    if (!group.attachedFolders.includes(candidate.folder)) group.attachedFolders.push(candidate.folder);
    if (!candidate.nested) group.nested = false;
  }
  return [...groups.values()];
}

/** What made a worktree, from where it sits. */
export function worktreeKind(worktree: GitWorktree, mainPath: string, project: ProjectRow, folder?: ProjectFolder | null): string {
  if (worktree.isMain) return 'main';
  const real = projects.realOrResolved(worktree.path);
  const inside = (dir: string) => projects.isInside(real, projects.realOrResolved(dir));
  if (folder?.mode === 'worktree' || inside(path.join(project.root, 'repos'))) return 'axiboard';
  if (/[\\/]\.claude[\\/]worktrees[\\/]/.test(real)) return 'claude';
  if (inside(path.join(codexHome(), 'worktrees'))) return 'codex';
  if (inside(mainPath.replace(/\.git$/i, '') + '.worktrees') || /[\\/]\.(worktrees|repos)[\\/]/.test(real)) return 'classic';
  return 'other';
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** The folder created first in a worktree: its .git entry. */
function createdAt(worktreePath: string): number | null {
  try {
    const stat = fs.lstatSync(path.join(worktreePath, '.git'));
    return stat.birthtimeMs || stat.ctimeMs || null;
  } catch {
    return null;
  }
}

/**
 * When a worktree was last worked on: the latest of its last commit, a file
 * changed since (from git status), and its creation. A deleted file leaves no
 * time to read and is not counted.
 */
function lastModifiedAt(worktreePath: string, changed: string[] | undefined, last: GitCommit | null, created: number | null): number | null {
  let latest = Math.max(last?.time || 0, created || 0);
  for (const relative of (changed || []).slice(0, MODIFIED_STAT_LIMIT)) {
    try {
      latest = Math.max(latest, fs.lstatSync(path.join(worktreePath, relative)).mtimeMs);
    } catch {}
  }
  return latest || null;
}

async function describeWorktree(project: ProjectRow, folders: ProjectFolder[], mainPath: string, worktree: GitWorktree) {
  const exists = isDirectory(worktree.path);
  const folder = folders.find(f => samePath(f.path, worktree.path)) || null;
  const info = {
    ...worktree,
    exists,
    kind: worktreeKind(worktree, mainPath, project, folder),
    attached: !!folder,
    // The project folder itself (a repository of its own): never attached,
    // detached, moved or removed from here.
    projectFolder: isProjectFolder(project, worktree.path),
    attachedMode: folder?.mode || null,
    // The path as the project stored it, which can differ from git's real path
    // (a symlink, /var vs /private/var); the renderer matches folders and
    // session cwds against both.
    attachedPath: folder && folder.path !== worktree.path ? folder.path : null,
    dirty: null as boolean | null,
    ahead: null as number | null,
    behind: null as number | null,
    lastCommit: null as GitCommit | null,
    created: null as number | null,
    modified: null as number | null,
  };
  if (!exists || worktree.bare) return info;
  const [status, last] = await Promise.all([git.status(worktree.path, { withPaths: true }).catch(() => null), git.lastCommit(worktree.path)]);
  if (status) {
    info.dirty = status.dirty;
    info.ahead = status.ahead;
    info.behind = status.behind;
  }
  info.lastCommit = last;
  info.created = createdAt(worktree.path);
  info.modified = lastModifiedAt(worktree.path, status?.changed, last, info.created);
  return info;
}

/** The name a repository goes by: its main checkout's folder, without .git for a bare one. */
function repositoryName(mainPath: string): string {
  return path.basename(mainPath).replace(/\.git$/i, '') || mainPath;
}

async function describeRepository(project: ProjectRow, folders: ProjectFolder[], group: RepoGroup) {
  let list: GitWorktree[];
  try {
    list = await git.worktreeList(group.dirs[0]);
  } catch (err) {
    return {
      id: group.commonDir, commonDir: group.commonDir, name: repositoryName(path.dirname(group.commonDir)),
      mainPath: group.dirs[0], bare: false, nested: group.nested, attachedFolders: group.attachedFolders,
      error: messageOf(err), worktrees: [] as Awaited<ReturnType<typeof describeWorktree>>[],
    };
  }
  const mainPath = list[0].path;
  const worktrees = await mapLimit(list, STATUS_CONCURRENCY, item => describeWorktree(project, folders, mainPath, item));
  // The project folder's own repository goes by "project", as in the other Git views.
  const isProject = isProjectFolder(project, mainPath);
  return {
    id: group.commonDir,
    commonDir: group.commonDir,
    name: isProject ? PROJECT_REPO_NAME : repositoryName(mainPath),
    ...(isProject ? { project: true } : {}),
    mainPath,
    bare: !!list[0].bare,
    nested: group.nested,
    attachedFolders: group.attachedFolders,
    worktrees,
  };
}

/** Every repository of the project with its worktrees and their state. */
export async function listProjectWorktrees(projectId: string) {
  const project = requireProject(projectId);
  const folders = db.listProjectFolders(projectId);
  const groups = await discoverRepos(discoveryFolders(project, folders));
  const repositories = await Promise.all(groups.map(group => describeRepository(project, folders, group)));
  // The project folder's repository first, the others by name.
  const rank = (repo: object) => ('project' in repo && repo.project ? 0 : 1);
  repositories.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.mainPath.localeCompare(b.mainPath));
  return { ok: true, repositories, settings: settingsFor(projectId), homeDir: os.homedir() };
}

// --- The boundary every action goes through ---

/**
 * The project's repository that path is a worktree of (any of its worktrees
 * names it). Throws when the path belongs to no repository of the project.
 */
export interface RepositoryContext {
  project: ProjectRow;
  folders: ProjectFolder[];
  group: RepoGroup;
  list: GitWorktree[];
  mainPath: string;
  worktree: GitWorktree;
}

export async function requireProjectRepository(projectId: string, somePath: unknown): Promise<RepositoryContext> {
  const project = requireProject(projectId);
  const target = typeof somePath === 'string' && somePath ? path.resolve(somePath) : '';
  if (!target) throw new Error('A worktree path is required');
  const folders = db.listProjectFolders(projectId);
  for (const group of await discoverRepos(discoveryFolders(project, folders))) {
    let list: GitWorktree[];
    try { list = await git.worktreeList(group.dirs[0]); } catch { continue; }
    const worktree = list.find(item => samePath(item.path, target));
    if (worktree) return { project, folders, group, list, mainPath: list[0].path, worktree };
  }
  throw new Error('That folder is not a worktree of this project\'s repositories');
}

/** Like requireProjectRepository, also refusing the main worktree unless allowMain. */
export async function requireProjectWorktree(projectId: string, worktreePath: unknown, { allowMain = false }: { allowMain?: boolean } = {}): Promise<RepositoryContext & { folder: ProjectFolder | null }> {
  const context = await requireProjectRepository(projectId, worktreePath);
  if (context.worktree.isMain && !allowMain) throw new Error('The main worktree cannot be changed here');
  if (!allowMain && isProjectFolder(context.project, context.worktree.path)) throw new Error('The project folder cannot be changed here');
  const folder = context.folders.find(f => samePath(f.path, context.worktree.path)) || null;
  return { ...context, folder };
}

// --- Create ---

/** A branch name as a folder name: slashes and odd characters become "-". */
export function refFolderName(ref: unknown): string {
  return String(ref || '')
    .replace(/[\\/]+/g, '-')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|-+$/g, '')
    .slice(0, 80);
}

export function renderPathTemplate(template: string, vars: Record<string, string | undefined>): string {
  return template.replace(/\$(BASE_PATH|BASE_ROOT|BASE_NAME|REF_NAME|INDEX|PROJECT_ROOT)/g, (_m: string, name: string) => vars[name] ?? '');
}

/**
 * Where a new worktree goes by default: the template filled in, with a
 * number added (or $INDEX counted up) until the folder is free.
 */
export function suggestPathFor(template: string, { mainPath, ref, projectRoot }: { mainPath: string; ref: unknown; projectRoot: string }): string {
  const base = mainPath.replace(/\.git$/i, '') || mainPath;
  const vars: Record<string, string> = {
    BASE_PATH: base,
    BASE_ROOT: path.dirname(base),
    BASE_NAME: path.basename(base),
    REF_NAME: refFolderName(ref) || 'worktree',
    PROJECT_ROOT: projectRoot,
  };
  const counted = template.includes('$INDEX');
  for (let index = 1; index < 1000; index += 1) {
    let candidate = renderPathTemplate(template, { ...vars, INDEX: String(index) });
    if (!counted && index > 1) candidate = `${candidate.replace(/[\\/]+$/, '')}-${index}`;
    candidate = resolveUserPath(candidate, vars.BASE_ROOT);
    if (!fs.existsSync(candidate)) return candidate;
  }
  throw new Error('Could not find a free folder for the worktree');
}

export async function suggestWorktreePath(projectId: string, repoPath: unknown, ref: unknown) {
  const context = await requireProjectRepository(projectId, repoPath);
  const settings = settingsFor(projectId);
  return { ok: true, path: suggestPathFor(settings.pathTemplate, { mainPath: context.mainPath, ref, projectRoot: context.project.root }) };
}

/** Branches to pick from in the create dialog, and which worktree holds each. */
export async function listRepoBranches(projectId: string, repoPath: unknown) {
  const context = await requireProjectRepository(projectId, repoPath);
  const branches = await git.listBranches(context.mainPath);
  const checkedOut: Record<string, string> = {};
  for (const item of context.list) if (item.branch) checkedOut[item.branch] = item.path;
  return {
    ok: true,
    local: branches.local,
    remote: branches.remote,
    checkedOut,
    defaultBranch: await git.defaultBranch(context.mainPath),
    mainBranch: context.list[0].branch || '',
  };
}

function ensureParentDirs(target: string, name: string): void {
  let parent = target;
  for (const part of name.split('/').slice(0, -1)) {
    parent = path.join(parent, part);
    try { fs.mkdirSync(parent); } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err; }
    const stat = fs.lstatSync(parent);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unsafe destination directory');
  }
}

function isSymlink(p: string): boolean {
  try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; }
}

function matchesAny(relative: string, patterns: string[]): boolean {
  return patterns.some(pattern => path.posix.matchesGlob(relative, pattern.replace(/\/+$/, '')));
}

/**
 * Copy what the patterns match from the main worktree into a new one: files
 * git does not check out (.env, local config). A matching directory is copied
 * whole, minus what the ignores match. Nothing that already exists in the new
 * worktree is overwritten, and links are copied as links, never followed.
 */
export function copyMatchingFiles(source: string, target: string, patterns: string[], ignores: string[] = []): { copied: string[]; skipped: string[] } {
  const copied: string[] = [];
  const skipped: string[] = [];
  if (!patterns.length || !isDirectory(source)) return { copied, skipped };
  const pending: string[] = [''];
  let seen = 0;
  while (pending.length && seen < COPY_MAX_ENTRIES) {
    const relativeDir = pending.pop() as string;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(path.join(source, relativeDir), { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      seen += 1;
      if (entry.name === '.git') continue;
      const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      if (matchesAny(relative, ignores)) continue;
      const isDir = entry.isDirectory();
      const isLink = entry.isSymbolicLink();
      if (matchesAny(relative, patterns) && (isDir || isLink || entry.isFile())) {
        const from = path.join(source, ...relative.split('/'));
        const to = path.join(target, ...relative.split('/'));
        if (fs.existsSync(to) || isSymlink(to)) { skipped.push(relative); continue; }
        try {
          ensureParentDirs(target, relative);
          if (isLink) fs.symlinkSync(fs.readlinkSync(from), to);
          else if (isDir) {
            // The ignores apply inside a folder copied whole too.
            const filter = (src: string) => !matchesAny(path.relative(source, src).split(path.sep).join('/'), ignores);
            fs.cpSync(from, to, { recursive: true, force: false, errorOnExist: false, verbatimSymlinks: true, filter });
          } else {
            fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
            fs.chmodSync(to, fs.statSync(from).mode & 0o777);
          }
          copied.push(relative);
        } catch (err) {
          log.error?.(`[worktrees] could not copy ${relative} into ${target}`, err);
          skipped.push(relative);
        }
        continue;
      }
      if (isDir && !COPY_SKIP_DIRS.has(entry.name)) pending.push(relative);
    }
  }
  copied.sort();
  return { copied, skipped };
}

/**
 * Create a worktree. spec: { repoPath, mode: new|existing|remote|detached,
 * branch, startPoint, remoteBranch, path, attach, copyEnv: [names] }.
 * The post-create command is not run here: the renderer runs it next with
 * runPostCreate, so it can show that step on its own.
 */
export interface CreateWorktreeSpec {
  repoPath?: string;
  mode?: string;
  branch?: string;
  startPoint?: string;
  remoteBranch?: string;
  path?: string;
  attach?: boolean;
  copyEnv?: string[];
}

export async function createWorktree(projectId: string, spec: CreateWorktreeSpec = {}) {
  const context = await requireProjectRepository(projectId, spec.repoPath);
  const { mainPath, project } = context;
  const mode = spec.mode;
  if (typeof mode !== 'string' || !CREATE_MODES.has(mode)) return { error: 'Pick what the worktree checks out' };
  let branch = typeof spec.branch === 'string' ? spec.branch.trim() : '';
  const startPoint = typeof spec.startPoint === 'string' ? spec.startPoint.trim() : '';
  let options: WorktreeAddOptions;
  if (mode === 'new') {
    if (!await git.isValidBranchName(mainPath, branch)) return { error: `Not a valid branch name: ${branch || '(empty)'}` };
    if (await git.branchExists(mainPath, branch)) return { error: `A branch named ${branch} already exists: pick it under Existing branch` };
    options = { createBranch: true, startPoint };
  } else if (mode === 'existing') {
    if (!branch || !await git.branchExists(mainPath, branch)) return { error: `No local branch named ${branch || '(empty)'}` };
    const holder = context.list.find(item => item.branch === branch);
    if (holder) return { error: `${branch} is already checked out in ${holder.path}` };
    options = { createBranch: false };
  } else if (mode === 'remote') {
    const remoteBranch = typeof spec.remoteBranch === 'string' ? spec.remoteBranch.trim() : '';
    const remote = (await git.listBranches(mainPath)).remote.find(item => item.name === remoteBranch);
    if (!remote) return { error: `No remote branch named ${remoteBranch || '(empty)'}` };
    if (!branch) branch = remoteBranch.slice(remote.remote.length + 1);
    if (!await git.isValidBranchName(mainPath, branch)) return { error: `Not a valid branch name: ${branch || '(empty)'}` };
    if (await git.branchExists(mainPath, branch)) return { error: `A local branch named ${branch} already exists: pick it under Existing branch` };
    options = { createBranch: true, startPoint: remoteBranch, track: true };
  } else {
    branch = '';
    options = { detach: true, startPoint: startPoint || 'HEAD' };
  }

  const settings = settingsFor(projectId);
  const base = path.dirname(mainPath);
  const target = spec.path
    ? resolveUserPath(spec.path, base)
    : suggestPathFor(settings.pathTemplate, { mainPath, ref: branch || startPoint || 'detached', projectRoot: project.root });
  if (fs.existsSync(target) && !(isDirectory(target) && fs.readdirSync(target).length === 0)) {
    return { error: `${target} already exists` };
  }
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    await git.worktreeAdd(mainPath, target, branch, options);
  } catch (err) {
    return { error: messageOf(err) };
  }
  log.info?.(`[worktrees] created ${target} (${branch || 'detached'}) from ${mainPath}`);

  // A checkout has tracked files only: bring across what the settings name
  // and the .env files the user ticked.
  const fromPatterns = copyMatchingFiles(mainPath, target, settings.copyPatterns, settings.copyIgnores);
  const env = projects.copyEnvFiles(mainPath, target, Array.isArray(spec.copyEnv) ? spec.copyEnv : []);
  const copied = [...new Set([...fromPatterns.copied, ...env.copied.map(name => name.split(path.sep).join('/'))])].sort();

  const warnings: string[] = [];
  let attached = false;
  if (spec.attach) {
    const result = await projects.registerWorktreeFolder(projectId, { path: target, sourcePath: mainPath, branch });
    if (result.error) warnings.push(`Not attached to the project: ${result.error}`);
    else attached = true;
  }
  return {
    ok: true,
    worktree: { path: target, branch, mainPath },
    attached,
    copied,
    warnings,
    postCreateCmd: settings.postCreateCmd,
  };
}

// --- User commands ---

function hookEnv(context: RepositoryContext, worktree: GitWorktree): Record<string, string> {
  return {
    AXIBOARD_WORKTREE: worktree.path,
    AXIBOARD_MAIN_WORKTREE: context.mainPath,
    AXIBOARD_BRANCH: worktree.branch || '',
  };
}

/**
 * Run a command the user set, in a login shell so their PATH (npm, pnpm…) is
 * there even when the app was opened from the Dock. Resolves with
 * { ok, code, timedOut, output } where output is the last few thousand
 * characters of stdout and stderr together.
 */
export interface UserCommandResult {
  ok: boolean;
  code: number | null;
  timedOut: boolean;
  output: string;
}

export function runUserCommand(command: string, cwd: string, extraEnv: Record<string, string> = {}, { timeoutMs = HOOK_TIMEOUT_MS }: { timeoutMs?: number } = {}): Promise<UserCommandResult> {
  return new Promise((resolve) => {
    const isWindows = process.platform === 'win32';
    const file = isWindows ? (process.env.ComSpec || 'cmd.exe') : (process.env.SHELL || '/bin/sh');
    const args = isWindows ? ['/d', '/s', '/c', command] : ['-lc', command];
    let output = '';
    let timedOut = false;
    let settled = false;
    const timers: NodeJS.Timeout[] = [];
    const finish = (result: { ok: boolean; code: number | null }) => {
      if (settled) return;
      settled = true;
      timers.forEach(clearTimeout);
      resolve({ ...result, timedOut, output: output.trim() });
    };
    let child: ChildProcessByStdio<null, Readable, Readable>;
    try {
      child = cp.spawn(file, args, {
        cwd,
        env: { ...commandEnv(), ...extraEnv },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsVerbatimArguments: isWindows,
        // Its own process group, so a timeout stops what the shell started too.
        detached: !isWindows,
      });
    } catch (err) {
      resolve({ ok: false, code: null, timedOut: false, output: messageOf(err) });
      return;
    }
    const signal = (name: NodeJS.Signals) => {
      try { if (isWindows) child.kill(); else process.kill(-(child.pid as number), name); } catch {}
    };
    const keep = (chunk: Buffer | string) => { output = (output + chunk.toString()).slice(-HOOK_OUTPUT_MAX); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    timers.push(setTimeout(() => {
      timedOut = true;
      signal('SIGTERM');
      // A command that ignores SIGTERM is killed, and the caller is answered
      // either way: a dialog must never wait on it forever.
      timers.push(setTimeout(() => signal('SIGKILL'), HOOK_KILL_GRACE_MS));
      timers.push(setTimeout(() => finish({ ok: false, code: null }), HOOK_KILL_GRACE_MS + HOOK_PIPE_WAIT_MS));
    }, timeoutMs));
    child.on('error', (err: Error) => { output += `\n${err.message}`; finish({ ok: false, code: null }); });
    // The shell can exit while something it left in the background still
    // holds the pipes open: answer shortly after the exit, not when they close.
    child.on('exit', (code: number | null) => {
      timers.push(setTimeout(() => finish({ ok: code === 0 && !timedOut, code }), HOOK_PIPE_WAIT_MS));
    });
    child.on('close', (code: number | null) => finish({ ok: code === 0 && !timedOut, code }));
  });
}

function hookFailure(label: string, result: UserCommandResult): string {
  const why = result.timedOut ? 'timed out' : (result.code === null ? 'could not start' : `exited with code ${result.code}`);
  return `The ${label} command ${why}`;
}

/** Run the post-create command in a worktree the tab just made. */
export async function runPostCreate(projectId: string, worktreePath: unknown) {
  const context = await requireProjectWorktree(projectId, worktreePath);
  const command = settingsFor(projectId).postCreateCmd;
  if (!command) return { ok: true, skipped: true };
  const result = await runUserCommand(command, context.worktree.path, hookEnv(context, context.worktree));
  if (!result.ok) return { error: hookFailure('post-create', result), output: result.output };
  return { ok: true, output: result.output };
}

// --- Remove ---

/**
 * Remove a worktree. Options: force (lose local changes), unlock (a locked
 * one), deleteBranch / forceDeleteBranch. A dirty worktree is refused with
 * dirty: true before anything runs, so the caller can ask. The pre-remove
 * command runs next and a failure keeps the worktree.
 */
export interface RemoveWorktreeOptions {
  force?: boolean;
  unlock?: boolean;
  skipPreRemove?: boolean;
  deleteBranch?: boolean;
  forceDeleteBranch?: boolean;
}

export async function removeWorktree(projectId: string, worktreePath: unknown, opts: RemoveWorktreeOptions = {}) {
  const context = await requireProjectWorktree(projectId, worktreePath);
  const { worktree, mainPath, folder } = context;
  if (worktree.locked && !opts.unlock) {
    return { error: `The worktree is locked${worktree.lockReason ? `: ${worktree.lockReason}` : ''}`, locked: true };
  }
  const exists = isDirectory(worktree.path);
  if (exists && !opts.force) {
    const status = await git.status(worktree.path).catch(() => null);
    if (status?.dirty) return { error: 'The worktree has uncommitted changes', dirty: true };
  }
  const command = settingsFor(projectId).preRemoveCmd;
  if (exists && command && !opts.skipPreRemove) {
    const result = await runUserCommand(command, worktree.path, hookEnv(context, worktree));
    if (!result.ok) {
      return { error: `${hookFailure('pre-remove', result)}: the worktree was kept`, hookFailed: true, output: result.output };
    }
  }
  if (worktree.locked) await git.worktreeUnlock(mainPath, worktree.path);
  try {
    // Only this worktree: a prune would also drop the records of others whose
    // folder is missing for now (moved by hand, on a drive not mounted).
    if (exists) await git.worktreeRemove(mainPath, worktree.path, { force: !!opts.force, prune: false });
    else await removeMissingRecord(context);
  } catch (err) {
    if (worktree.locked) await git.worktreeLock(mainPath, worktree.path, worktree.lockReason).catch(() => {});
    return { error: messageOf(err), dirty: git.isDirtyWorktreeError(err) };
  }
  log.info?.(`[worktrees] removed ${worktree.path}`);
  // The project row goes too, with any cwd that pointed into it.
  if (folder) await projects.detachFolder(projectId, folder.path);

  const result = { ok: true, branch: worktree.branch, branchDeleted: false, branchError: null as string | null, unmerged: false };
  if (opts.deleteBranch && worktree.branch) {
    try {
      await git.deleteBranch(mainPath, worktree.branch, { force: !!opts.forceDeleteBranch });
      result.branchDeleted = true;
    } catch (err) {
      result.branchError = messageOf(err);
      result.unmerged = git.isUnmergedBranchError(err);
    }
  }
  return result;
}

/**
 * Drop git's record of one worktree whose folder is gone. Newer git does this
 * with worktree remove; an older one refuses, so the record's own folder under
 * .git/worktrees (the one whose gitdir file points at this worktree) goes.
 */
async function removeMissingRecord(context: RepositoryContext): Promise<void> {
  const { mainPath, worktree, group } = context;
  try {
    await git.worktreeRemove(mainPath, worktree.path, { force: true, prune: false });
    return;
  } catch {}
  const adminRoot = path.join(group.commonDir, 'worktrees');
  const expected = path.join(worktree.path, '.git');
  for (const name of fs.readdirSync(adminRoot)) {
    const admin = path.join(adminRoot, name);
    let gitdir = '';
    try { gitdir = fs.readFileSync(path.join(admin, 'gitdir'), 'utf8').trim(); } catch { continue; }
    if (!samePath(path.resolve(admin, gitdir), expected)) continue;
    fs.rmSync(admin, { recursive: true, force: true });
    return;
  }
  throw new Error('Could not find git\'s record of that worktree');
}

/** Delete a branch no worktree has checked out (after "not fully merged"). */
export async function deleteBranch(projectId: string, repoPath: unknown, branch: unknown, { force = false }: { force?: boolean } = {}) {
  const context = await requireProjectRepository(projectId, repoPath);
  const name = typeof branch === 'string' ? branch.trim() : '';
  if (!name || !await git.branchExists(context.mainPath, name)) return { error: `No local branch named ${name || '(empty)'}` };
  const holder = context.list.find(item => item.branch === name);
  if (holder) return { error: `${name} is checked out in ${holder.path}` };
  try {
    await git.deleteBranch(context.mainPath, name, { force: !!force });
  } catch (err) {
    return { error: messageOf(err), unmerged: git.isUnmergedBranchError(err) };
  }
  return { ok: true };
}

/**
 * Worktrees whose branch is already merged into base (default: the
 * repository's default branch). Each says whether it can go now: it must
 * exist, be clean and not be locked.
 */
export async function mergedWorktrees(projectId: string, repoPath: unknown, base?: unknown) {
  const context = await requireProjectRepository(projectId, repoPath);
  const baseRef = (typeof base === 'string' && base.trim()) || await git.defaultBranch(context.mainPath);
  if (!baseRef) return { error: 'This repository has no main or master branch: pick a base branch' };
  let merged: Set<string>;
  try { merged = new Set(await git.mergedBranches(context.mainPath, baseRef)); } catch (err) { return { error: messageOf(err) }; }
  const remotes = (await git.listBranches(context.mainPath)).remote;
  const remote = remotes.find(item => item.name === baseRef);
  const baseLocal = remote ? baseRef.slice(remote.remote.length + 1) : baseRef;
  const candidates = context.list.filter(item => !item.isMain && item.branch && merged.has(item.branch) && item.branch !== baseLocal);
  // A branch with no commits of its own (its reflog holds only its creation)
  // is most likely a worktree just made, not finished work: the renderer does
  // not tick it. Without a reflog, a branch still at the base's tip counts.
  const baseTip = await git.run(['rev-parse', '--verify', '--quiet', `${baseRef}^{commit}`], context.mainPath).catch(() => '');
  const isFresh = async (item: GitWorktree): Promise<boolean> => {
    const log = await git.run(['log', '-g', '--format=%H', `refs/heads/${item.branch}`, '--'], context.mainPath).catch(() => null);
    if (log) return log.split('\n').filter(Boolean).length <= 1;
    return !!baseTip && item.head === baseTip;
  };
  const worktrees = await mapLimit(candidates, STATUS_CONCURRENCY, async (item) => {
    const exists = isDirectory(item.path);
    const status = exists ? await git.status(item.path).catch(() => null) : null;
    const dirty = !!status?.dirty;
    let reason = '';
    if (!exists) reason = 'Folder missing: prune it instead';
    else if (item.locked) reason = 'Locked';
    else if (dirty) reason = 'Uncommitted changes';
    return { path: item.path, branch: item.branch, exists, dirty, locked: item.locked, eligible: !reason, reason, fresh: await isFresh(item) };
  });
  return { ok: true, base: baseRef, worktrees };
}

// --- Maintenance ---

export async function lockWorktree(projectId: string, worktreePath: unknown, reason: unknown = '') {
  const context = await requireProjectWorktree(projectId, worktreePath);
  if (context.worktree.locked) return { ok: true };
  await git.worktreeLock(context.mainPath, context.worktree.path, String(reason || '').trim().slice(0, LOCK_REASON_MAX));
  return { ok: true };
}

export async function unlockWorktree(projectId: string, worktreePath: unknown) {
  const context = await requireProjectWorktree(projectId, worktreePath);
  if (!context.worktree.locked) return { ok: true };
  await git.worktreeUnlock(context.mainPath, context.worktree.path);
  return { ok: true };
}

/** Move a worktree, carrying the project's row and cwds along. */
export async function moveWorktree(projectId: string, worktreePath: unknown, newPath: unknown) {
  const context = await requireProjectWorktree(projectId, worktreePath);
  const { worktree, mainPath, folder } = context;
  if (worktree.locked) return { error: 'Unlock the worktree before moving it', locked: true };
  if (!isDirectory(worktree.path)) return { error: 'The worktree folder is missing: repair or prune it instead' };
  const target = resolveUserPath(newPath, path.dirname(worktree.path));
  if (!target) return { error: 'Choose where to move the worktree' };
  if (samePath(target, worktree.path)) return { ok: true, path: worktree.path };
  if (fs.existsSync(target)) return { error: `${target} already exists` };
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    await git.worktreeMove(mainPath, worktree.path, target);
  } catch (err) {
    return { error: messageOf(err) };
  }
  log.info?.(`[worktrees] moved ${worktree.path} to ${target}`);
  await projects.moveFolderPath(projectId, folder ? folder.path : worktree.path, target);
  return { ok: true, path: target };
}

/** True when dir is a worktree of commonDir that git lost track of (moved by hand). */
function pointsAtRepository(dir: string, commonDir: string): boolean {
  try {
    const text = fs.readFileSync(path.join(dir, '.git'), 'utf8');
    const gitdir = text.match(/^gitdir:\s*(.+)\s*$/m)?.[1];
    if (!gitdir) return false;
    const admin = path.resolve(dir, gitdir);
    return samePath(path.dirname(path.dirname(admin)), commonDir) && path.basename(path.dirname(admin)) === 'worktrees';
  } catch {
    return false;
  }
}

/**
 * Repair worktree links. With no paths, every worktree of the repository;
 * otherwise each path must be one of its worktrees, or a folder whose .git
 * file still points into this repository (a worktree moved by hand).
 */
export async function repairWorktrees(projectId: string, repoPath: unknown, paths: unknown = []) {
  const context = await requireProjectRepository(projectId, repoPath);
  const wanted: string[] = Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string' && !!p) : [];
  for (const candidate of wanted) {
    const known = context.list.some(item => samePath(item.path, candidate));
    if (!known && !pointsAtRepository(candidate, context.group.commonDir)) {
      return { error: `${candidate} is not a worktree of ${repositoryName(context.mainPath)}` };
    }
  }
  const output = await git.worktreeRepair(context.mainPath, wanted.map(p => path.resolve(p)));
  return { ok: true, output };
}

/**
 * What a prune would drop: the worktrees git marks prunable, and the
 * project's worktree folders of this repository whose folder is gone.
 */
export async function prunePreview(projectId: string, repoPath: unknown) {
  const context = await requireProjectRepository(projectId, repoPath);
  const worktrees = context.list.filter(item => item.prunable)
    .map(item => ({ path: item.path, branch: item.branch, reason: item.prunableReason }));
  const repoPaths = context.list.map(item => item.path);
  const staleFolders = context.folders
    .filter(f => f.mode === 'worktree' && !isDirectory(f.path) && repoPaths.some(p => samePath(p, f.sourcePath || '') || samePath(p, f.path)))
    .map(f => ({ path: f.path, branch: f.branch || '' }));
  return { ok: true, worktrees, staleFolders };
}

export async function pruneWorktrees(projectId: string, repoPath: unknown, { detachStale = false }: { detachStale?: boolean } = {}) {
  const preview = await prunePreview(projectId, repoPath);
  const context = await requireProjectRepository(projectId, repoPath);
  const pruned = await git.worktreePrune(context.mainPath);
  let detached = 0;
  if (detachStale) {
    for (const folder of preview.staleFolders) {
      const result = await projects.detachFolder(projectId, folder.path);
      if (!result.error) detached += 1;
    }
  }
  return { ok: true, pruned: pruned.length, detached };
}

// --- The project's folders ---

/** Attach a worktree to the project: the main one as it is, any other as a worktree folder. */
export async function attachToProject(projectId: string, worktreePath: unknown) {
  const context = await requireProjectWorktree(projectId, worktreePath, { allowMain: true });
  if (context.folder) return { ok: true, alreadyAttached: true };
  if (isProjectFolder(context.project, context.worktree.path)) return { error: 'The project folder is part of the project already' };
  if (context.worktree.isMain) return projects.attachFolder(projectId, { path: context.worktree.path, mode: 'in-place' });
  return projects.registerWorktreeFolder(projectId, {
    path: context.worktree.path, sourcePath: context.mainPath, branch: context.worktree.branch,
  });
}

/** Detach a worktree from the project. The folder and the git worktree stay. */
export async function detachFromProject(projectId: string, worktreePath: unknown) {
  const context = await requireProjectWorktree(projectId, worktreePath, { allowMain: true });
  if (!context.folder) return { ok: true };
  return projects.detachFolder(projectId, context.folder.path);
}

// --- What a worktree holds that is nowhere else (read-only) ---

// Files a list shows at most; a folder of thousands of untracked files says how many there are.
const CHANGES_LIST_LIMIT = 2000;

/**
 * A worktree's uncommitted files and the commits no remote has, to look at
 * before removing it. Any worktree of the project's repositories, the main
 * one too, attached or not.
 */
export async function worktreeChanges(projectId: string, worktreePath: unknown) {
  const { worktree, list } = await requireProjectRepository(projectId, worktreePath);
  if (worktree.bare) throw new Error('A bare repository has no files checked out');
  if (!isDirectory(worktree.path)) throw new Error('The worktree folder is gone');
  const main = list[0];
  // With no remote at all, "unpushed" means not in the main worktree's branch.
  const fallbackBase = !worktree.isMain && main?.branch && main.branch !== worktree.branch ? main.branch : '';
  const [snap, unpushed] = await Promise.all([
    git.snapshot(worktree.path, { commitLimit: 1 }),
    git.unpushedCommits(worktree.path, { fallbackBase }),
  ]);
  if (!snap.git) throw new Error('That folder is not a git checkout');
  const changes = snap.changes || [];
  return {
    ok: true,
    path: worktree.path,
    isMain: !!worktree.isMain,
    branch: snap.branch,
    detached: snap.detached,
    head: snap.head,
    locked: !!worktree.locked,
    operation: snap.operation,
    ahead: snap.ahead,
    behind: snap.behind,
    changes: changes.slice(0, CHANGES_LIST_LIMIT),
    changesTotal: changes.length,
    stats: snap.stats,
    lastCommit: snap.commits?.[0] || null,
    unpushed,
  };
}

/** The diff of one uncommitted file of a worktree, against HEAD. */
export async function worktreeFileDiff(projectId: string, worktreePath: unknown, filePath: unknown) {
  const { worktree } = await requireProjectRepository(projectId, worktreePath);
  if (worktree.bare || !isDirectory(worktree.path)) throw new Error('The worktree folder is gone');
  return { ok: true, ...(await git.fileDiff(worktree.path, String(filePath || ''))) };
}
