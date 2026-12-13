// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// projects.js — Projects: a piece of work with a folder on disk.
//
// A project owns a root folder under the projects root (default ~/Axiboard),
// attaches zero or more folders (the cwds sessions run in), and files sessions
// under itself or under one of its tracks. The folder on disk carries the
// context: CLAUDE.md / AGENTS.md is the brief every session below it reads.
// The project's plan (its text, the phases Axiboard shows progress from, and
// the todos) is in the database (plan-store.ts); up to 1.5 it was plan.md,
// plan-tracker.md and todos.md in the folder (plan-migration.ts moves them).
//
// Rows live in their own tables (db.js: projects, project_folders, tracks) and
// the session ↔ project link is session_meta.projectId / trackId. Nothing here
// is keyed on the `project:<path>` settings blob, which is deleted when a folder
// is hidden.
//
// Like session-cache.js this is a singleton initialised with init(ctx) so tests
// can hand it a fake db and a fake session list.

import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { pathToFileURL } from 'url';
import { createPlanStore, hasBody } from './plan-store';
import type { PlanOp, PlanStore, TextEdit } from './plan-store';
import { BACKUP_DIR, PLAN_FILES, createPlanMigration } from './plan-migration';
import type { PlanFile, PlanMigration } from './plan-migration';
import type { PlanDb } from './plan-types';
import { planLineText } from './remote-plan';
// The CommonJS modules this one requires, typed by what it calls on them.
type Result = Record<string, unknown>;
type AsyncResult = (...args: unknown[]) => Promise<Result>;

interface GitApi {
  run: (args: string[], cwd?: string) => Promise<string>;
  gitCommonDir: (...args: unknown[]) => Promise<string>;
  isIgnored: (...args: unknown[]) => Promise<boolean | null>;
  excludeLocally: AsyncResult;
  repoRoot: (...args: unknown[]) => Promise<string>;
  worktreeAdd: (...args: unknown[]) => Promise<unknown>;
  worktreeRemove: (...args: unknown[]) => Promise<unknown>;
  isDirtyWorktreeError: (err: unknown) => boolean;
  isGitRepo: (...args: unknown[]) => Promise<boolean>;
  status: AsyncResult;
  snapshot: AsyncResult;
  sideDiff: (...args: unknown[]) => Promise<Result & { change?: unknown }>;
  fileDiff: AsyncResult;
  stageFiles: (...args: unknown[]) => Promise<unknown>;
  stageLines: AsyncResult;
  discardFiles: AsyncResult;
  ignorePaths: AsyncResult;
  readEditableFile: AsyncResult;
  saveEditedFile: AsyncResult;
}

interface ProjectIconsApi {
  findIcon: (dir: string, id: string, version: string | null) => string | null;
  decodeIcon: (png: unknown) => { error?: string; bytes?: Buffer; [key: string]: unknown };
  writeIcon: (dir: string, id: string, bytes: unknown) => string;
  removeIcons: (dir: string, id: string, keepVersion?: string) => void;
}

const git = require('./git') as GitApi;
const gitActions = require('./git-actions') as { readStagedChanges: (...args: unknown[]) => Promise<unknown> };
const commitMessage = require('./commit-message') as { generateCommitMessage: (...args: unknown[]) => unknown };
const projectIcons = require('./project-icons') as ProjectIconsApi;
const { uniqueNames } = require('../common/new-project-model') as { uniqueNames: (names: string[]) => string[] };
const { ENV_FILE_NAME, ENV_FILE_TEMPLATE } = require('../../shared/src/env-files-model') as { ENV_FILE_NAME: string; ENV_FILE_TEMPLATE: string };
/** The name the preload file had before: renamed once at startup, and still answered to an older phone that asks for it. */
const LEGACY_ENV_FILE_NAME = 'local.env.sh';
type GraphCall = (...args: unknown[]) => Promise<unknown>;

interface GitGraphServiceApi {
  ensureRepoWatch: (...args: unknown[]) => Promise<unknown>;
  getProjectGitGraph: GraphCall;
  getGitGraphCommitDetail: GraphCall;
  getGitGraphCompareDetail: GraphCall;
  getGitGraphFileAtRevision: GraphCall;
  getGitGraphFileDiffBetween: GraphCall;
  getGitGraphRepoConfig: GraphCall;
  setGitGraphRepoConfig: GraphCall;
  trustGitGraphRepoConfig: GraphCall;
  setGitGraphAvatarsSelfHostedGitLabHost: GraphCall;
  exportGitGraphRepoConfig: GraphCall;
  getGitGraphUserDetails: GraphCall;
  getGitGraphRemotes: GraphCall;
  getGitGraphTagDetails: GraphCall;
  getGitGraphAvatarUrl: GraphCall;
  runGitGraphAction: GraphCall;
  cancelGitGraphAction: (...args: unknown[]) => unknown;
}

const gitGraphService = require('./git-graph-service') as GitGraphServiceApi;
const pullRequests = require('./pull-requests') as typeof import('./pull-requests');
const pullRequestDetail = require('./pull-request-detail') as typeof import('./pull-request-detail');
const pullRequestFileDiff = require('./pull-request-file-diff') as typeof import('./pull-request-file-diff');
const pullRequestSearch = require('./pull-request-search') as typeof import('./pull-request-search');
const pullRequestEdits = require('./pull-request-edits') as typeof import('./pull-request-edits');
const actions = require('./actions') as typeof import('./actions');
const actionsEdits = require('./actions-edits') as typeof import('./actions-edits');
interface PlanParserApi {
  parsePlan: (text: string) => unknown;
  parseTodos: (text: string) => unknown;
  toggleLine: (text: string, lineNo: number, done: boolean) => { ok: boolean; content: string; text: string };
  setLineText: (text: string, lineNo: number, newText: unknown) => { ok: boolean; content: string; text: string; previous: string };
  appendItem: (text: string, item: string, heading: string) => string;
  tickedTexts: (text: string) => Set<string>;
}

const planParser = require('../../shared/src/plan-parser') as PlanParserApi;
const sessionConfig = require('../../shared/src/session-config') as { normalizeByCli: (value: unknown) => Record<string, unknown> };

// ~/Axiboard, and ~/Axiboard-test in a test package (test-package.ts).
const DEFAULT_ROOT_NAME = (require('./test-package') as typeof import('./test-package')).defaultProjectsRootName(process.execPath);
const REPOS_DIR = 'repos';
const ADDED_FILES_DIR = 'added-files';
// The block Axiboard keeps in the .gitignore of a project folder that is a Git
// repository: the project's own local files and the repositories inside it.
const GITIGNORE_FILE = '.gitignore';
const GITIGNORE_START = '# axiboard:managed start (the project folder\'s local files and the repositories inside it; kept by Axiboard)';
const GITIGNORE_END = '# axiboard:managed end';
/** What a project folder's Git tab calls it. */
const PROJECT_REPO_LABEL = 'project';
const BRANCH_NAME_RE = /^(?!-)[A-Za-z0-9._\/-]+$/;
const SLUG_MAX = 60;
const FOLDER_MODES = new Set(['in-place', 'worktree']);
const PROJECT_STATUSES = new Set(['active', 'done']);
// A .env is a few lines; anything larger under that name is something else.
const ENV_FILE_MAX_BYTES = 1024 * 1024;
const ENV_SKIP_DIRS = new Set(['.git', 'node_modules', 'vendor', '.venv', 'venv']);

interface ScheduleTimeApi {
  EVERY_VALUES: Set<unknown>;
  dueThisMinute: (row: ScheduleRow, now: Date) => boolean;
  missedRun: (row: ScheduleRow, nowMs: number) => boolean;
  presetFromCron: (cron: unknown) => { every: string; atHour?: number | null; atMinute?: number | null; weekday?: number | null } | null | undefined;
}

const scheduleTime = require('../common/schedule-time') as ScheduleTimeApi;

// The rows and inputs of db.ts (a CommonJS module with no exported types), as this module uses them.
interface ProjectRow {
  id: string;
  name: string;
  slug: string;
  root: string;
  status: string;
  sharedBranch: number;
  branchName: string | null;
  created: string;
  modified: string;
  defaultCwd: string | null;
  /** The Claude account chosen for it (claude-accounts.ts), null for none. */
  claudeConfigDir?: string | null;
  snoozedUntil: string | null;
  snoozedAt: string | null;
  starred: number | null;
  starRank: number | null;
  lspServers: string | null;
  icon: string | null;
  /** Where its plan is: 'files' until plan-migration.ts moved it, then 'db'. */
  planStore?: string | null;
}

interface ProjectFolderRow {
  projectId: string;
  path: string;
  mode: string;
  sourcePath: string | null;
  branch: string | null;
  sortOrder: number;
}

interface TrackRow {
  id: string;
  projectId: string;
  name: string;
  cwd: string | null;
  cli: string | null;
  status: string;
  sortOrder: number;
  created: string;
}

interface ScheduleRow {
  id: string;
  name: string;
  projectId: string | null;
  trackId: string | null;
  cwd: string | null;
  prompt: string;
  every: string;
  atHour: number | null;
  atMinute: number | null;
  weekday: number | null;
  cron: string | null;
  cli: string | null;
  enabled: number;
  catchUp: number;
  sourceFile: string | null;
  lastRunAt: string | null;
  lastSessionId: string | null;
  created: string;
  sessionConfig: Record<string, unknown>;
}

interface PlanLinkRow {
  id: number;
  projectId: string;
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at: string;
}

interface ProjectInput {
  id: string;
  name: string;
  slug: string;
  root: string;
  status?: string | null;
  sharedBranch?: boolean | null;
  branchName?: string | null;
  created: string;
  modified: string;
}

interface ProjectFolderInput {
  projectId: string;
  path: string;
  mode?: string | null;
  sourcePath?: string | null;
  branch?: string | null;
  sortOrder?: number | null;
}

interface TrackInput {
  id: string;
  projectId: string;
  name: string;
  cwd?: string | null;
  cli?: string | null;
  status?: string | null;
  sortOrder?: number | null;
  created: string;
}

interface ScheduleInput {
  id: string;
  name: string;
  projectId?: string | null;
  trackId?: string | null;
  cwd?: string | null;
  prompt: string;
  every: string;
  atHour?: number | null;
  atMinute?: number | null;
  weekday?: number | null;
  cron?: string | null;
  cli?: string | null;
  enabled?: boolean | null;
  catchUp?: boolean | null;
  sourceFile?: string | null;
  lastRunAt?: string | null;
  lastSessionId?: string | null;
  created: string;
  sessionConfig?: unknown;
}

interface PlanLinkInput {
  projectId: string;
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at?: string | null;
}

type Patch = Record<string, unknown>;

/** The db.js methods this module calls. */
interface ProjectsDb {
  getSetting?: (key: string) => Record<string, unknown> | null | undefined;
  listProjects(): ProjectRow[];
  getProject(id: string): ProjectRow | null;
  getProjectBySlug(slug: string): ProjectRow | null;
  insertProject(row: ProjectInput): void;
  updateProject(id: string, patch: Patch): number;
  deleteProject(id: string): void;
  insertPlanLink(row: PlanLinkInput): void;
  listPlanLinks(projectId: string): PlanLinkRow[];
  listProjectFolders(projectId: string): ProjectFolderRow[];
  listAllProjectFolders(): ProjectFolderRow[];
  upsertProjectFolder(row: ProjectFolderInput): void;
  deleteProjectFolder(projectId: string, folderPath: string): void;
  getTrack(id: string): TrackRow | null;
  listTracks(projectId: string): TrackRow[];
  listAllTracks(): TrackRow[];
  insertTrack(row: TrackInput): void;
  updateTrack(id: string, patch: Patch): number;
  deleteTrack(id: string, options: { archiveSessions: boolean }): string[];
  listSchedules(): ScheduleRow[];
  listSchedulesByProject(projectId: string): ScheduleRow[];
  getSchedule(id: string): ScheduleRow | null;
  insertSchedule(row: ScheduleInput): void;
  updateSchedule(id: string, patch: Patch): number;
  deleteSchedule(id: string): void;
  getImportedScheduleFiles(): string[];
  importLegacySchedule(row: ScheduleInput): boolean;
  recordScheduleRun(scheduleId: string, sessionId: string, at: string): void;
  setSessionAssignment(sessionId: string, projectId?: string | null, trackId?: string | null): void;
  setSessionLaunch(sessionId: string, launch?: { launchedBy?: string | null; squadId?: string | null; squadName?: string | null }): void;
}

interface ProjectsLog {
  error?: (...args: unknown[]) => void;
  info?: (...args: unknown[]) => void;
}

/** A session as the sessions list hands it over: only the fields this module reads. */
interface SessionLike {
  projectId?: string | null;
  trackId?: string | null;
  projectPath?: string | null;
  modified: string;
  [key: string]: unknown;
}

interface SessionFolderLike {
  sessions?: SessionLike[];
  [key: string]: unknown;
}

interface ProjectsInitCtx {
  db: ProjectsDb;
  log?: ProjectsLog;
  buildProjectsFromCache: (showArchived?: boolean) => SessionFolderLike[] | null | undefined;
  notifyRendererProjectsChanged?: () => void;
  isHarnessId?: (id: string) => boolean;
  plansDir?: string;
  /** Is this one of the known Claude accounts (claude-accounts.ts). */
  isClaudeAccount?(id: unknown): boolean;
  /** The plans folder of each Claude account. */
  claudePlanDirs?(): string[];
  templatesDir?: string | null;
  iconsDir?: string | null;
}

let db: ProjectsDb;
let log: ProjectsLog;
let buildProjectsFromCache: (showArchived?: boolean) => SessionFolderLike[] | null | undefined;
let notifyRendererProjectsChanged: () => void;
let isHarnessId: (id: string) => boolean;
let plansDir: string;
let claudePlanDirs: () => string[] = () => [];
let isClaudeAccount: (id: unknown) => boolean = id => id === 'default';

function init(ctx: ProjectsInitCtx) {
  db = ctx.db;
  log = ctx.log || console;
  buildProjectsFromCache = ctx.buildProjectsFromCache;
  notifyRendererProjectsChanged = ctx.notifyRendererProjectsChanged || (() => {});
  // Which CLI ids a track may name. Main passes the harness registry; tests
  // and callers that do not care accept anything.
  isHarnessId = ctx.isHarnessId || (() => true);
  // Where Claude Code keeps plan-mode plans (~/.claude/plans), for adopting one.
  plansDir = ctx.plansDir || path.join(os.homedir(), '.claude', 'plans');
  claudePlanDirs = ctx.claudePlanDirs || (() => []);
  isClaudeAccount = ctx.isClaudeAccount || (id => id === 'default');
  // Project templates; tests point this at a temp folder or the bundled one.
  templatesDir = ctx.templatesDir || null;
  // The projects' pictures (project-icons.js); tests point this at a temp folder.
  iconsDir = ctx.iconsDir || null;
  // The plan in the database (plan-store.ts), with the move of the old files.
  startPlans(ctx.db);
}

// --- Root and slugs ---

function expandHome(p: string) {
  if (p === '~') return os.homedir();
  if (p.startsWith('~' + path.sep) || p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** Where new projects are created. A global-only setting, like hiddenProjects. */
function projectsRoot() {
  const global = (db.getSetting && db.getSetting('global')) || {};
  const configured = typeof global.projectsRoot === 'string' ? global.projectsRoot.trim() : '';
  return configured ? path.resolve(expandHome(configured)) : path.join(os.homedir(), DEFAULT_ROOT_NAME);
}

/** Lowercase, runs of non [a-z0-9] become "-", trimmed, at most SLUG_MAX chars. */
function slugify(name: unknown) {
  let slug = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length > SLUG_MAX) slug = slug.slice(0, SLUG_MAX).replace(/-+$/g, '');
  return slug;
}

/** slugify(name), with -2, -3, … appended while a project already uses it. */
function uniqueSlug(name: unknown) {
  const base = slugify(name) || 'project';
  if (!db.getProjectBySlug(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!db.getProjectBySlug(candidate)) return candidate;
  }
}

// --- Files written into a new project folder ---
//
// The brief uses absolute paths throughout, because a session may start in an
// attached folder rather than the project folder and "./plan.md" would then
// point at the wrong place.
//
// Everything Axiboard owns — the title, the project folder, the working
// rules and the attached-folder list — sits in one block between markers. It
// is rewritten whole on every sync, so a change to any of it reaches projects
// that already exist. Anything outside the markers is the user's and is never
// touched.

const MANAGED_START = '<!-- axiboard:managed -->';
const MANAGED_END = '<!-- /axiboard:managed -->';
const MANAGED_NOTE = '<!-- Managed by Axiboard: this block is replaced on update. Put your own notes outside it. -->';
const BRIEF_FILES = ['CLAUDE.md', 'AGENTS.md'];

function foldersSection(folderPaths: string[]) {
  const lines = ['## Attached folders'];
  if (!folderPaths.length) {
    lines.push('No folders are attached yet. Attach the repos this project works in from the project settings in Axiboard.');
  } else {
    lines.push("These attached folders are part of the project's working context. Unless the user specifies otherwise, interpret their requests—including questions, explanations, investigations, reviews, planning, and changes—in the context of these folders. Inspect the relevant attached folders to understand the request and ground your response in their contents. The project folder holds shared plans, notes, drafts, and context; it is not the full scope of the work. The first time you work in an attached folder in a session, read its own instructions (CLAUDE.md or AGENTS.md at its root) and follow them there. Once read, they hold for the rest of the session; do not re-read them before each task.");
    for (const p of folderPaths) lines.push(`- ${p}`);
  }
  return lines.join('\n') + '\n';
}

// The plan, its phases and its todos are in the database since 1.5
// (plan-store.ts): agents change them with Axiboard's tools (read_plan,
// edit_plan, update_plan), and the rules say to read them only when the user
// brings the plan or the todos up. plan.md, plan-tracker.md and todos.md are
// the files they were kept in before, moved once by plan-migration.ts; a phone
// still names them. memory.md is the agent's to create when it first needs it.
// note.md is the user's own notes pad (the Note button), made when first opened.
const PROJECT_FILES = ['plan.md', 'plan-tracker.md', 'todos.md', 'memory.md', 'note.md'];

/**
 * The one block Axiboard owns: title, folder, rules, attached folders, and
 * the sections other modules add for the project (`extra`, e.g. the code graph
 * of knowledge.js).
 */
function managedBlock(name: string, root: string, folderPaths: string[] = [], extra = '') {
  return `${MANAGED_START}
${MANAGED_NOTE}
# ${name}
Project folder: ${root}

${briefRules(root)}
${foldersSection(folderPaths)}${extra ? `\n${extra.endsWith('\n') ? extra : `${extra}\n`}` : ''}${MANAGED_END}
`;
}

// Sections other modules add to a project's managed block: fn(projectId) → Markdown or ''.
const briefSections: Array<(projectId: string) => unknown> = [];

function addBriefSection(fn: (projectId: string) => unknown) {
  if (typeof fn === 'function') briefSections.push(fn);
}

function extraBriefSections(projectId: string) {
  const parts: string[] = [];
  for (const fn of briefSections) {
    try {
      const text = fn(projectId);
      if (typeof text === 'string' && text.trim()) parts.push(text.trimEnd());
    } catch (err) {
      log.error?.('[projects] a brief section failed', err);
    }
  }
  return parts.join('\n\n');
}

// Modules told when a folder joins a project or leaves it (knowledge.js
// indexes a folder that joins a project with the code graph on, and gives a
// worktree a graph of its own while it is there):
// fn({ projectId, folder: { path, mode, sourcePath, branch }, change: 'attached' | 'detached' }).
// A folder that moves leaves from its old path and joins at the new one.
interface FolderChangeEvent {
  projectId: string;
  folder: { path: string; mode: string; sourcePath: string | null; branch: string | null };
  change: string;
}

const folderListeners: Array<(event: FolderChangeEvent) => void> = [];

function onFolderChange(fn: (event: FolderChangeEvent) => void) {
  if (typeof fn === 'function') folderListeners.push(fn);
}

// Modules told when a project is made, before its folders join it (knowledge.js
// turns the code graph on): fn({ projectId }).
const createdListeners: Array<(event: { projectId: string }) => void> = [];

function onProjectCreated(fn: (event: { projectId: string }) => void) {
  if (typeof fn === 'function') createdListeners.push(fn);
}

// Modules told when a project is deleted, after its folders were reported
// detached (knowledge.js deletes its project folder's graph): fn({ projectId, root }).
const deletedListeners: Array<(event: { projectId: string; root: string }) => void> = [];

function onProjectDeleted(fn: (event: { projectId: string; root: string }) => void) {
  if (typeof fn === 'function') deletedListeners.push(fn);
}

function projectDeleted(projectId: string, root: string) {
  for (const fn of deletedListeners) {
    try { fn({ projectId, root }); } catch (err) { log.error?.('[projects] a project listener failed', err); }
  }
}

function projectCreated(projectId: string) {
  for (const fn of createdListeners) {
    try { fn({ projectId }); } catch (err) { log.error?.('[projects] a project listener failed', err); }
  }
}

function folderChanged(projectId: string, folder: { path: string; mode?: string | null; sourcePath?: string | null; branch?: string | null } | null | undefined, change: string) {
  if (!folder) return;
  const event = {
    projectId,
    folder: { path: folder.path, mode: folder.mode || 'in-place', sourcePath: folder.sourcePath || null, branch: folder.branch || null },
    change,
  };
  for (const fn of folderListeners) {
    try { fn(event); } catch (err) { log.error?.('[projects] a folder listener failed', err); }
  }
}

/**
 * A new brief: the managed block, then whatever the template adds below it as
 * the user's own text. Without a template the managed block is the whole file.
 */
function defaultBrief(name: string, root: string, folderPaths: string[] = [], header: string | null = null) {
  const block = managedBlock(name, root, folderPaths);
  return header ? `${block}\n${header}` : block;
}

function briefRules(root: string) {
  const memory = path.join(root, 'memory.md');
  const note = path.join(root, NOTE_FILE);
  return `## Working rules
- This folder is the project. Keep notes and drafts here, not in the attached folders.
- The project's plan, its phases and its todos are kept in Axiboard, not in files. Use
  Axiboard's tools: read_plan reads them, with the id of each phase, item and todo;
  edit_plan changes the plan's text; update_plan adds, ticks, edits, moves and deletes
  phases, items and todos, several at once.
- When the user asks for a plan, write it with edit_plan in whatever form fits the work,
  and keep its phases up to date with update_plan: one phase per step of the work, each
  with its items. Tick an item when it is finished, and a phase when the whole phase is
  done. Axiboard shows this progress.
- Keep follow-ups and ideas as todos (update_plan, add_todo). When asked to add a todo,
  add it there. Tick a todo when it is done. Work that is already a phase or an item of
  the plan does not belong in the todos as well.
- Never create or edit plan.md, plan-tracker.md or todos.md: Axiboard no longer reads
  them. Without Axiboard's tools (a session started outside Axiboard, or Axiboard is
  closed), do not write the plan anywhere else: tell the user the change you would make.
- Anything you want to remember across sessions goes in ${memory}. It may not exist yet:
  create it when you first need it.
- ${note} is the user's own notes pad. Do not write in it unless the user asks
  you to.
- Read the plan or the todos only when the user brings up the plan or the todos. Not at
  the start of a session, and not again before each task. What you have already read
  stays current until you change it.
`;
}

function writeIfMissing(filePath: string, content: string) {
  if (fs.existsSync(filePath)) return false;
  fs.writeFileSync(filePath, content, 'utf8');
  return true;
}

/**
 * Only the brief and the environment file are written up front; plan,
 * tracker, todos and memory are the agent's to create. A template's own
 * local.sh is kept.
 */
function writeProjectFiles(root: string, name: string, folderPaths: string[], header: string | null = null) {
  const brief = defaultBrief(name, root, folderPaths, header);
  for (const file of BRIEF_FILES) writeIfMissing(path.join(root, file), brief);
  writeIfMissing(path.join(root, ENV_FILE_NAME), ENV_FILE_TEMPLATE);
}

// --- Templates ---
//
// A template is a folder under <data dir>/templates/<kind>/ with a
// template.json ({ name, description, tracks }) and the files a new project
// starts with. Three are seeded from the app's own templates/ folder the
// first time the folder is missing; after that they are the user's to edit,
// and a new folder there is a new template with no code change. A template's
// CLAUDE.md is the top of the brief; the working rules and the folder block
// are still appended, so every project keeps the same contract.

const BUNDLED_TEMPLATES_DIR: string = require('./app-paths').asset('templates');
const TEMPLATE_META = 'template.json';
const TEMPLATE_KIND_RE = /^[a-z0-9][a-z0-9-]*$/;
let templatesDir: string | null = null;
let iconsDir: string | null = null;

function dataDir() {
  return process.env.AXIBOARD_DATA_DIR ? path.resolve(process.env.AXIBOARD_DATA_DIR) : path.join(os.homedir(), '.axiboard');
}

function projectIconsDir() {
  return iconsDir || path.join(dataDir(), 'project-icons');
}

function templatesRoot() {
  return templatesDir || path.join(dataDir(), 'templates');
}

/** Copy the bundled templates in when the folder does not exist yet. Never overwrites. */
function seedTemplates() {
  const dir = templatesRoot();
  if (fs.existsSync(dir)) return false;
  if (!fs.existsSync(BUNDLED_TEMPLATES_DIR)) return false;
  try {
    fs.cpSync(BUNDLED_TEMPLATES_DIR, dir, { recursive: true });
    return true;
  } catch (err) {
    log.error?.(`[projects] could not seed templates into ${dir}`, err);
    return false;
  }
}

interface TemplateTrack {
  name: string;
  cli: string | null;
}

interface Template {
  kind: string;
  dir: string;
  name: string;
  description: string;
  tracks: TemplateTrack[];
}

function readTemplate(kind: unknown): Template | null {
  if (typeof kind !== 'string' || !TEMPLATE_KIND_RE.test(kind)) return null;
  const dir = path.join(templatesRoot(), kind);
  const metaPath = path.join(dir, TEMPLATE_META);
  if (!fs.existsSync(metaPath)) return null;
  let meta: { name?: unknown; description?: unknown; tracks?: unknown };
  try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch { return null; }
  const tracks = (Array.isArray(meta.tracks) ? meta.tracks as unknown[] : [])
    .map(t => (typeof t === 'string' ? { name: t } : t) as { name?: unknown; cli?: unknown } | null)
    .filter((t): t is { name: string; cli?: unknown } => !!t && typeof t.name === 'string' && !!t.name.trim())
    .map(t => ({ name: t.name.trim(), cli: typeof t.cli === 'string' && t.cli ? t.cli : null }));
  return { kind, dir, name: typeof meta.name === 'string' && meta.name.trim() ? meta.name.trim() : kind, description: typeof meta.description === 'string' ? meta.description : '', tracks };
}

function listTemplates() {
  seedTemplates();
  const dir = templatesRoot();
  const templates: Array<Omit<Template, 'dir'>> = [];
  if (fs.existsSync(dir)) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const template = readTemplate(entry.name);
      if (template) templates.push({ kind: template.kind, name: template.name, description: template.description, tracks: template.tracks });
    }
  }
  templates.sort((a, b) => a.name.localeCompare(b.name));
  return { dir, templates };
}

function renderTemplateText(text: unknown, vars: Record<string, string | undefined>) {
  return String(text).replace(/\{\{\s*(name|slug|root)\s*\}\}/g, (_m, key: string) => vars[key] ?? '');
}

/**
 * Copy a template's files into a new project folder. Markdown files have
 * {{name}}, {{slug}} and {{root}} filled in; template.json and the brief
 * files are skipped (the brief is composed separately). Returns the brief
 * header from the template's CLAUDE.md, or null.
 */
function applyTemplate(template: { dir: string }, root: string, vars: Record<string, string | undefined>) {
  let header: string | null = null;
  const walk = (from: string, rel: string) => {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      const childRel = rel ? path.join(rel, entry.name) : entry.name;
      const source = path.join(from, entry.name);
      if (entry.isDirectory()) {
        fs.mkdirSync(path.join(root, childRel), { recursive: true });
        walk(source, childRel);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!rel && entry.name === TEMPLATE_META) continue;
      if (!rel && BRIEF_FILES.includes(entry.name)) {
        if (entry.name === 'CLAUDE.md' || (entry.name === 'AGENTS.md' && !header)) {
          header = renderTemplateText(fs.readFileSync(source, 'utf8'), vars).trimEnd() + '\n';
        }
        continue;
      }
      const dest = path.join(root, childRel);
      if (fs.existsSync(dest)) continue;
      if (/\.md$/i.test(entry.name)) fs.writeFileSync(dest, renderTemplateText(fs.readFileSync(source, 'utf8'), vars), 'utf8');
      else fs.copyFileSync(source, dest);
    }
  };
  walk(template.dir, '');
  return header;
}

/** The message of a caught value, as `err.message` gave it. */
function errMessage(err: unknown): string {
  return (err as { message: string }).message;
}

const NOTE_FILE = 'note.md';
// What older versions wrote in a new note: its title and nothing else.
const GENERATED_NOTE = /^# [^\n]* note\s*$/;

/** True when the note holds something of the user's: not empty, and not only the title it was once made with. */
function hasNote(root: string) {
  const text = readTextOrEmpty(path.join(root, NOTE_FILE));
  return !!text.trim() && !GENERATED_NOTE.test(text);
}

/** A note that still holds only the title it was made with is emptied: the pad is the user's. */
function emptyUntouchedNote(filePath: string) {
  try {
    if (GENERATED_NOTE.test(fs.readFileSync(filePath, 'utf8'))) fs.writeFileSync(filePath, '', 'utf8');
  } catch {}
}

/**
 * Create one of the agent-owned files when the user opens it from the page
 * before any session has. Only the known names, only when missing. The
 * agent's files start with their title; the note (note.md, there is one per
 * project) starts empty.
 */
function createProjectFile(projectId: string, name: string, content?: unknown) {
  const project = db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  if (!PROJECT_FILES.includes(name)) return { error: `Not a project file: ${name}` };
  const filePath = path.join(project.root, name);
  // The plan, the tracker and the todos are in the database once moved
  // (plan-store.ts): no file is made, or a session would read it as one
  // written with the old rules.
  if ((PLAN_FILES as readonly string[]).includes(name) && project.planStore === 'db') {
    if (name === 'plan.md' && typeof content === 'string' && content.trim() && planStore && !hasBody(planStore.readText(project.id).body)) {
      const current = planStore.readText(project.id);
      planStore.editText(project.id, { body: content, baseRevision: current.revision });
    }
    return { ok: true, filePath, created: false, inDatabase: true };
  }
  if (fs.existsSync(filePath)) {
    if (name === NOTE_FILE) emptyUntouchedNote(filePath);
    return { ok: true, filePath, created: false };
  }
  const label = name.replace(/\.md$/, '').replace(/-/g, ' ');
  const text = typeof content === 'string' ? content : (name === NOTE_FILE ? '' : `# ${project.name} ${label}\n\n`);
  try { fs.writeFileSync(filePath, text, 'utf8'); } catch (err) { return { error: errMessage(err) }; }
  return { ok: true, filePath, created: true };
}

/** Files the user has dropped into this project's durable context folder. */
function addedFilesAtRoot(root: string) {
  const dirPath = path.join(root, ADDED_FILES_DIR);
  let entries: fs.Dirent[];
  try {
    if (!fs.lstatSync(dirPath).isDirectory()) return { dirPath, files: [] };
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch { entries = []; }
  const files: Array<{ name: string; relativePath: string; type: string; size: number; modified: string }> = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const filePath = path.join(dirPath, entry.name);
    let stat: fs.Stats;
    try { stat = fs.lstatSync(filePath); } catch { continue; }
    files.push({
      name: entry.name,
      relativePath: path.join(ADDED_FILES_DIR, entry.name),
      type: 'file',
      size: stat.size,
      modified: stat.mtime.toISOString(),
    });
  }
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return { dirPath, files };
}

// Bounds for the Overview's Recent Files walk, so a project folder that
// collects something huge cannot stall the page.
const RECENT_FILES_MAX_DEPTH = 6;
const RECENT_FILES_MAX_ENTRIES = 5000;

/**
 * The newest files in the project folder, by when each was created, so a plan
 * edited every hour does not crowd out a file added today. Skips the briefs
 * and the local.sh every project starts with, attached repositories under repos/, hidden
 * entries and dependency folders. Symlinks are not followed.
 */
function listRecentProjectFiles(projectId: string, limit: unknown = 5) {
  const project = db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  const count = Math.max(1, Math.min(50, Number(limit) || 5));
  const root = project.root;
  const found: Array<{ name: string; relativePath: string; added: string; size: number; addedMs: number }> = [];
  let visited = 0;
  const walk = (rel: string, depth: number): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (++visited > RECENT_FILES_MAX_ENTRIES) return;
      if (entry.name.startsWith('.')) continue;
      const childRel = rel ? path.join(rel, entry.name) : entry.name;
      if (entry.isDirectory()) {
        if ((!rel && entry.name === REPOS_DIR) || ENV_SKIP_DIRS.has(entry.name) || depth >= RECENT_FILES_MAX_DEPTH) continue;
        walk(childRel, depth + 1);
      } else if (entry.isFile() && !(!rel && (BRIEF_FILES.includes(entry.name) || entry.name === ENV_FILE_NAME))) {
        let stat: fs.Stats;
        try { stat = fs.lstatSync(path.join(root, childRel)); } catch { continue; }
        // Filesystems that do not record creation time report 0; use mtime there.
        const addedMs = stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs;
        found.push({ name: entry.name, relativePath: childRel, added: new Date(addedMs).toISOString(), size: stat.size, addedMs });
      }
    }
  };
  walk('', 0);
  found.sort((a, b) => b.addedMs - a.addedMs || a.relativePath.localeCompare(b.relativePath));
  return { ok: true, files: found.slice(0, count).map(({ addedMs, ...file }) => file) };
}

function listAddedFiles(projectId: string) {
  const project = db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  return { ok: true, ...addedFilesAtRoot(project.root) };
}

/** Pick a non-destructive destination such as "brief (2).pdf" on collisions. */
function uniqueAddedFilePath(dirPath: string, name: string) {
  const first = path.join(dirPath, name);
  if (!fs.existsSync(first)) return first;
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 2; ; n++) {
    const candidate = path.join(dirPath, `${stem} (${n})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
}

/**
 * Copy dropped files into <project>/added-files without overwriting anything.
 * Source paths come from Electron's webUtils.getPathForFile; main still
 * validates every one before touching the project folder.
 */
async function addProjectFiles(projectId: string, sourcePaths: unknown) {
  const project = db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  if (!Array.isArray(sourcePaths) || !sourcePaths.length) return { error: 'No files were dropped' };

  const dirPath = path.join(project.root, ADDED_FILES_DIR);
  const added: string[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const raw of sourcePaths) {
    const source = typeof raw === 'string' && path.isAbsolute(raw) ? path.resolve(raw) : '';
    if (!source) {
      errors.push(`${path.basename(String(raw || 'File')) || 'File'}: Source path must be absolute`);
      continue;
    }
    if (seen.has(source)) continue;
    seen.add(source);
    const label = path.basename(source) || String(raw || 'File');
    try {
      const stat = await fs.promises.lstat(source);
      if (!stat.isFile()) throw new Error('Only files can be added');
      await fs.promises.mkdir(dirPath, { recursive: true });
      const dirStat = await fs.promises.lstat(dirPath);
      if (!dirStat.isDirectory()) throw new Error(`${ADDED_FILES_DIR} must be a regular folder`);
      const [rootReal, dirReal] = await Promise.all([
        fs.promises.realpath(project.root),
        fs.promises.realpath(dirPath),
      ]);
      if (path.dirname(dirReal) !== rootReal) throw new Error(`${ADDED_FILES_DIR} must be inside the project folder`);
      const destination = uniqueAddedFilePath(dirPath, label);
      await fs.promises.copyFile(source, destination, fs.constants.COPYFILE_EXCL);
      added.push(path.basename(destination));
    } catch (err) {
      errors.push(`${label}: ${errMessage(err)}`);
    }
  }
  if (added.length) notifyRendererProjectsChanged();
  return { ok: true, ...addedFilesAtRoot(project.root), added, errors };
}

/**
 * Put uploaded bytes into <project>/added-files under a base name, with the
 * same rules and answer as addProjectFiles: nothing is overwritten (a clash
 * becomes "name (2).ext"), the folder must be a real one inside the project.
 */
async function addProjectFileBytes(projectId: string, name: unknown, bytes: unknown) {
  const project = db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  if (!Buffer.isBuffer(bytes)) return { error: 'No file was sent' };
  if (typeof name !== 'string' || !name || name === '.' || name === '..' || name.includes('\0') || path.basename(name) !== name || name.includes('\\')) {
    return { error: 'The name must be a file name without folders' };
  }

  const dirPath = path.join(project.root, ADDED_FILES_DIR);
  const added: string[] = [];
  const errors: string[] = [];
  try {
    await fs.promises.mkdir(dirPath, { recursive: true });
    const dirStat = await fs.promises.lstat(dirPath);
    if (!dirStat.isDirectory()) throw new Error(`${ADDED_FILES_DIR} must be a regular folder`);
    const [rootReal, dirReal] = await Promise.all([
      fs.promises.realpath(project.root),
      fs.promises.realpath(dirPath),
    ]);
    if (path.dirname(dirReal) !== rootReal) throw new Error(`${ADDED_FILES_DIR} must be inside the project folder`);
    const destination = uniqueAddedFilePath(dirPath, name);
    // 'wx' fails rather than overwrite, as COPYFILE_EXCL does for dropped files.
    await fs.promises.writeFile(destination, bytes, { flag: 'wx' });
    added.push(path.basename(destination));
  } catch (err) {
    errors.push(`${name}: ${errMessage(err)}`);
  }
  if (added.length) notifyRendererProjectsChanged();
  return { ok: true, ...addedFilesAtRoot(project.root), added, errors };
}

/**
 * Replace the managed block in one brief file. When the markers are missing —
 * the user deleted them — the block goes back at the top, where a new brief
 * puts it, and the user's own text stays below.
 */
function syncBriefFile(filePath: string, block: string) {
  if (!fs.existsSync(filePath)) return false;
  const text = fs.readFileSync(filePath, 'utf8');
  // Remove every complete block, not just the first. Do not let an unclosed
  // header consume a later block (or the user's notes between them).
  let inserted = false;
  const replacement = () => {
    if (inserted) return '';
    inserted = true;
    return block.trimEnd() + '\n';
  };
  let next = text.replace(/<!-- axiboard:managed -->(?:(?!<!-- axiboard:managed -->)[\s\S])*?<!-- \/axiboard:managed -->\r?\n?/g, replacement);
  if (!inserted) next = block.trimEnd() + '\n\n' + next.trimStart();
  if (next !== text) fs.writeFileSync(filePath, next, 'utf8');
  return true;
}

/**
 * Keep the managed block in CLAUDE.md and AGENTS.md current — the title, the
 * project folder, the working rules and the attached-folder list. Generated
 * instructions belong only in the project root, never in attached repos. (The
 * one thing written in an attached repo is knowledge.js's block in .cbmignore,
 * and only when another folder with a graph of its own sits inside it.)
 */
async function syncProjectBrief(projectId: string) {
  const project = db.getProject(projectId);
  if (!project) return;
  const folders = db.listProjectFolders(projectId);
  const block = managedBlock(project.name, project.root, folders.map(f => f.path), extraBriefSections(projectId));
  for (const file of BRIEF_FILES) {
    try { syncBriefFile(path.join(project.root, file), block); } catch (err) {
      log.error?.(`[projects] could not update ${file} in ${project.root}`, err);
    }
  }
}

/**
 * Bring every project's brief up to date at startup, so an Axiboard upgrade
 * that changes the working rules reaches projects that already exist. Each
 * file is only written when its text actually changed, so this is normally a
 * no-op. A project made before preload files existed gets its
 * local.sh here; one that has it is never touched. A local.env.sh
 * (the file's old name) in the project folder or an attached folder is
 * renamed first, so what it sets keeps loading.
 */
async function syncAllProjectBriefs() {
  let projectList: ProjectRow[] = [];
  try { projectList = db.listProjects() || []; } catch (err) {
    log.error?.('[projects] could not list projects to sync briefs', err);
    return;
  }
  for (const project of projectList) {
    try { await syncProjectBrief(project.id); } catch (err) {
      log.error?.(`[projects] could not sync the brief for ${project.name}`, err);
    }
    try { await migrateLegacyEnvFiles(project); } catch (err) {
      log.error?.(`[projects] could not rename ${LEGACY_ENV_FILE_NAME} for ${project.name}`, err);
    }
    try { ensureProjectEnvFile(project); } catch (err) {
      log.error?.(`[projects] could not create ${ENV_FILE_NAME} for ${project.name}`, err);
    }
  }
}

// --- Preload files ---
//
// Every project folder has a local.sh and an attached folder can have one
// of its own (env-files-model.js). Before a session or a terminal starts, its
// shell sources the ones envFilesFor() lists (main.js open-terminal).

/**
 * Rename each folder's local.env.sh (the old name) to local.sh, when
 * only the old one is there. A file Git ignored under the old name is kept out
 * of Git under the new one, in this clone only (info/exclude).
 */
async function migrateLegacyEnvFiles(project: ProjectRow) {
  if (!project?.root || !isDirectory(project.root)) return;
  for (const dir of envFileDirs(project)) {
    const legacy = path.join(dir.path, LEGACY_ENV_FILE_NAME);
    const current = path.join(dir.path, ENV_FILE_NAME);
    if (!isFile(legacy) || fs.existsSync(current)) continue;
    const wasIgnored = await git.isIgnored(dir.path, LEGACY_ENV_FILE_NAME);
    fs.renameSync(legacy, current);
    if (wasIgnored && (await git.isIgnored(dir.path, ENV_FILE_NAME)) === false) {
      try { await git.excludeLocally(dir.path, ENV_FILE_NAME); } catch {}
    }
  }
}

/**
 * The path a phone asks for, with local.env.sh (an older phone's name for the
 * file) read as local.sh when only the new one is in that folder.
 */
function phoneEnvFilePath(projectPath: string, relativePath: string) {
  if (relativePath !== LEGACY_ENV_FILE_NAME || typeof projectPath !== 'string') return relativePath;
  return !isFile(path.join(projectPath, LEGACY_ENV_FILE_NAME)) && isFile(path.join(projectPath, ENV_FILE_NAME)) ? ENV_FILE_NAME : relativePath;
}

/** Write the project folder's local.sh when it is missing; never creates the folder. */
function ensureProjectEnvFile(project: { root?: string } | null | undefined) {
  if (!project?.root || !isDirectory(project.root)) return false;
  return writeIfMissing(path.join(project.root, ENV_FILE_NAME), ENV_FILE_TEMPLATE);
}

function isFile(p: string) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

/** The project folder, then each attached folder in its order, once each: where an environment file can be. */
function envFileDirs(project: ProjectRow) {
  const dirs: Array<{ path: string; kind: string }> = [{ path: project.root, kind: 'project' }];
  const seen = new Set([realOrResolved(project.root)]);
  for (const folder of db.listProjectFolders(project.id)) {
    const real = realOrResolved(folder.path);
    if (seen.has(real)) continue;
    seen.add(real);
    dirs.push({ path: folder.path, kind: folder.mode === 'worktree' ? 'worktree' : 'folder' });
  }
  return dirs;
}

/**
 * The attached folder an outside worktree belongs to (one made in the
 * Worktrees tab next to the repository): the folder of the same repository,
 * the checkout itself before another worktree of it. Empty when there is none.
 */
async function worktreeOwner(realCwd: string, folders: ProjectFolderRow[]) {
  let common: string;
  try { common = realOrResolved(await git.gitCommonDir(realCwd)); } catch { return []; }
  const owners: ProjectFolderRow[] = [];
  for (const folder of folders) {
    try {
      if (realOrResolved(await git.gitCommonDir(folder.path)) === common) owners.push(folder);
    } catch {}
  }
  owners.sort((a, b) => Number(a.mode === 'worktree') - Number(b.mode === 'worktree'));
  return owners.slice(0, 1);
}

/**
 * The environment files a session started in cwd sources, in order, only the
 * ones that exist. In the project folder (or a folder inside it that is not
 * attached): only the project's. In an attached folder: the project's, then
 * that folder's, from the outermost when attached folders nest, so the
 * innermost wins. A worktree made outside its repository counts as the
 * repository's folder.
 */
async function envFilesFor(projectId: string, cwd?: string | null) {
  const project = db.getProject(projectId);
  if (!project) return [];
  const real = realOrResolved(cwd || project.root);
  const folders = db.listProjectFolders(projectId);
  let owners = folders.filter(folder => isInside(real, realOrResolved(folder.path)));
  if (!owners.length && !isInside(real, realOrResolved(project.root))) owners = await worktreeOwner(real, folders);
  owners.sort((a, b) => realOrResolved(a.path).length - realOrResolved(b.path).length);
  const files: string[] = [];
  const seen = new Set<string>();
  for (const dir of [project.root, ...owners.map(folder => folder.path)]) {
    const filePath = path.join(dir, ENV_FILE_NAME);
    const key = realOrResolved(filePath);
    if (seen.has(key) || !isFile(filePath)) continue;
    seen.add(key);
    files.push(filePath);
  }
  return files;
}

/**
 * The Preload tab's list: the project folder and each attached folder, with its
 * file, whether that exists, and whether Git ignores it (null outside a
 * repository), since a file of secrets in a repository could be committed.
 */
async function envFilesState(projectId: string) {
  const project = db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  const entries = await Promise.all(envFileDirs(project).map(async dir => {
    const filePath = path.join(dir.path, ENV_FILE_NAME);
    return { ...dir, filePath, exists: isFile(filePath), gitIgnored: await git.isIgnored(dir.path, ENV_FILE_NAME) };
  }));
  return { ok: true, fileName: ENV_FILE_NAME, entries };
}

function envFileDir(projectId: string, folderPath: unknown): { dir: { path: string; kind: string }; error?: undefined } | { error: string; dir?: undefined } {
  const project = db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  const dir = typeof folderPath === 'string' ? envFileDirs(project).find(item => item.path === folderPath) : null;
  if (!dir) return { error: 'Not the project folder or one of its folders' };
  return { dir };
}

/** Make the local.sh of the project folder or of an attached folder, from the template; never over one. */
function createEnvFile(projectId: string, folderPath: unknown) {
  const { dir, error } = envFileDir(projectId, folderPath);
  if (error || !dir) return { error };
  const filePath = path.join(dir.path, ENV_FILE_NAME);
  try {
    fs.writeFileSync(filePath, ENV_FILE_TEMPLATE, { encoding: 'utf8', flag: 'wx' });
  } catch (err) {
    return { error: (err as { code?: string }).code === 'EEXIST' ? `${ENV_FILE_NAME} already exists` : `Could not create ${ENV_FILE_NAME}: ${errMessage(err)}` };
  }
  return { ok: true, filePath };
}

/** Keep a folder's local.sh out of Git in this clone only (info/exclude), when the user asks. */
async function excludeEnvFile(projectId: string, folderPath: unknown) {
  const { dir, error } = envFileDir(projectId, folderPath);
  if (error || !dir) return { error };
  try {
    return { ok: true, ...(await git.excludeLocally(dir.path, ENV_FILE_NAME)) };
  } catch (err) {
    return { error: `Could not exclude ${ENV_FILE_NAME}: ${errMessage(err)}` };
  }
}

/**
 * Save the brief from the project page. CLAUDE.md and AGENTS.md always carry
 * the same text in the project root. The managed folder block is re-synced, which
 * puts it back if the user deleted it. Returns the text as written.
 */
async function saveBrief(projectId: string, content: unknown) {
  const project = db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  if (typeof content !== 'string') return { error: 'Brief must be text' };
  const text = content.endsWith('\n') || content === '' ? content : content + '\n';
  try {
    for (const file of BRIEF_FILES) fs.writeFileSync(path.join(project.root, file), text, 'utf8');
  } catch (err) {
    return { error: `Could not write the brief: ${errMessage(err)}` };
  }
  await syncProjectBrief(projectId);
  const saved = fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8');
  return { ok: true, content: saved };
}

// --- Validation helpers ---

function isDirectory(p: string) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

interface FolderSpec {
  path?: unknown;
  mode?: string | null;
  branch?: unknown;
  copyEnv?: unknown;
  [key: string]: unknown;
}

type NormalizedFolder =
  | { error: string; path?: undefined; mode?: undefined; branch?: undefined; copyEnv?: undefined }
  | { error?: undefined; path: string; mode: string; branch: string; copyEnv: string[] };

function normalizeFolderSpec(spec: FolderSpec | null | undefined): NormalizedFolder {
  if (!spec || typeof spec !== 'object') return { error: 'Folder must be an object' };
  const folderPath = typeof spec.path === 'string' ? spec.path.trim() : '';
  if (!folderPath || !path.isAbsolute(folderPath)) return { error: 'Folder path must be absolute' };
  if (!isDirectory(folderPath)) return { error: `Not a directory: ${folderPath}` };
  const mode = spec.mode || 'in-place';
  if (!FOLDER_MODES.has(mode)) return { error: `Unknown folder mode: ${mode}` };
  // Only a worktree needs .env copied; an in-place folder already has its own.
  const copyEnv = mode === 'worktree' && Array.isArray(spec.copyEnv)
    ? (spec.copyEnv as unknown[]).filter((name): name is string => typeof name === 'string')
    : [];
  return { path: path.resolve(folderPath), mode, branch: typeof spec.branch === 'string' ? spec.branch.trim() : '', copyEnv };
}

// realpath of the longest existing ancestor, with the rest joined back on.
// A session cwd may be a directory that no longer exists (a removed worktree),
// and on macOS /var is a symlink to /private/var, so comparing a resolved
// path against a realpath'd root would miss.
function realOrResolved(p: string) {
  const resolved = path.resolve(p);
  let current = resolved;
  const tail: string[] = [];
  for (;;) {
    try { return path.join(fs.realpathSync(current), ...tail); } catch {}
    const parent = path.dirname(current);
    if (parent === current) return resolved;
    tail.unshift(path.basename(current));
    current = parent;
  }
}

function isInside(child: string, parent: string) {
  if (child === parent) return true;
  return child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
}

// --- Tree node shape handed to the renderer ---

interface TrackNode {
  id: string;
  projectId: string;
  name: string;
  cwd: string | null;
  cli: string | null;
  status: string;
  sortOrder: number;
  created: string;
  sessions: SessionLike[];
}

function trackNode(row: TrackRow): TrackNode {
  return {
    id: row.id, projectId: row.projectId, name: row.name,
    cwd: row.cwd || null, cli: row.cli || null, status: row.status || 'active',
    sortOrder: row.sortOrder || 0, created: row.created,
    sessions: [],
  };
}

/** A schedule row as the renderer sees it: booleans, nulls, and nothing it cannot use. */
function scheduleNode(row: ScheduleRow) {
  return {
    id: row.id, name: row.name,
    projectId: row.projectId || null, trackId: row.trackId || null, cwd: row.cwd || null,
    prompt: row.prompt,
    every: row.every, atHour: row.atHour ?? null, atMinute: row.atMinute ?? null,
    weekday: row.weekday ?? null, cron: row.cron || null,
    cli: row.cli || null, enabled: !!row.enabled, catchUp: !!row.catchUp,
    sessionConfig: row.sessionConfig || {},
    sourceFile: row.sourceFile || null,
    lastRunAt: row.lastRunAt || null, lastSessionId: row.lastSessionId || null,
    created: row.created,
  };
}

interface ProjectNode {
  id: string;
  name: string;
  slug: string;
  root: string;
  icon: string | null;
  iconUrl: string | null;
  status: string;
  sharedBranch: boolean;
  branchName: string | null;
  defaultCwd: string | null;
  /** The Claude account chosen for it (claude-accounts.ts), null for none. */
  claudeConfigDir?: string | null;
  snoozedUntil: string | null;
  snoozedAt: string | null;
  starred: boolean;
  starRank: number | null;
  created: string;
  modified: string;
  lastActivity: string | null;
  sessionCount: number;
  addedFilesPath: string;
  addedFiles: ReturnType<typeof addedFilesAtRoot>['files'];
  hasNote: boolean;
  folders: Array<{ path: string; mode: string; sourcePath: string | null; branch: string | null; sortOrder: number }>;
  tracks: TrackNode[];
  schedules: Array<ReturnType<typeof scheduleNode>>;
  sessions: SessionLike[];
}

function projectNode(row: ProjectRow, folderRows: ProjectFolderRow[] = [], trackRows: TrackRow[] = [], scheduleRows: ScheduleRow[] = []): ProjectNode {
  const added = addedFilesAtRoot(row.root);
  const iconFile = projectIcons.findIcon(projectIconsDir(), row.id, row.icon);
  return {
    id: row.id, name: row.name, slug: row.slug, root: row.root,
    // The version of its picture, which a phone asks for with get-project-icon,
    // and the file the window shows. Both null: the square shows the initials.
    icon: iconFile ? row.icon : null,
    iconUrl: iconFile ? pathToFileURL(iconFile).href : null,
    status: row.status || 'active',
    sharedBranch: row.sharedBranch === undefined ? true : !!row.sharedBranch,
    branchName: row.branchName || null,
    defaultCwd: row.defaultCwd || null,
    claudeConfigDir: row.claudeConfigDir || null,
    snoozedUntil: row.snoozedUntil || null,
    snoozedAt: row.snoozedAt || null,
    starred: !!row.starred,
    // Its place in the Starred section (pinned-order.js), null until a drag.
    starRank: row.starred && Number.isInteger(row.starRank) ? row.starRank : null,
    created: row.created, modified: row.modified,
    lastActivity: null, sessionCount: 0,
    addedFilesPath: added.dirPath,
    addedFiles: added.files,
    // The page marks its Note button while this holds.
    hasNote: hasNote(row.root),
    folders: folderRows.map(f => ({
      path: f.path, mode: f.mode || 'in-place', sourcePath: f.sourcePath || null,
      branch: f.branch || null, sortOrder: f.sortOrder || 0,
    })),
    tracks: trackRows.map(trackNode),
    schedules: scheduleRows.map(scheduleNode),
    sessions: [],
  };
}

function loadProjectNode(id: string) {
  const row = db.getProject(id);
  if (!row) return null;
  return projectNode(row, db.listProjectFolders(id), db.listTracks(id), db.listSchedulesByProject(id));
}

// --- Create / update / delete ---

interface CreateProjectSpec {
  name?: unknown;
  folders?: unknown;
  branchName?: unknown;
  template?: unknown;
  sharedBranch?: unknown;
}

async function createProject(spec?: CreateProjectSpec | null) {
  const name = typeof spec?.name === 'string' ? spec.name.trim() : '';
  if (!name) return { error: 'Project name is required' };

  const folders: Array<Extract<NormalizedFolder, { path: string }>> = [];
  for (const raw of (Array.isArray(spec!.folders) ? spec!.folders as FolderSpec[] : [])) {
    const normalized = normalizeFolderSpec(raw);
    if (normalized.error !== undefined) return { error: normalized.error };
    if (folders.some(f => f.path === normalized.path)) continue;
    folders.push(normalized);
  }
  const branchName = typeof spec!.branchName === 'string' && spec!.branchName.trim() ? spec!.branchName.trim() : null;
  if (branchName && !BRANCH_NAME_RE.test(branchName)) return { error: `Invalid branch name: ${branchName}` };
  let template: Template | null = null;
  if (spec!.template) {
    template = readTemplate(spec!.template);
    if (!template) return { error: `Unknown template: ${spec!.template}` };
  }

  const slug = uniqueSlug(name);
  const rootDir = projectsRoot();
  const root = path.join(rootDir, slug);
  if (fs.existsSync(root)) {
    return { error: `A folder named "${slug}" already exists in ${rootDir}` };
  }

  // In-place folders are listed in the brief right away; worktree folders
  // are added after the row exists, since their path is only known once the
  // checkout is made.
  const inPlace = folders.filter(f => f.mode === 'in-place');
  try {
    fs.mkdirSync(root, { recursive: true });
    const header = template ? applyTemplate(template, root, { name, slug, root }) : null;
    writeProjectFiles(root, name, inPlace.map(f => f.path), header);
  } catch (err) {
    return { error: `Could not create ${root}: ${errMessage(err)}` };
  }

  const now = new Date().toISOString();
  const row: ProjectInput = {
    id: crypto.randomUUID(), name, slug, root,
    status: 'active',
    sharedBranch: spec!.sharedBranch === undefined ? true : !!spec!.sharedBranch,
    branchName,
    created: now, modified: now,
  };
  db.insertProject(row);
  inPlace.forEach((f, i) => db.upsertProjectFolder({ projectId: row.id, path: f.path, mode: 'in-place', sortOrder: i }));
  // A template's tracks start in the project folder and inherit the default CLI
  // unless the template names one.
  if (template) {
    template.tracks.forEach((t, i) => db.insertTrack({
      id: crypto.randomUUID(), projectId: row.id, name: t.name, cwd: null,
      cli: t.cli && isHarnessId(t.cli) ? t.cli : null, status: 'active', sortOrder: i, created: now,
    }));
  }
  projectCreated(row.id);
  for (const f of inPlace) folderChanged(row.id, { path: f.path, mode: 'in-place' }, 'attached');

  const errors: string[] = [];
  const worktrees = folders.filter(f => f.mode === 'worktree');
  // Two repositories of the same name (nested ones, often) get a folder each.
  const dirNames = uniqueNames(worktrees.map(f => path.basename(f.path)));
  for (const [i, f] of worktrees.entries()) {
    const spec = { path: f.path, branch: f.branch, copyEnv: f.copyEnv, dirName: dirNames[i] };
    const result = await attachWorktree(db.getProject(row.id)!, spec, { notify: false });
    if (result.error) errors.push(`${f.path}: ${result.error}`);
  }

  // Its plan is in the database from the start; plan files a template brought are read into it.
  const made = db.getProject(row.id);
  if (made && planMigration) planMigration.migrateProject(made);

  log.info?.(`[projects] created "${name}" at ${root}`);
  refreshPlanWatchers();
  notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(row.id), errors };
}

interface ProjectPatch {
  name?: unknown;
  status?: unknown;
  sharedBranch?: unknown;
  starred?: unknown;
  branchName?: unknown;
  defaultCwd?: unknown;
  claudeConfigDir?: unknown;
  snoozedUntil?: unknown;
}

function updateProject(id: string, patch?: ProjectPatch | null) {
  const row = db.getProject(id);
  if (!row) return { error: 'Project not found' };
  const clean: Patch = {};
  if (typeof patch?.name === 'string') {
    const name = patch.name.trim();
    if (!name) return { error: 'Project name is required' };
    clean.name = name;
  }
  if (patch?.status !== undefined) {
    if (!PROJECT_STATUSES.has(patch.status as string)) return { error: `Unknown status: ${patch.status}` };
    clean.status = patch.status;
  }
  if (patch?.sharedBranch !== undefined) clean.sharedBranch = !!patch.sharedBranch;
  if (patch?.starred !== undefined) {
    clean.starred = !!patch.starred;
    // Starred or unstarred, it loses its place: starred again, it comes after the ordered ones.
    if (clean.starred !== !!row.starred) clean.starRank = null;
  }
  if (patch?.branchName !== undefined) {
    clean.branchName = typeof patch.branchName === 'string' && patch.branchName.trim() ? patch.branchName.trim() : null;
  }
  if (patch?.defaultCwd !== undefined) {
    const cwd = normalizeCwdWithinProject(row, patch.defaultCwd);
    if (cwd.error) return { error: cwd.error };
    clean.defaultCwd = cwd.cwd;
  }
  if (patch?.claudeConfigDir !== undefined) {
    const account = patch.claudeConfigDir || null;
    if (account !== null && !isClaudeAccount(account)) return { error: 'This Claude folder is not known. Add it first.' };
    clean.claudeConfigDir = account;
  }
  if (patch?.snoozedUntil !== undefined) {
    const snooze = normalizeSnooze(row, patch.snoozedUntil, clean.status || row.status);
    if ('error' in snooze) return { error: snooze.error };
    Object.assign(clean, snooze);
  } else if (clean.status === 'done' && row.snoozedUntil) {
    // Finishing a project ends its snooze; Done is not a place to wake up into.
    clean.snoozedUntil = null;
    clean.snoozedAt = null;
  }
  if (!Object.keys(clean).length) return { ok: true, project: loadProjectNode(id) };
  // A star is not work on the project: it leaves the modified time alone.
  if (Object.keys(clean).some(key => key !== 'starred' && key !== 'starRank')) clean.modified = new Date().toISOString();
  db.updateProject(id, clean);
  // The brief's title comes from the project name, so a rename rewrites it.
  if (clean.name) syncProjectBrief(id).catch(err => log.error?.('[projects] could not retitle the brief', err));
  notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(id) };
}

/**
 * The Starred section in the order given, from a drag in the sidebar or on a
 * phone (pinned-order.js): the first one is 0. A project not starred keeps no
 * place. Like a star, an order is not work on a project.
 */
function setStarredOrder(ids: unknown) {
  if (!Array.isArray(ids)) return { error: 'The order is a list of projects' };
  const rows = (ids as unknown[]).map(id => (typeof id === 'string' ? db.getProject(id) : null));
  if (rows.some(row => !row)) return { error: 'Unknown project in the order' };
  (rows as ProjectRow[]).forEach((row, rank) => { if (row.starred) db.updateProject(row.id, { starRank: rank }); });
  notifyRendererProjectsChanged();
  return { ok: true };
}

/**
 * A snooze is a wake time in the future, or null to wake now. Snoozing again
 * to the same instant keeps the original snoozedAt, so a repeated click does
 * not churn the row. Only visibility changes: sessions keep running.
 */
function normalizeSnooze(row: ProjectRow, value: unknown, status: unknown): { snoozedUntil: string | null; snoozedAt: string | null } | { error: string } {
  if (value === null || value === '') return { snoozedUntil: null, snoozedAt: null };
  if (typeof value !== 'string') return { error: 'Wake time must be an ISO date' };
  const wake = Date.parse(value);
  if (!Number.isFinite(wake)) return { error: 'Wake time must be an ISO date' };
  if (wake <= Date.now()) return { error: 'Wake time must be in the future' };
  if (status === 'done') return { error: 'A finished project cannot be snoozed' };
  const iso = new Date(wake).toISOString();
  const sameWake = row.snoozedUntil && Date.parse(row.snoozedUntil) === wake && row.snoozedAt;
  return { snoozedUntil: iso, snoozedAt: sameWake ? row.snoozedAt : new Date().toISOString() };
}

/**
 * The project's picture: a base64 PNG the window made (src/common/project-icon.ts),
 * or null to show the initials again. Like a star, it is not work on the
 * project: the modified time stays.
 */
function setProjectIcon(id: string, png: unknown) {
  const row = db.getProject(id);
  if (!row) return { error: 'Project not found' };
  let version: string | null = null;
  if (png !== null) {
    const decoded = projectIcons.decodeIcon(png);
    if (decoded.error) return { error: decoded.error };
    try {
      version = projectIcons.writeIcon(projectIconsDir(), id, decoded.bytes);
    } catch (err) {
      return { error: `Could not save the icon: ${errMessage(err)}` };
    }
  }
  db.updateProject(id, { icon: version });
  try {
    projectIcons.removeIcons(projectIconsDir(), id, version ?? undefined);
  } catch (err) {
    log.error?.('[projects] could not remove an old icon', err);
  }
  notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(id) };
}

/** The picture as a data: URL, for a phone, which cannot read the file. */
function projectIcon(id: string) {
  const row = db.getProject(id);
  if (!row) return { error: 'Project not found' };
  const file = projectIcons.findIcon(projectIconsDir(), id, row.icon);
  if (!file) return { ok: true, icon: null, dataUrl: null };
  return { ok: true, icon: row.icon, dataUrl: `data:image/png;base64,${fs.readFileSync(file).toString('base64')}` };
}

/** Rows and its picture only. The folder on disk and every session stay. */
function deleteProject(id: string) {
  const row = db.getProject(id);
  if (!row) return { error: 'Project not found' };
  const folders = db.listProjectFolders(id);
  // Its plan is only in the database: kept as files first, or the project stays.
  const kept = exportPlanBeforeDelete(row);
  if ('error' in kept) return { error: kept.error };
  db.deleteProject(id);
  try {
    projectIcons.removeIcons(projectIconsDir(), id);
  } catch (err) {
    log.error?.('[projects] could not remove the icon', err);
  }
  log.info?.(`[projects] removed "${row.name}" (folder kept at ${row.root})`);
  for (const folder of folders) folderChanged(id, folder, 'detached');
  projectDeleted(id, row.root);
  refreshPlanWatchers();
  notifyRendererProjectsChanged();
  return { ok: true, root: row.root, ...(kept.dir ? { planExport: kept.dir } : {}) };
}

async function attachFolder(id: string, spec: FolderSpec | null | undefined) {
  const row = db.getProject(id);
  if (!row) return { error: 'Project not found' };
  const normalized = normalizeFolderSpec(spec);
  if (normalized.error !== undefined) return { error: normalized.error };
  if (normalized.mode === 'worktree') return attachWorktree(row, normalized);
  const existing = db.listProjectFolders(id);
  if (existing.some(f => f.path === normalized.path)) return { ok: true, project: loadProjectNode(id) };
  const sortOrder = existing.reduce((max, f) => Math.max(max, f.sortOrder || 0), -1) + 1;
  db.upsertProjectFolder({ projectId: id, path: normalized.path, mode: 'in-place', sortOrder });
  db.updateProject(id, { modified: new Date().toISOString() });
  await syncProjectBrief(id);
  folderChanged(id, { path: normalized.path, mode: 'in-place' }, 'attached');
  notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(id) };
}

// --- .env files ---
//
// git worktree add checks out tracked files only, so a repository's .env stays
// behind in the source checkout and the new worktree cannot run the app. The
// new project dialog lists what it found and the user picks; nothing is copied
// unless a name was asked for.

/** A sample file is listed but never picked by default: it is usually tracked already. */
function isEnvSample(name: string) {
  return /^\.env\.(example|sample|template|dist)$/i.test(path.basename(name));
}

/**
 * The .env files recursively within a folder: `.env` and `.env.*`, sorted, files
 * only, as relative paths. Hidden directories, dependency folders and symlinks are skipped.
 * Big files are left out — a .env is a few lines, and anything large
 * under that name is something else.
 */
function listEnvFiles(dir: unknown) {
  const root = typeof dir === 'string' ? path.resolve(dir.trim()) : '';
  if (!root || !isDirectory(root)) return [];
  const names: string[] = [];
  const pending = [''];
  while (pending.length) {
    const relativeDir = pending.pop()!;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(path.join(root, relativeDir), { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const relativePath = path.join(relativeDir, entry.name);
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && !ENV_SKIP_DIRS.has(entry.name)) pending.push(relativePath);
        continue;
      }
      // Do not follow symlinks, including links to directories outside the repo.
      if (!entry.isFile()) continue;
      if (entry.name !== '.env' && !entry.name.startsWith('.env.')) continue;
      try { if (fs.statSync(path.join(root, relativePath)).size > ENV_FILE_MAX_BYTES) continue; } catch { continue; }
      names.push(relativePath);
    }
  }
  names.sort();
  return names;
}

/** The names the dialog ticks for the user: everything but the samples. */
function defaultEnvSelection(dir: unknown) {
  return listEnvFiles(dir).filter(name => !isEnvSample(name));
}

/**
 * Copy the named .env files from one folder to another. A name the source
 * does not actually have is ignored, so the renderer can never name a path of
 * its own, and an existing destination is never overwritten.
 */
function copyEnvFiles(source: string, target: string, names: unknown) {
  const wanted: string[] = Array.isArray(names) ? names : [];
  if (!wanted.length) return { copied: [] as string[], skipped: [] as string[] };
  const available = new Set(listEnvFiles(source));
  const copied: string[] = [];
  const skipped: string[] = [];
  for (const name of wanted) {
    if (!available.has(name)) { skipped.push(name); continue; }
    const dest = path.join(target, name);
    if (fs.existsSync(dest)) { skipped.push(name); continue; }
    try {
      // Create missing parents, but never copy through a destination symlink.
      let parent = target;
      for (const part of name.split(path.sep).slice(0, -1)) {
        parent = path.join(parent, part);
        try { fs.mkdirSync(parent); } catch (err) { if ((err as { code?: string }).code !== 'EEXIST') throw err; }
        const stat = fs.lstatSync(parent);
        if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unsafe destination directory');
      }
      fs.copyFileSync(path.join(source, name), dest, fs.constants.COPYFILE_EXCL);
      fs.chmodSync(dest, fs.statSync(path.join(source, name)).mode & 0o777);
      copied.push(name);
    } catch (err) {
      log.error?.(`[projects] could not copy ${name} into ${target}`, err);
      skipped.push(name);
    }
  }
  return { copied, skipped };
}

/** The branch a project's worktrees use: one shared name, or per folder. */
function worktreeBranchFor(project: ProjectRow, requested: unknown) {
  if (project.sharedBranch === undefined || project.sharedBranch) return project.branchName || project.slug;
  return (typeof requested === 'string' && requested.trim()) ? requested.trim() : project.slug;
}

/**
 * Check a repository out under <project>/repos/<name> (its folder's name, or
 * spec.dirName) on the project's branch and attach that checkout. Git creates
 * the branch and worktree registration; Axiboard writes no instruction files
 * or ignore rules in the repository.
 */
interface WorktreeSpec {
  path?: unknown;
  branch?: unknown;
  copyEnv?: unknown;
  dirName?: string;
}

async function attachWorktree(project: ProjectRow, spec: WorktreeSpec | null | undefined, { notify = true } = {}) {
  const source = typeof spec?.path === 'string' ? path.resolve(spec.path.trim()) : '';
  if (!source || !isDirectory(source)) return { error: `Not a directory: ${source || spec?.path}` };
  let top: string;
  try { top = await git.repoRoot(source); } catch { return { error: `${source} is not inside a git repository` }; }
  if (realOrResolved(top) !== realOrResolved(source)) {
    return { error: `${source} is not the root of a git repository (${top} is)` };
  }
  const branch = worktreeBranchFor(project, spec!.branch);
  if (!BRANCH_NAME_RE.test(branch)) return { error: `Invalid branch name: ${branch}` };

  const existing = db.listProjectFolders(project.id);
  if (existing.some(f => f.sourcePath === source)) return { error: 'That repository is already attached on a branch' };
  const target = path.join(project.root, REPOS_DIR, spec!.dirName || path.basename(source));
  if (fs.existsSync(target)) return { error: `${target} already exists` };
  if (existing.some(f => f.path === target)) return { error: 'That folder is already attached' };

  try {
    fs.mkdirSync(path.join(project.root, REPOS_DIR), { recursive: true });
    await git.worktreeAdd(source, target, branch);
  } catch (err) {
    return { error: `git worktree add failed: ${errMessage(err)}` };
  }

  // The checkout has tracked files only. Bring the .env files the user picked
  // across so a session in the worktree can run the app. Never fatal: the
  // worktree is attached either way.
  const env = copyEnvFiles(source, target, spec!.copyEnv);
  if (env.copied.length) log.info?.(`[projects] copied ${env.copied.join(', ')} into ${target}`);

  const sortOrder = existing.reduce((max, f) => Math.max(max, f.sortOrder || 0), -1) + 1;
  db.upsertProjectFolder({ projectId: project.id, path: target, mode: 'worktree', sourcePath: source, branch, sortOrder });
  db.updateProject(project.id, { modified: new Date().toISOString() });
  await syncProjectBrief(project.id);
  log.info?.(`[projects] worktree ${target} on ${branch} from ${source}`);
  folderChanged(project.id, { path: target, mode: 'worktree', sourcePath: source, branch }, 'attached');
  if (notify) notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(project.id), folder: { path: target, mode: 'worktree', sourcePath: source, branch }, copiedEnv: env.copied };
}

/**
 * Detach a folder. For a worktree folder, removeWorktree also deletes the
 * checkout (never the branch); a dirty checkout is refused with dirty: true
 * unless force is set, so the caller can ask before losing changes.
 */
async function detachFolder(id: string, folderPath: string, opts: { removeWorktree?: boolean; force?: boolean } = {}) {
  const row = db.getProject(id);
  if (!row) return { error: 'Project not found' };
  const folder = db.listProjectFolders(id).find(f => f.path === folderPath) || null;
  let worktreeRemoved = false;
  if (folder?.mode === 'worktree') {
    if (opts.removeWorktree && fs.existsSync(folder.path)) {
      try {
        await git.worktreeRemove(folder.sourcePath, folder.path, { force: !!opts.force });
        worktreeRemoved = true;
      } catch (err) {
        return { error: `Could not remove the worktree: ${errMessage(err)}`, dirty: git.isDirtyWorktreeError(err) };
      }
    }
  }
  db.deleteProjectFolder(id, folderPath);
  // A default or track cwd that pointed into the detached folder falls back
  // to the project folder rather than a place the project no longer works in.
  if (row.defaultCwd && isInside(realOrResolved(row.defaultCwd), realOrResolved(folderPath))) {
    db.updateProject(id, { defaultCwd: null });
  }
  for (const track of db.listTracks(id)) {
    if (track.cwd && isInside(realOrResolved(track.cwd), realOrResolved(folderPath))) db.updateTrack(track.id, { cwd: null });
  }
  db.updateProject(id, { modified: new Date().toISOString() });
  await syncProjectBrief(id);
  if (folder) folderChanged(id, folder, 'detached');
  notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(id), worktreeRemoved };
}

/** Source repository of a project worktree folder, for task inheritance. */
function worktreeParentFor(folderPath: string | null | undefined) {
  if (!folderPath) return null;
  const folder = db.listAllProjectFolders().find(f => f.mode === 'worktree' && f.path === folderPath);
  return folder?.sourcePath || null;
}

/**
 * Attach a worktree that already exists (made in the Worktrees tab, by Claude,
 * or by hand) as a worktree folder of the project. Git is not run: the
 * caller has checked that folderPath is a worktree of sourcePath.
 */
async function registerWorktreeFolder(projectId: string, { path: folderPath, sourcePath, branch }: { path?: unknown; sourcePath?: unknown; branch?: unknown } = {}) {
  const row = db.getProject(projectId);
  if (!row) return { error: 'Project not found' };
  const target = typeof folderPath === 'string' ? path.resolve(folderPath) : '';
  const source = typeof sourcePath === 'string' ? path.resolve(sourcePath) : '';
  if (!target || !isDirectory(target)) return { error: `Not a directory: ${folderPath}` };
  if (!source || !isDirectory(source)) return { error: `Not a directory: ${sourcePath}` };
  const existing = db.listProjectFolders(projectId);
  if (existing.some(f => realOrResolved(f.path) === realOrResolved(target))) return { error: 'That folder is already attached' };
  const sortOrder = existing.reduce((max, f) => Math.max(max, f.sortOrder || 0), -1) + 1;
  const folder = { path: target, mode: 'worktree', sourcePath: source, branch: typeof branch === 'string' ? branch : '' };
  db.upsertProjectFolder({ projectId, ...folder, sortOrder });
  db.updateProject(projectId, { modified: new Date().toISOString() });
  await syncProjectBrief(projectId);
  folderChanged(projectId, folder, 'attached');
  notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(projectId), folder };
}

/**
 * A folder of the project moved on disk (git worktree move): carry its row,
 * and the default and track cwds that pointed inside it, to the new path.
 * Sessions keep the cwd they ran in; only what starts new sessions moves.
 */
async function moveFolderPath(projectId: string, fromPath: unknown, toPath: unknown) {
  const row = db.getProject(projectId);
  if (!row) return { error: 'Project not found' };
  const from = path.resolve(String(fromPath || ''));
  const to = path.resolve(String(toPath || ''));
  const moveInside = (cwd: string | null | undefined) => {
    if (!cwd) return null;
    const resolved = path.resolve(cwd);
    if (resolved !== from && !isInside(resolved, from)) return null;
    return path.join(to, path.relative(from, resolved));
  };
  const folder = db.listProjectFolders(projectId).find(f => path.resolve(f.path) === from);
  if (folder) {
    db.deleteProjectFolder(projectId, folder.path);
    db.upsertProjectFolder({ ...folder, projectId, path: to });
  }
  const defaultCwd = moveInside(row.defaultCwd);
  if (defaultCwd) db.updateProject(projectId, { defaultCwd });
  for (const track of db.listTracks(projectId)) {
    const cwd = moveInside(track.cwd);
    if (cwd) db.updateTrack(track.id, { cwd });
  }
  db.updateProject(projectId, { modified: new Date().toISOString() });
  if (folder) {
    await syncProjectBrief(projectId);
    folderChanged(projectId, folder, 'detached');
    folderChanged(projectId, { ...folder, path: to }, 'attached');
  }
  notifyRendererProjectsChanged();
  return { ok: true, moved: !!folder, project: loadProjectNode(projectId) };
}

// --- Launch context ---

/**
 * Extra directories for a session that belongs to a project: the project
 * folder and every attached folder, except the cwd itself and anything
 * already under it. A parent of the cwd (the project folder above a worktree,
 * a repo above a track that starts in one of its subfolders) is added too:
 * the CLI only edits under the cwd unless told otherwise, and the plan and
 * todos live in the project folder. Claude loads CLAUDE.md from added
 * directories when CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD is set, so a
 * session started in a repo still gets the brief and a session started in the
 * project folder sees each repo's instructions.
 */
function launchContext(projectId: string, cwd?: string | null) {
  const project = db.getProject(projectId);
  if (!project) return null;
  const real = realOrResolved(cwd || project.root);
  const folders = db.listProjectFolders(projectId);
  const candidates = [project.root, ...folders.map(f => f.path)];
  const addDirs: string[] = [];
  for (const p of candidates) {
    const realP = realOrResolved(p);
    if (realP === real || isInside(realP, real)) continue;
    if (!addDirs.includes(p)) addDirs.push(p);
  }
  // Starting inside a project worktree: the caller must not ask the CLI for
  // another worktree on top of it.
  const worktree = folders.some(f => f.mode === 'worktree' && isInside(real, realOrResolved(f.path)));
  return {
    addDirs,
    env: addDirs.length ? { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' } : {},
    worktree,
  };
}

/** The Claude account chosen for the project's sessions and terminals, or null (local.sh and the shell decide). */
function claudeAccountOf(projectId: string): string | null {
  return db.getProject(projectId)?.claudeConfigDir || null;
}

/** addDirs travels as a comma-separated string (see harnesses buildLaunchArgs). */
function mergeAddDirs(existing: unknown, extra?: string[] | null) {
  const list = String(existing || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const dir of extra || []) if (!list.includes(dir)) list.push(dir);
  return list.join(',');
}

// --- Tracks ---

/**
 * Where sessions start, for a project's default or a track. It has to be the
 * project folder, an attached folder, or somewhere inside one of them; null
 * means "not set" (the project folder, or for a track the project's default).
 * Returns { cwd } or { error }.
 */
type CwdResult = { cwd: string | null; error?: undefined } | { error: string; cwd?: undefined };

function normalizeCwdWithinProject(project: ProjectRow, cwd: unknown): CwdResult {
  if (cwd === undefined || cwd === null || cwd === '') return { cwd: null };
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return { error: 'Folder must be an absolute path' };
  const resolved = path.resolve(cwd);
  if (!isDirectory(resolved)) return { error: `Not a directory: ${resolved}` };
  const real = realOrResolved(resolved);
  const allowed = [project.root, ...db.listProjectFolders(project.id).map(f => f.path)];
  if (!allowed.some(p => isInside(real, realOrResolved(p)))) {
    return { error: 'Folder must be the project folder, an attached folder, or inside one of them' };
  }
  return { cwd: resolved };
}
const normalizeTrackCwd = normalizeCwdWithinProject;

function normalizeTrackCli(cli: unknown): { cli: string | null; error?: undefined } | { error: string; cli?: undefined } {
  if (cli === undefined || cli === null || cli === '') return { cli: null };
  if (typeof cli !== 'string' || !isHarnessId(cli)) return { error: `Unknown CLI: ${cli}` };
  return { cli };
}

function createTrack(projectId: string, spec?: { name?: unknown; cwd?: unknown; cli?: unknown } | null) {
  const project = db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  const name = typeof spec?.name === 'string' ? spec.name.trim() : '';
  if (!name) return { error: 'Track name is required' };
  const cwd = normalizeTrackCwd(project, spec!.cwd);
  if (cwd.error !== undefined) return { error: cwd.error };
  const cli = normalizeTrackCli(spec!.cli);
  if (cli.error !== undefined) return { error: cli.error };
  const existing = db.listTracks(projectId);
  const sortOrder = existing.reduce((max, t) => Math.max(max, t.sortOrder || 0), -1) + 1;
  const row: TrackRow = {
    id: crypto.randomUUID(), projectId, name, cwd: cwd.cwd, cli: cli.cli,
    status: 'active', sortOrder, created: new Date().toISOString(),
  };
  db.insertTrack(row);
  db.updateProject(projectId, { modified: row.created });
  notifyRendererProjectsChanged();
  return { ok: true, track: trackNode(row), project: loadProjectNode(projectId) };
}

function updateTrack(id: string, patch?: { name?: unknown; cwd?: unknown; cli?: unknown; status?: unknown; sortOrder?: unknown } | null) {
  const track = db.getTrack(id);
  if (!track) return { error: 'Track not found' };
  const project = db.getProject(track.projectId);
  if (!project) return { error: 'Project not found' };
  const clean: Patch = {};
  if (typeof patch?.name === 'string') {
    const name = patch.name.trim();
    if (!name) return { error: 'Track name is required' };
    clean.name = name;
  }
  if (patch?.cwd !== undefined) {
    const cwd = normalizeTrackCwd(project, patch.cwd);
    if (cwd.error) return { error: cwd.error };
    clean.cwd = cwd.cwd;
  }
  if (patch?.cli !== undefined) {
    const cli = normalizeTrackCli(patch.cli);
    if (cli.error) return { error: cli.error };
    clean.cli = cli.cli;
  }
  if (patch?.status !== undefined) {
    if (!PROJECT_STATUSES.has(patch.status as string)) return { error: `Unknown status: ${patch.status}` };
    clean.status = patch.status;
  }
  if (patch?.sortOrder !== undefined) clean.sortOrder = Number(patch.sortOrder) || 0;
  if (!Object.keys(clean).length) return { ok: true, track: trackNode(track) };
  db.updateTrack(id, clean);
  db.updateProject(track.projectId, { modified: new Date().toISOString() });
  notifyRendererProjectsChanged();
  return { ok: true, track: trackNode(db.getTrack(id)!) };
}

/** Sessions keep their project and a snapshot of the deleted track's name. */
function deleteTrack(id: string, { archiveSessions = false }: { archiveSessions?: boolean } = {}) {
  const track = db.getTrack(id);
  if (!track) return { error: 'Track not found' };
  const sessionIds = db.deleteTrack(id, { archiveSessions }) || [];
  db.updateProject(track.projectId, { modified: new Date().toISOString() });
  notifyRendererProjectsChanged();
  return { ok: true, projectId: track.projectId, formerTrackName: track.name, sessionIds };
}

// --- Schedules ---
// A saved prompt plus a time. When it fires, the renderer starts an ordinary
// session with the prompt as its first message (initialPrompt) and the
// schedule's id on the launch options, so the session row can show where it
// came from. A row lives in exactly one place: with a projectId it belongs to
// the project view (under trackId, null = General) and runs in the track's
// cwd; without one it is a folder schedule listed on the Sessions tab under
// `cwd`. Timing is fields, not cron, except for rows imported from the old
// schedule-*.md files (every = 'cron').

const SCHEDULE_TIMING_KEYS: Array<keyof ScheduleSpec> = ['every', 'atHour', 'atMinute', 'weekday', 'cron'];

/** Validate the timing fields of a spec. Returns { timing } or { error }. */
interface ScheduleSpec {
  every?: unknown;
  atHour?: unknown;
  atMinute?: unknown;
  weekday?: unknown;
  cron?: unknown;
  projectId?: unknown;
  trackId?: unknown;
  cwd?: unknown;
  name?: unknown;
  prompt?: unknown;
  cli?: unknown;
  sessionConfig?: unknown;
  enabled?: unknown;
  catchUp?: unknown;
  sourceFile?: unknown;
}

interface ScheduleTiming {
  every: string;
  atHour: number | null;
  atMinute: number | null;
  weekday: number | null;
  cron: string | null;
}

type TimingResult = { error: string; timing?: undefined } | { error?: undefined; timing: ScheduleTiming };

function normalizeScheduleTiming(spec: ScheduleSpec, existing: ScheduleRow | null = null): TimingResult {
  const every = spec.every === undefined ? existing?.every : spec.every;
  if (!scheduleTime.EVERY_VALUES.has(every)) return { error: 'Pick when the task runs' };
  const pick = (key: 'atHour' | 'atMinute' | 'weekday', lo: number, hi: number, fallback: number): number | { error: string } => {
    const raw = spec[key] === undefined ? existing?.[key] : spec[key];
    if (raw === null || raw === undefined || raw === '') return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < lo || n > hi) return { error: `${key} must be between ${lo} and ${hi}` };
    return n;
  };
  const timing: ScheduleTiming = { every: every as string, atHour: null, atMinute: null, weekday: null, cron: null };
  if (every === 'cron') {
    // Only an imported file gets here, and the dialog never edits the cron:
    // picking a preset replaces it. Keep whatever the row already has.
    const cron = spec.cron === undefined ? existing?.cron : spec.cron;
    if (typeof cron !== 'string' || cron.trim().split(/\s+/).length !== 5) return { error: 'A cron schedule needs five fields' };
    timing.cron = cron.trim();
    return { timing };
  }
  if (every === 'hour' || every === 'day' || every === 'weekdays' || every === 'week') {
    const m = pick('atMinute', 0, 59, 0);
    if (typeof m === 'object') return m;
    timing.atMinute = m;
  }
  if (every === 'day' || every === 'weekdays' || every === 'week') {
    const h = pick('atHour', 0, 23, 9);
    if (typeof h === 'object') return h;
    timing.atHour = h;
  }
  if (every === 'week') {
    const d = pick('weekday', 0, 6, 1);
    if (typeof d === 'object') return d;
    timing.weekday = d;
  }
  return { timing };
}

/** Where a schedule belongs: { projectId, trackId, cwd } or { error }. */
type PlaceResult =
  | { error: string; projectId?: undefined; trackId?: undefined; cwd?: undefined }
  | { error?: undefined; projectId: string | null; trackId: string | null; cwd: string | null };

function normalizeSchedulePlace(spec: ScheduleSpec): PlaceResult {
  const projectId = (spec.projectId || null) as string | null;
  if (projectId) {
    const project = db.getProject(projectId);
    if (!project) return { error: 'Project not found' };
    let trackId = (spec.trackId || null) as string | null;
    if (trackId) {
      const track = db.getTrack(trackId);
      if (!track || track.projectId !== projectId) return { error: 'Track not found in that project' };
    }
    return { projectId, trackId, cwd: null };
  }
  const cwd = typeof spec.cwd === 'string' ? spec.cwd.trim() : '';
  if (!cwd || !path.isAbsolute(cwd)) return { error: 'A folder schedule needs a folder' };
  if (!isDirectory(cwd)) return { error: `Not a directory: ${cwd}` };
  return { projectId: null, trackId: null, cwd: path.resolve(cwd) };
}

function listSchedules() {
  return db.listSchedules().map(scheduleNode);
}

function normalizeScheduleConfig(value: unknown): { error: string; config?: undefined } | { config: Record<string, unknown>; error?: undefined } {
  try {
    const config = sessionConfig.normalizeByCli(value);
    for (const runtime of Object.keys(config)) {
      if (!isHarnessId(runtime)) return { error: `Unknown CLI: ${runtime}` };
    }
    return { config };
  } catch (err) { return { error: errMessage(err) }; }
}

function createSchedule(spec?: ScheduleSpec | null) {
  const name = typeof spec?.name === 'string' ? spec.name.trim() : '';
  if (!name) return { error: 'Give the task a name' };
  const prompt = typeof spec?.prompt === 'string' ? spec.prompt.trim() : '';
  if (!prompt) return { error: 'The task needs a prompt' };
  const place = normalizeSchedulePlace(spec || {});
  if (place.error !== undefined) return { error: place.error };
  const timing = normalizeScheduleTiming(spec || {});
  if (timing.error !== undefined) return { error: timing.error };
  const cli = normalizeTrackCli(spec!.cli);
  if (cli.error !== undefined) return { error: cli.error };
  const config = normalizeScheduleConfig(spec!.sessionConfig === undefined ? {} : spec!.sessionConfig);
  if (config.error !== undefined) return config;
  const row: ScheduleInput = {
    id: crypto.randomUUID(), name, ...place, prompt, ...timing.timing, cli: cli.cli,
    sessionConfig: config.config,
    enabled: spec!.enabled !== false, catchUp: !!spec!.catchUp,
    sourceFile: typeof spec!.sourceFile === 'string' ? spec!.sourceFile : null,
    created: new Date().toISOString(),
  };
  db.insertSchedule(row);
  if (row.projectId) db.updateProject(row.projectId, { modified: row.created });
  notifyRendererProjectsChanged();
  return { ok: true, schedule: scheduleNode(db.getSchedule(row.id)!) };
}

function updateSchedule(id: string, patch?: ScheduleSpec | null) {
  const row = db.getSchedule(id);
  if (!row) return { error: 'Schedule not found' };
  const clean: Patch = {};
  if (patch?.sessionConfig !== undefined) {
    const config = normalizeScheduleConfig(patch.sessionConfig);
    if (config.error) return config;
    clean.sessionConfig = config.config;
  }
  if (typeof patch?.name === 'string') {
    const name = patch.name.trim();
    if (!name) return { error: 'Give the task a name' };
    clean.name = name;
  }
  if (typeof patch?.prompt === 'string') {
    const prompt = patch.prompt.trim();
    if (!prompt) return { error: 'The task needs a prompt' };
    clean.prompt = prompt;
  }
  // A schedule can move between tracks of its project, but never between a
  // project and a folder: that is a different row in a different place.
  if (patch?.trackId !== undefined) {
    if (!row.projectId) return { error: 'A folder schedule has no track' };
    const trackId = (patch.trackId || null) as string | null;
    if (trackId) {
      const track = db.getTrack(trackId);
      if (!track || track.projectId !== row.projectId) return { error: 'Track not found in that project' };
    }
    clean.trackId = trackId;
  }
  if (SCHEDULE_TIMING_KEYS.some(k => patch?.[k] !== undefined)) {
    const timing = normalizeScheduleTiming(patch!, row);
    if (timing.error) return { error: timing.error };
    Object.assign(clean, timing.timing);
  }
  if (patch?.cli !== undefined) {
    const cli = normalizeTrackCli(patch.cli);
    if (cli.error) return { error: cli.error };
    clean.cli = cli.cli;
  }
  if (patch?.enabled !== undefined) clean.enabled = !!patch.enabled;
  if (patch?.catchUp !== undefined) clean.catchUp = !!patch.catchUp;
  if (!Object.keys(clean).length) return { ok: true, schedule: scheduleNode(row) };
  db.updateSchedule(id, clean);
  if (row.projectId) db.updateProject(row.projectId, { modified: new Date().toISOString() });
  notifyRendererProjectsChanged();
  return { ok: true, schedule: scheduleNode(db.getSchedule(id)!) };
}

function deleteSchedule(id: string) {
  const row = db.getSchedule(id);
  if (!row) return { error: 'Schedule not found' };
  db.deleteSchedule(id);
  if (row.projectId) db.updateProject(row.projectId, { modified: new Date().toISOString() });
  notifyRendererProjectsChanged();
  return { ok: true };
}

/**
 * Why a schedule is not firing right now, in words, or null when it would.
 * Pausing is derived: a done project or track pauses its schedules and
 * reopening resumes them, with nothing stored.
 */
function schedulePausedReason(row: ScheduleRow) {
  if (!row.enabled) return 'off';
  if (!row.projectId) return null;
  const project = db.getProject(row.projectId);
  if (!project) return 'project missing';
  if (project.status === 'done') return 'project done';
  if (row.trackId) {
    const track = db.getTrack(row.trackId);
    if (track && track.status === 'done') return 'track done';
  }
  return null;
}

/**
 * Everything the renderer needs to start the session for a schedule, resolved
 * now rather than stored: a project schedule runs where its track's sessions
 * start, so moving the track moves it. { schedule, target, runtime } or
 * { error }.
 */
function resolveScheduleLaunch(id: string) {
  const row = db.getSchedule(id);
  if (!row) return { error: 'Schedule not found' };
  const context = resolveScheduleContext(row);
  if (context.error !== undefined) return context;
  if (!isDirectory(context.target.projectPath)) return { error: `Not a directory: ${context.target.projectPath}` };
  return { schedule: scheduleNode(row), ...context };
}

// Shared by the dialog's preview and the actual launch. Defaults are resolved
// from the current track/project folder, never copied into the schedule row.
interface ScheduleTarget {
  projectPath: string;
  projectId: string | null;
  trackId: string | null;
  projectName: string | null;
}

function resolveScheduleContext(row: ScheduleRow): { error: string; target?: undefined; runtime?: undefined } | { error?: undefined; target: ScheduleTarget; runtime: string } {
  let target: ScheduleTarget;
  let runtime: string | null = row.cli || null;
  if (row.projectId) {
    const project = db.getProject(row.projectId);
    if (!project) return { error: 'Project not found' };
    const track = row.trackId ? db.getTrack(row.trackId) : null;
    if (row.trackId && (!track || track.projectId !== project.id)) return { error: 'Track not found in that project' };
    target = {
      projectPath: track?.cwd || project.defaultCwd || project.root,
      projectId: project.id,
      trackId: track ? track.id : null,
      projectName: project.name,
    };
    if (!runtime && track?.cli) runtime = track.cli;
  } else {
    if (typeof row.cwd !== 'string' || !path.isAbsolute(row.cwd)) return { error: 'A folder schedule needs a folder' };
    target = { projectPath: row.cwd, projectId: null, trackId: null, projectName: null };
  }
  return { target, runtime: runtime || 'claude' };
}

/**
 * The schedules that should fire in the minute containing `now`. `isBusy`
 * says whether a session id is still working (the CLI busy, not merely the
 * terminal open): a schedule whose last run has not finished is skipped
 * rather than doubled up.
 */
function dueSchedules(now: Date, isBusy: (sessionId: string) => boolean = () => false) {
  const out: string[] = [];
  for (const row of db.listSchedules()) {
    if (schedulePausedReason(row)) continue;
    if (!scheduleTime.dueThisMinute(row, now)) continue;
    if (row.lastSessionId && isBusy(row.lastSessionId)) {
      log.info?.(`[schedule] Skipping ${row.name} — previous run still working`);
      continue;
    }
    out.push(row.id);
  }
  return out;
}

/** Schedules that asked to catch up and were due while the app was closed. */
function missedSchedules(now: Date, isBusy: (sessionId: string) => boolean = () => false) {
  const out: string[] = [];
  for (const row of db.listSchedules()) {
    if (schedulePausedReason(row)) continue;
    if (!scheduleTime.missedRun(row, now.getTime())) continue;
    if (row.lastSessionId && isBusy(row.lastSessionId)) continue;
    out.push(row.id);
  }
  return out;
}

/** Called from open-terminal when the launch options name a schedule. */
function recordScheduleRun(scheduleId: string | null | undefined, sessionId: string) {
  if (!scheduleId || !db.getSchedule(scheduleId)) return false;
  db.recordScheduleRun(scheduleId, sessionId, new Date().toISOString());
  notifyRendererProjectsChanged();
  return true;
}

/** Preserve the old runner's options without inheriting new folder defaults. */
function legacyScheduleConfig(cli: Record<string, unknown> = {}) {
  return sessionConfig.normalizeByCli({ claude: {
    permissionMode: cli['permission-mode'] === 'default' ? null : cli['permission-mode'] || 'acceptEdits',
    allowedTools: cli['allowed-tools'] || 'Bash,Read,Write,Edit,Glob,Grep,WebFetch,WebSearch',
    appendSystemPrompt: cli['append-system-prompt'] || '',
    addDirs: cli['add-dirs'] || '',
    dangerouslySkipPermissions: false,
    worktree: false, worktreeName: '', chrome: false, mcpEmulation: false,
    preLaunchCmd: '', customArgs: '',
    // The old runner passed --model. Effort did not exist, so it is pinned
    // unset rather than picking up a folder default the old run never had.
    model: cli.model || '',
    effort: '',
    // Budget is deliberately omitted from legacy migration.
  } });
}

/**
 * Import each old file-based schedule once. Each schedule-*.md becomes
 * a folder schedule on the folder it sits in. The file stays the source of
 * truth: the prompt tells the CLI to read it. Returns how many were imported.
 */
interface ScannedSchedule {
  filePath?: string;
  projectPath?: string;
  cli?: Record<string, unknown>;
  cron?: unknown;
  name?: string;
  enabled?: boolean;
}

function importLegacySchedules(scanned: ScannedSchedule[] | null | undefined) {
  // The old global completion flag could represent an empty or partial scan.
  // Only individual files committed to the import ledger count as finished.
  // Ledger entries outlive deleted schedules so retries cannot resurrect them.
  const existing = new Set(db.getImportedScheduleFiles());
  let count = 0;
  for (const s of scanned || []) {
    if (!s.filePath || existing.has(s.filePath)) continue;
    if (!isDirectory(s.projectPath as string)) continue;
    let config: Record<string, unknown>;
    try {
      config = legacyScheduleConfig(s.cli);
    } catch (err) {
      // An invalid file must not prevent other imports or mark itself complete.
      log.error?.(`[schedule] Failed to import ${s.filePath}: ${errMessage(err)}`);
      continue;
    }
    const preset = scheduleTime.presetFromCron(s.cron);
    const timing = preset
      ? { every: preset.every, atHour: preset.atHour ?? null, atMinute: preset.atMinute ?? null, weekday: preset.weekday ?? null, cron: null }
      : { every: 'cron', atHour: null, atMinute: null, weekday: null, cron: String(s.cron).trim() };
    const imported = db.importLegacySchedule({
      id: crypto.randomUUID(),
      name: s.name || path.basename(s.filePath, '.md').replace(/^schedule-/, ''),
      projectId: null, trackId: null, cwd: s.projectPath,
      prompt: `Run the scheduled task defined in ${s.filePath}. Read that file and follow its instructions.`,
      ...timing,
      cli: 'claude', sessionConfig: config, enabled: s.enabled !== false, catchUp: false,
      sourceFile: s.filePath,
      created: new Date().toISOString(),
    });
    existing.add(s.filePath);
    if (imported) count++;
  }
  if (count) notifyRendererProjectsChanged();
  return count;
}

// --- Session assignment ---

/** Explicitly file a session. projectId null clears both ids. */
function assignSession(sessionId: string | null | undefined, projectId?: string | null, trackId?: string | null) {
  if (!sessionId) return { error: 'Session id is required' };
  if (!projectId) {
    db.setSessionAssignment(sessionId, null, null);
    notifyRendererProjectsChanged();
    return { ok: true };
  }
  if (!db.getProject(projectId)) return { error: 'Project not found' };
  let cleanTrack: string | null = null;
  if (trackId) {
    const track = db.getTrack(trackId);
    if (!track || track.projectId !== projectId) return { error: 'Track not found in that project' };
    cleanTrack = trackId;
  }
  db.setSessionAssignment(sessionId, projectId, cleanTrack);
  notifyRendererProjectsChanged();
  return { ok: true };
}

/**
 * Called from open-terminal for a brand-new session whose launch options carry
 * a projectId. Returns the assignment that was recorded, or null.
 */
function recordLaunchAssignment(sessionId: string, options?: { projectId?: string | null; trackId?: string | null } | null) {
  const projectId = options?.projectId;
  if (!projectId || !db.getProject(projectId)) return null;
  let trackId: string | null = options?.trackId || null;
  if (trackId) {
    const track = db.getTrack(trackId);
    if (!track || track.projectId !== projectId) trackId = null;
  }
  db.setSessionAssignment(sessionId, projectId, trackId);
  return { projectId, trackId };
}

/**
 * Called from open-terminal for a brand-new session that a session launched
 * (the options' `launch`, set only by code in the main process). A squad's
 * first session has a squad but no parent, so any one value is enough.
 * Returns whether something was recorded.
 */
function recordSessionLaunch(sessionId: string | null | undefined, launch?: { launchedBy?: string | null; squadId?: string | null; squadName?: string | null } | null) {
  if (!sessionId) return false;
  const launchedBy = launch?.launchedBy || null;
  const squadId = launch?.squadId || null;
  const squadName = launch?.squadName || null;
  if (!launchedBy && !squadId && !squadName) return false;
  db.setSessionLaunch(sessionId, { launchedBy, squadId, squadName });
  return true;
}

// --- The tree ---

/** The project whose root contains cwd, or null. Explicit filing beats this. */
function projectForCwd(cwd: string | null | undefined, projectRows?: ProjectRow[] | null) {
  if (!cwd) return null;
  const real = realOrResolved(cwd);
  const rows = projectRows || db.listProjects();
  for (const row of rows) {
    if (isInside(real, realOrResolved(row.root))) return row;
  }
  return null;
}

/**
 * Every project with its folders, tracks and sessions. Sessions come from the
 * same buildProjectsFromCache() the Sessions tab uses, so a row here is the
 * exact object the sidebar already knows how to render.
 */
function buildProjectTree(showArchived?: boolean) {
  const projectRows = db.listProjects();
  if (!projectRows.length) return { projects: [] };

  const folderRows = db.listAllProjectFolders();
  const trackRows = db.listAllTracks();
  const scheduleRows = db.listSchedules();
  const byId = new Map<string, ProjectNode>();
  for (const row of projectRows) {
    byId.set(row.id, projectNode(
      row,
      folderRows.filter(f => f.projectId === row.id),
      trackRows.filter(t => t.projectId === row.id),
      scheduleRows.filter(t => t.projectId === row.id)
    ));
  }
  const rootsById = new Map(projectRows.map(r => [r.id, realOrResolved(r.root)]));
  const cwdCache = new Map<string, string | null>();
  const projectIdForCwd = (cwd: string | null | undefined): string | null => {
    if (!cwd) return null;
    if (cwdCache.has(cwd)) return cwdCache.get(cwd) as string | null;
    const real = realOrResolved(cwd);
    let found: string | null = null;
    for (const [id, root] of rootsById) {
      if (isInside(real, root)) { found = id; break; }
    }
    cwdCache.set(cwd, found);
    return found;
  };

  const folders = buildProjectsFromCache(showArchived) || [];
  for (const folder of folders) {
    for (const session of folder.sessions || []) {
      let pid: string | null | undefined = session.projectId && byId.has(session.projectId) ? session.projectId : null;
      if (!pid) pid = projectIdForCwd(session.projectPath);
      if (!pid) continue;
      const node = byId.get(pid)!;
      const track = session.trackId ? node.tracks.find(t => t.id === session.trackId) : null;
      (track ? track.sessions : node.sessions).push(session);
    }
  }

  const byModified = (a: SessionLike, b: SessionLike) => new Date(b.modified || 0).getTime() - new Date(a.modified || 0).getTime();
  const projects: ProjectNode[] = [];
  for (const node of byId.values()) {
    node.sessions.sort(byModified);
    let latest: string | null = null;
    let count = node.sessions.length;
    for (const s of node.sessions) if (!latest || s.modified > latest) latest = s.modified;
    for (const track of node.tracks) {
      track.sessions.sort(byModified);
      count += track.sessions.length;
      for (const s of track.sessions) if (!latest || s.modified > latest) latest = s.modified;
    }
    node.lastActivity = latest;
    node.sessionCount = count;
    projects.push(node);
  }

  projects.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    const aKey = a.status === 'active' ? (a.lastActivity || a.modified) : a.modified;
    const bKey = b.status === 'active' ? (b.lastActivity || b.modified) : b.modified;
    return new Date(bKey || 0).getTime() - new Date(aKey || 0).getTime();
  });

  return { projects };
}

// --- The plan: its text, the tracker's phases and the todos ---
//
// Since 1.5 they are in the database (plan-store.ts): every change is one
// transaction, so sessions that change the plan at once no longer lose each
// other's changes. A project made with an older Axiboard has them in plan.md,
// plan-tracker.md and todos.md until plan-migration.ts moves them, once, with
// a backup: at startup (migrateAllPlans, before the briefs get the new rules),
// and whenever the watchers are refreshed (a folder that was not there comes
// back). While a move has failed, the page reads the files and changes nothing.
//
// What the page and a phone read keeps the shape it had (ProjectPlan): an
// entry's line is its line in the Markdown plan-serializer writes, which the
// line-based calls (set-plan-item, edit-plan-item) map back to the entry.
//
// The watcher on each project folder now only reads the plan files a session
// with the old rules still writes (stragglers, plan-migration.ts), and tells
// the page whether the note has text.

const PLAN_FILE = 'plan.md';
const TRACKER_FILE = 'plan-tracker.md';
const TODOS_FILE = 'todos.md';
const PLAN_FILE_BY_KIND: Record<string, string | undefined> = { plan: TRACKER_FILE, todos: TODOS_FILE };
const STRAGGLER_FILES = new Set<string>(PLAN_FILES);

let planStore: PlanStore | null = null;
let planMigration: PlanMigration | null = null;
let planTables: PlanDb | null = null;
// The sessions already named once as still writing the plan files.
const stragglerSessions = new Set<string>();

/** The store and the move, made by init() from a db that has the plan tables. */
function startPlans(planDb: ProjectsDb) {
  const full = planDb as ProjectsDb & Partial<PlanDb>;
  if (typeof full.planTransaction !== 'function') { planStore = null; planMigration = null; planTables = null; return; }
  const tables = full as ProjectsDb & PlanDb;
  planTables = tables;
  planStore = createPlanStore({ db: tables, onChange: id => planCtx?.send?.('project-plan-changed', id) });
  planMigration = createPlanMigration({
    db: tables as PlanDb & { getProject(id: string): ProjectRow | null; listProjects(): ProjectRow[] },
    store: planStore,
    log,
    onStraggler: (projectId, { file, sessionId }) => {
      planCtx?.send?.('project-plan-changed', projectId);
      if (!sessionId || stragglerSessions.has(sessionId)) return;
      stragglerSessions.add(sessionId);
      planCtx?.send?.('project-plan-straggler', projectId, { file, sessionId });
    },
  });
}

type PlanParts = { project: ProjectRow; store: PlanStore; migration: PlanMigration };

/** The project, the store and the move, or the error for the page. */
function planParts(projectId: unknown): PlanParts | { error: string } {
  let project = db.getProject(String(projectId || ''));
  if (!project) return { error: 'Project not found' };
  if (!planStore || !planMigration) return { error: 'The plan is not available.' };
  // A project left in its files because its folder was not there at startup
  // (an unmounted drive) moves as soon as the folder is back: the first time its
  // plan is read or changed. One whose move failed waits for the Plan tab's Retry.
  if (project.planStore !== 'db' && !planMigration.errorOf(project.id)) {
    const moved = planMigration.migrateProject(project);
    if (moved.ok) {
      project = db.getProject(project.id) || project;
      planCtx?.send?.('project-plan-changed', project.id);
    }
  }
  return { project, store: planStore, migration: planMigration };
}

/** The parts, only for a project whose plan is in the database. */
function planInDb(projectId: unknown): PlanParts | { error: string } {
  const parts = planParts(projectId);
  if ('error' in parts) return parts;
  if (parts.project.planStore !== 'db') {
    const why = parts.migration.errorOf(parts.project.id);
    return { error: `The plan of this project is still in its files and is not changed here${why ? `: ${why}` : ''}. Retry the move from the Plan tab.` };
  }
  return parts;
}

function readTextOrEmpty(filePath: string) {
  try { return fs.readFileSync(filePath, 'utf8'); } catch { return ''; }
}

/** Move every project's plan files into the database that is not there yet (startup). */
function migrateAllPlans() {
  if (!planMigration) return { migrated: [], failed: [], waiting: [] };
  return planMigration.migrateAll();
}

/** The Plan tab's Retry, after a move that failed. */
function retryPlanMigration(projectId: unknown) {
  const parts = planParts(projectId);
  if ('error' in parts) return parts;
  const result = parts.migration.migrateProject(parts.project);
  if (!result.ok) return { error: 'retry' in result && result.retry ? `The project folder is not there: ${parts.project.root}` : (result as { error: string }).error };
  planCtx?.send?.('project-plan-changed', parts.project.id);
  return { ok: true, backupDir: result.backupDir };
}

/** Everything the Plan tab shows: the phases and todos, whether a plan is written, the session links, and the move's state. */
function readProjectPlan(projectId: string) {
  const parts = planParts(projectId);
  if ('error' in parts) return parts;
  const { project, store, migration } = parts;
  const planPath = path.join(project.root, PLAN_FILE);
  const trackerPath = path.join(project.root, TRACKER_FILE);
  const todosPath = path.join(project.root, TODOS_FILE);
  const paths = { planPath, trackerPath, todosPath };
  if (project.planStore !== 'db') {
    // Not moved yet: the files, read only.
    return {
      ok: true,
      plan: planParser.parsePlan(readTextOrEmpty(trackerPath)),
      todos: planParser.parseTodos(readTextOrEmpty(todosPath)),
      links: db.listPlanLinks(projectId),
      ...paths,
      hasPlan: hasBody(readTextOrEmpty(planPath)),
      hasTracker: fs.existsSync(trackerPath),
      hasTodos: fs.existsSync(todosPath),
      store: 'files',
      revision: 0,
      migrationError: migration.errorOf(project.id),
      straggler: null,
      backupDir: null,
    };
  }
  const shot = store.snapshot(project.id);
  const pending = migration.pendingStraggler(project.id);
  return {
    ok: true,
    plan: shot.plan,
    todos: shot.todos,
    links: db.listPlanLinks(projectId),
    ...paths,
    hasPlan: hasBody(shot.body),
    hasTracker: shot.plan.phases.length > 0,
    hasTodos: shot.todos.length > 0,
    store: 'db',
    revision: shot.revision,
    migrationError: null,
    straggler: pending ? { file: pending.file, at: pending.importedAt } : null,
    backupDir: migration.backupDir(project.id),
  };
}

/**
 * The entry on a line of the tracker ('plan') or the todos ('todos'), as
 * readProjectPlan numbers them. With `expected` (the text the caller saw on
 * that line), only if the line still holds it: a window that read the plan
 * before it changed does not change another entry.
 */
function entryAt(parts: PlanParts, kind: string, lineNo: unknown, expected?: unknown): { id: string } | { error: string } {
  if (!PLAN_FILE_BY_KIND[kind]) return { error: `Unknown file: ${kind}` };
  const id = parts.store.entryAtLine(parts.project.id, kind, Number(lineNo));
  if (!id) return { error: 'That line is not a checkbox' };
  if (expected !== undefined && expected !== null && entryText(parts, id) !== String(expected).trim()) {
    return { error: 'The plan changed meanwhile. Read it again and try again.' };
  }
  return { id };
}

/** Tick or untick one line of the tracker ('plan') or the todos ('todos'): an item, or a phase's heading. */
function setPlanItem(projectId: string, kind: string, lineNo: unknown, done: unknown, expected?: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  const at = entryAt(parts, kind, lineNo, expected);
  if ('error' in at) return at;
  const result = parts.store.applyOps(parts.project.id, [{ op: 'set_done', id: at.id, done: !!done }]);
  if (!result.ok) return { error: result.error };
  return { ok: true, text: entryText(parts, at.id) };
}

/** Rewrite the text of one line of the tracker ('plan') or the todos ('todos'). */
function editPlanItem(projectId: string, kind: string, lineNo: unknown, text: unknown, expected?: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  if (!PLAN_FILE_BY_KIND[kind]) return { error: `Unknown file: ${kind}` };
  if (!String(text || '').trim()) return { error: 'Nothing to save' };
  const at = entryAt(parts, kind, lineNo, expected);
  if ('error' in at) return at;
  const previous = entryText(parts, at.id);
  const result = parts.store.applyOps(parts.project.id, [{ op: 'set_text', id: at.id, text: String(text) }]);
  if (!result.ok) return { error: result.error };
  return { ok: true, text: entryText(parts, at.id), previous };
}

/** The text of an entry that is there. */
function entryText(parts: PlanParts, id: string): string | null {
  const shot = parts.store.snapshot(parts.project.id);
  const phase = shot.plan.phases.find(p => p.id === id);
  if (phase) return phase.title;
  const item = shot.plan.phases.flatMap(p => p.items).find(it => it.id === id) || shot.todos.find(t => t.id === id);
  return item ? item.text : null;
}

/**
 * Add an unticked todo ('todos'), or an item at the end of the tracker
 * ('plan'): into its last phase, or as a phase of its own when it has none,
 * as "- [ ] text" appended to the file used to.
 */
function appendPlanItem(projectId: string, kind: string, text: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  if (!PLAN_FILE_BY_KIND[kind]) return { error: `Unknown file: ${kind}` };
  const clean = String(text || '').trim();
  if (!clean) return { error: 'Nothing to add' };
  const phases = parts.store.snapshot(parts.project.id).plan.phases;
  const last = phases[phases.length - 1];
  const op: PlanOp = kind === 'todos' ? { op: 'add_todo', text: clean }
    : last ? { op: 'add_item', phase: last.id, text: clean } : { op: 'add_phase', text: clean, done: false };
  const result = parts.store.applyOps(parts.project.id, [op]);
  return result.ok ? { ok: true } : { error: result.error };
}

/** The Plan tab's changes to the phases, items and todos (plan-store.ts PlanOp), all or none. */
function applyPlanOps(projectId: string, ops: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  if (!Array.isArray(ops)) return { error: 'The changes must be a list.' };
  const result = parts.store.applyOps(parts.project.id, ops as PlanOp[]);
  if (!result.ok) return { error: result.error };
  return { ok: true, ids: result.ids, created: result.created, plan: readProjectPlan(parts.project.id) };
}

/** The plan's text and its revision, and a plan.md a session wrote after the text changed, waiting for the user. */
function getPlanText(projectId: string) {
  const parts = planInDb(projectId);
  if ('error' in parts) {
    // Not moved yet: plan.md, read only.
    const project = db.getProject(String(projectId || ''));
    if (!project || !planMigration) return parts;
    return { ok: true, body: readTextOrEmpty(path.join(project.root, PLAN_FILE)), revision: 0, readOnly: true, straggler: null };
  }
  const { body, revision } = parts.store.readText(parts.project.id);
  const pending = parts.migration.pendingStraggler(parts.project.id);
  return { ok: true, body, revision, readOnly: false, straggler: pending ? { file: pending.file, at: pending.importedAt, body: pending.content } : null };
}

/** The Plan tab's editor saves the whole text from the revision it read: a text that changed meanwhile is not overwritten. */
function savePlanText(projectId: string, body: unknown, baseRevision: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  if (typeof body !== 'string') return { error: 'The text must be text.' };
  const result = parts.store.editText(parts.project.id, { body, baseRevision: Number(baseRevision) });
  if (result.ok) return { ok: true, revision: result.revision };
  if ('conflict' in result && result.conflict) return { conflict: true, revision: result.revision, body: result.body };
  return { error: (result as { error: string }).error };
}

// --- The plan for a phone ---
//
// A phone of 1.5 or earlier changes a line of the tracker or the todos by its number,
// with the text it saw there (main.js remotePlanEdit), and may open the
// plan's files by their paths. Both keep working with the plan in the
// database: the line is looked up and checked in one go, so the change lands
// on the entry the phone saw, and the three paths are read from the database
// (the text of plan.md can be saved too; the tracker and the todos only read).

const PHONE_PLAN_CHANGED = 'The plan changed meanwhile. Pull to refresh and try again.';

/**
 * Tick ({ done }) or rewrite ({ text }) the entry on a line of the tracker
 * ('plan') or the todos ('todos'), only if that line still holds `expected`.
 * The answers are setPlanItem's and editPlanItem's.
 */
function changePlanLine(projectId: string, kind: string, lineNo: unknown, expected: unknown, change: { done: boolean } | { text: unknown }) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  if (!PLAN_FILE_BY_KIND[kind]) return { error: `Unknown file: ${kind}` };
  const shot = parts.store.snapshot(parts.project.id);
  if (planLineText({ plan: shot.plan, todos: shot.todos }, kind, Number(lineNo)) !== expected) return { error: PHONE_PLAN_CHANGED };
  // Synchronous from the check to the change: nothing can move the line in between.
  return 'done' in change ? setPlanItem(projectId, kind, lineNo, change.done) : editPlanItem(projectId, kind, lineNo, change.text);
}

/** The plan file of a project whose plan is in the database, by its path: plan.md, plan-tracker.md or todos.md in the project folder. */
function planFileAt(filePath: unknown): { projectId: string; name: PlanFile } | null {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) return null;
  const name = path.basename(filePath);
  if (!(PLAN_FILES as readonly string[]).includes(name)) return null;
  const dir = path.resolve(path.dirname(filePath));
  const project = db.listProjects().find(row => row.planStore === 'db' && path.resolve(row.root) === dir);
  return project ? { projectId: project.id, name: name as PlanFile } : null;
}

const sha1Of = (text: string) => crypto.createHash('sha1').update(Buffer.from(text, 'utf8')).digest('hex');

/**
 * A plan file as a phone reads one: its text from the database, and a version
 * (the sha1 of the text, as a file's) to save it back with. The tracker and
 * the todos are written out from their entries, and only read.
 */
function readPlanFile(projectId: string, name: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return { ok: false as const, error: parts.error };
  if (!(PLAN_FILES as readonly string[]).includes(String(name))) return { ok: false as const, error: `Not a plan file: ${String(name)}` };
  const content = parts.store.markdown(parts.project.id, parts.project.name)[name as PlanFile];
  const doc = name === PLAN_FILE ? planTables?.getPlanDoc(parts.project.id) : null;
  const modified = Date.parse(doc?.updatedAt || '') || 0;
  return { ok: true as const, content, version: sha1Of(content), modified, readOnly: name !== PLAN_FILE };
}

/**
 * Save the text of plan.md from a phone: with `expectedVersion` (the version
 * it read), only if the text is still that one, else the CHANGED answer a file
 * that moved on the computer gets. The tracker and the todos are not saved as
 * text: their phases, items and todos are changed one by one.
 */
function savePlanFile(projectId: string, name: unknown, content: unknown, expectedVersion?: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return { ok: false as const, error: parts.error };
  if (name !== PLAN_FILE) {
    return { ok: false as const, error: `${String(name)} is written out from the plan in Axiboard and cannot be saved as text: change its entries in the plan instead.` };
  }
  if (typeof content !== 'string') return { ok: false as const, error: 'The text must be text.' };
  const current = parts.store.readText(parts.project.id);
  const version = sha1Of(current.body);
  if (typeof expectedVersion === 'string' && expectedVersion !== version) {
    return { ok: false as const, code: 'CHANGED', error: 'The file changed on the computer', version };
  }
  const result = parts.store.editText(parts.project.id, { body: content, baseRevision: current.revision });
  if (!result.ok) return { ok: false as const, error: 'conflict' in result && result.conflict ? 'The file changed on the computer' : (result as { error: string }).error };
  return { ok: true as const, version: sha1Of(content) };
}

/** 'use' or 'discard' the plan.md a session wrote after the text changed. */
function resolvePlanStraggler(projectId: string, action: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  const result = parts.migration.resolveStraggler(parts.project.id, action);
  if ('ok' in result) planCtx?.send?.('project-plan-changed', parts.project.id);
  return result;
}

/** The plan as the three files of 1.5 and earlier, into the project's .axiboard-backup folder. */
function exportPlanFiles(projectId: string) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  return parts.migration.exportFiles(parts.project);
}

/** The folder with the backups and the exports of the plan, for the Plan tab's link. */
function planBackupFolder(projectId: string) {
  const parts = planParts(projectId);
  if ('error' in parts) return parts;
  const dir = path.join(parts.project.root, BACKUP_DIR);
  return isDirectory(dir) ? { ok: true, dir } : { error: 'This project has no backup of its plan files.' };
}

/** What a session's tools use of the plan (session-control.js read_plan, edit_plan, update_plan). */
function planTools() {
  return {
    read(projectId: string) {
      const parts = planInDb(projectId);
      if ('error' in parts) return parts;
      const shot = parts.store.snapshot(parts.project.id);
      return { ok: true as const, text: shot.body, revision: shot.revision, phases: shot.plan.phases, todos: shot.todos };
    },
    editText(projectId: string, edit: TextEdit, sessionId: string) {
      const parts = planInDb(projectId);
      if ('error' in parts) return { ok: false as const, error: parts.error };
      return parts.store.editText(parts.project.id, edit, sessionId);
    },
    applyOps(projectId: string, ops: PlanOp[], sessionId: string) {
      const parts = planInDb(projectId);
      if ('error' in parts) return { ok: false as const, error: parts.error };
      return parts.store.applyOps(parts.project.id, ops, sessionId);
    },
  };
}

/** Remember which session started or finished an item. */
function recordPlanLink(projectId: string, kind: string, itemText: unknown, sessionId: string | null | undefined, linkKind: string) {
  if (!db.getProject(projectId) || !itemText || !sessionId) return false;
  db.insertPlanLink({ projectId, file: kind === 'todos' ? 'todos' : 'plan', itemText: String(itemText), sessionId, kind: linkKind, at: new Date().toISOString() });
  return true;
}

/**
 * Copy a plan-mode plan from ~/.claude/plans into the project as its plan's text.
 * The tracker is left for a session to derive; the page says so.
 */
function adoptPlan(projectId: string, filename: unknown, { replace = false, dir }: { replace?: boolean; dir?: string } = {}) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  // `dir`: the plans folder of another Claude account, one of the known ones.
  const source = path.join(claudePlanDirs().find(known => known === dir) || plansDir, path.basename(String(filename || '')));
  if (!fs.existsSync(source)) return { error: 'That plan file no longer exists' };
  const current = parts.store.readText(parts.project.id);
  if (!replace && hasBody(current.body)) {
    return { error: 'The project already has a plan', exists: true };
  }
  let body: string;
  try { body = fs.readFileSync(source, 'utf8'); } catch (err) { return { error: errMessage(err) }; }
  const result = parts.store.editText(parts.project.id, { body, baseRevision: current.revision });
  if (!result.ok) return { error: 'conflict' in result && result.conflict ? 'The plan changed meanwhile. Try again.' : (result as { error: string }).error };
  notifyRendererProjectsChanged();
  return { ok: true, planPath: path.join(parts.project.root, PLAN_FILE) };
}

/**
 * Before a project's rows go, its plan as the three files: into its folder's
 * .axiboard-backup, or, when the folder is not there or cannot take them, into
 * <data dir>/plan-exports/<slug>-<time>/. When neither can, the error: the
 * project is not deleted, or its plan would be lost.
 */
function exportPlanBeforeDelete(row: ProjectRow & { slug?: string }): { dir: string | null } | { error: string } {
  if (!planStore || !planMigration || row.planStore !== 'db') return { dir: null };
  const shot = planStore.snapshot(row.id);
  if (!shot.body.trim() && !shot.plan.phases.length && !shot.todos.length) return { dir: null };
  const inFolder = planMigration.exportFiles(row, 'removed-project');
  if ('dir' in inFolder) return { dir: inFolder.dir };
  const name = `${row.slug || slugify(row.name) || row.id}-${planMigration.stamp()}`;
  const inData = planMigration.exportFilesTo(row, path.join(dataDir(), 'plan-exports', name));
  if ('dir' in inData) {
    log.info?.(`[projects] the plan of "${row.name}" is kept in ${inData.dir} (${inFolder.error})`);
    return { dir: inData.dir };
  }
  log.error?.(`[projects] could not keep the plan of "${row.name}"`, inFolder.error, inData.error);
  return { error: `The project was not removed: its plan could not be kept as files (${inFolder.error}; ${inData.error}).` };
}

// The watcher: one fs.watch per project folder, for the plan files a session
// with the old rules still writes (their ticks are credited to the most
// recently started running session of the project) and for the note.
interface ActiveSession {
  exited?: boolean;
  isPlainTerminal?: boolean;
  projectId?: string | null;
  _openedAt?: number;
  realSessionId?: string;
}

interface PlanCtx {
  activeSessions?: Iterable<[string, ActiveSession]>;
  send?: (channel: string, ...args: unknown[]) => void;
}

const planWatchers = new Map<string, { watcher: fs.FSWatcher }>(); // projectId → { watcher }
let planCtx: PlanCtx | null = null;             // { activeSessions, send }

function initPlanWatch(ctx: PlanCtx) {
  planCtx = ctx;
  refreshPlanWatchers();
}

/**
 * A watcher for each project folder that is there, none for one that is gone;
 * a project whose plan is still in files tries the move again (a folder that
 * was not there at startup comes back).
 */
function refreshPlanWatchers() {
  if (!planCtx) return;
  const rows = db.listProjects();
  const live = new Set(rows.map(r => r.id));
  for (const [id, entry] of planWatchers) {
    if (live.has(id)) continue;
    try { entry.watcher.close(); } catch {}
    planWatchers.delete(id);
  }
  for (const row of rows) {
    if (!isDirectory(row.root)) continue;
    if (planMigration && row.planStore !== 'db' && !planMigration.errorOf(row.id)) {
      const result = planMigration.migrateProject(row);
      if (result.ok && result.migrated) planCtx.send?.('project-plan-changed', row.id);
    }
    if (!planWatchers.has(row.id)) startPlanWatcher(row);
  }
}

function startPlanWatcher(row: ProjectRow) {
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let watcher: fs.FSWatcher;
  try {
    watcher = fs.watch(row.root, (_event, filename) => {
      const name = String(filename || '');
      if (!STRAGGLER_FILES.has(name) && name !== NOTE_FILE) return;
      pending.add(name);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const names = [...pending];
        pending.clear();
        for (const n of names) {
          try {
            if (n === NOTE_FILE) planCtx?.send?.('project-note-changed', row.id, hasNote(row.root));
            else onPlanFileChanged(row.id, n as PlanFile);
          } catch (err) { log.error?.('[projects] plan watch failed', err); }
        }
      }, 300);
    });
  } catch (err) {
    log.error?.(`[projects] could not watch ${row.root}`, err);
    return;
  }
  watcher.on('error', (err) => log.error?.(`[projects] watcher error for ${row.root}`, err));
  planWatchers.set(row.id, { watcher });
}

/** The running session of a project that most recently started, or null. */
function runningProjectSession(projectId: string) {
  let best: { id: string; at: number } | null = null;
  for (const [id, session] of planCtx!.activeSessions || []) {
    if (session.exited || session.isPlainTerminal || session.projectId !== projectId) continue;
    const at = session._openedAt || 0;
    if (!best || at > best.at) best = { id: session.realSessionId || id, at };
  }
  return best ? best.id : null;
}

/** A plan file changed in the folder: read as a straggler once the plan is in the database, else the page reads the files again. */
function onPlanFileChanged(projectId: string, name: PlanFile) {
  const project = db.getProject(projectId);
  if (!project) return;
  if (project.planStore !== 'db' || !planMigration) {
    planCtx?.send?.('project-plan-changed', projectId);
    return;
  }
  planMigration.importStraggler(project, name, runningProjectSession(projectId));
}

function stopPlanWatchers() {
  for (const entry of planWatchers.values()) { try { entry.watcher.close(); } catch {} }
  planWatchers.clear();
  // Until initPlanWatch is called again, creating a project starts no watcher
  // (a stray fs.watch keeps a process alive).
  planCtx = null;
}

// --- Live git state of attached folders ---
// A worktree's branch is stored when it is attached, but an in-place folder is
// on whatever its owner has checked out right now, so the renderer asks for
// this and shows it beside the folder. Cached per path so a page that
// re-renders often does not shell out to git each time.
const GIT_STATUS_TTL_MS = 30 * 1000;
const gitStatusCache = new Map<string, { at: number; status: Result }>(); // folder path → { at, status }

/** { git: false } | { git: true, branch, dirty, ahead, behind } for one folder, cached briefly. */
async function folderGitInfo(folderPath: string, { force = false }: { force?: boolean } = {}) {
  const cached = gitStatusCache.get(folderPath);
  if (!force && cached && Date.now() - cached.at < GIT_STATUS_TTL_MS) return cached.status;
  let status: Result = { git: false };
  try {
    if (await git.isGitRepo(folderPath)) status = { git: true, ...(await git.status(folderPath)) };
  } catch (err) {
    log.info!('[projects] git status failed for', folderPath, errMessage(err));
  }
  gitStatusCache.set(folderPath, { at: Date.now(), status });
  return status;
}

/** { ok, byPath: { [folderPath]: folderGitInfo(folderPath) } } for every folder of a project. */
async function folderGitStatus(projectId: string, { force = false }: { force?: boolean } = {}) {
  if (!db.getProject(projectId)) throw new Error('Project not found');
  const byPath: Record<string, Result> = {};
  await Promise.all(db.listProjectFolders(projectId).map(async (folder) => {
    byPath[folder.path] = await folderGitInfo(folder.path, { force });
  }));
  return { ok: true, byPath };
}

// --- The project folder as a Git repository ---
// A project folder the user put under Git is one of the Git tab's
// repositories, first and called "project". It counts only with a .git entry
// of its own (a folder, or a file for a worktree): a project folder inside
// some other repository (a home kept in Git) is not one, or every action would
// land on that other repository.

/** An attached folder, or the project folder when it is a repository (project: true). */
type GitFolder = ProjectFolderRow & { project?: boolean };

function hasGitEntry(dir: string): boolean {
  try { fs.lstatSync(path.join(dir, '.git')); return true; } catch { return false; }
}

/** Whether the project folder is a Git repository of its own. */
function projectRootIsRepo(project: ProjectRow | null | undefined): boolean {
  return !!project && typeof project.root === 'string' && path.isAbsolute(project.root) && hasGitEntry(project.root);
}

/**
 * The project's repositories for the Git tab: the project folder first when it
 * is a repository, then the attached folders in their order. A project folder
 * also attached is listed once, as the attached folder (its path is the one
 * its settings are kept under).
 */
function projectGitFolders(projectId: string): GitFolder[] {
  const project = db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  const attached = db.listProjectFolders(projectId);
  if (!projectRootIsRepo(project)) return attached;
  const root = realOrResolved(project.root);
  const same = attached.find(folder => realOrResolved(folder.path) === root) || null;
  const first: GitFolder = same
    ? { ...same, project: true }
    : { projectId, path: project.root, mode: 'in-place', sourcePath: null, branch: null, sortOrder: -1, project: true };
  return [first, ...attached.filter(folder => folder !== same)];
}

/** A path as an anchored .gitignore pattern for a folder: /a/b c/ with its special characters escaped. */
function gitignoreFolderPattern(rel: string): string {
  const escaped = rel.split('/').map(seg => seg.replace(/[\\*?[\]!#]/g, '\\$&').replace(/ +$/, m => m.replace(/ /g, '\\ '))).join('/');
  return `/${escaped}/`;
}

/** What the project folder's .gitignore block leaves out: its local files, repos/ and every attached folder inside it. */
function projectGitignoreLines(project: ProjectRow): string[] {
  const lines = [`/${ENV_FILE_NAME}`, `/${LEGACY_ENV_FILE_NAME}`, `/${REPOS_DIR}/`];
  const root = realOrResolved(project.root);
  const repos = path.join(root, REPOS_DIR);
  for (const folder of db.listProjectFolders(project.id)) {
    const real = realOrResolved(folder.path);
    if (real === root || !isInside(real, root) || isInside(real, repos)) continue;
    const pattern = gitignoreFolderPattern(path.relative(root, real).split(path.sep).join('/'));
    if (!lines.includes(pattern)) lines.push(pattern);
  }
  return lines;
}

/**
 * Keep the block of the project folder's .gitignore that leaves out its local
 * files and the repositories inside it. The block goes first, so a rule of the
 * user's after it can take a file back; the rest of the file is kept as it is.
 * Written only when the folder is a repository and the block changed; a
 * .gitignore that is a link is left alone. Returns whether it wrote.
 */
function ensureProjectGitignore(project: ProjectRow): boolean {
  if (!projectRootIsRepo(project)) return false;
  const file = path.join(project.root, GITIGNORE_FILE);
  let stat: fs.Stats | null = null;
  try { stat = fs.lstatSync(file); } catch {}
  if (stat && !stat.isFile()) return false;
  let text = '';
  if (stat) {
    try { text = fs.readFileSync(file, 'utf8'); } catch { return false; }
  }
  const lines = text.split('\n');
  const start = lines.findIndex(line => line.trim() === GITIGNORE_START);
  let rest = text;
  if (start >= 0) {
    let end = lines.findIndex((line, i) => i > start && line.trim() === GITIGNORE_END);
    if (end < 0) end = start;
    rest = [...lines.slice(0, start), ...lines.slice(end + 1)].join('\n');
  }
  const block = [GITIGNORE_START, ...projectGitignoreLines(project), GITIGNORE_END].join('\n');
  const tail = rest.replace(/^\n+/, '');
  const next = `${block}\n${tail ? `\n${tail}` : ''}`;
  if (next === text) return false;
  try {
    fs.writeFileSync(file, next, 'utf8');
  } catch (err) {
    log.error?.(`[projects] could not write ${file}`, errMessage(err));
    return false;
  }
  return true;
}

/** { ok, path, git } for the project folder: whether it is a Git repository of its own. */
function projectFolderGit(projectId: string) {
  const project = db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  return { ok: true, path: project.root, git: projectRootIsRepo(project) };
}

/** Put the project folder under Git (git init, no commit) with its .gitignore block. */
async function initProjectGit(projectId: string) {
  const project = db.getProject(projectId);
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

/** Detailed, read-only Git information for the project's repositories (projectGitFolders). */
async function projectGitInfo(projectId: string) {
  const folders = projectGitFolders(projectId);
  if (folders[0] && folders[0].project) {
    const project = db.getProject(projectId);
    if (project) ensureProjectGitignore(project);
  }
  const repositories = await Promise.all(folders.map(async (folder) => ({
    path: folder.path,
    mode: folder.mode || 'in-place',
    sourcePath: folder.sourcePath || null,
    ...(folder.project ? { project: true, label: PROJECT_REPO_LABEL } : {}),
    ...(await git.snapshot(folder.path)),
  })));
  // Whether the project folder is a repository: the History offers git init there when it is not.
  const { path: rootPath, git: rootGit } = projectFolderGit(projectId);
  return { ok: true, repositories, projectFolder: { path: rootPath, git: rootGit } };
}

/**
 * Diff one changed file, restricted to one of the project's repositories
 * (requireGitFolder): against HEAD, or one side ('unstaged' / 'staged') to stage from.
 */
async function projectGitDiff(projectId: string, folderPath: string, filePath: string, side: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  if (side === 'unstaged' || side === 'staged') {
    const { change, ...diff } = await git.sideDiff(folder.path, filePath, side);
    return { ok: true, ...diff };
  }
  return { ok: true, ...(await git.fileDiff(folder.path, filePath)) };
}

/** Stage or unstage whole files of an attached repository (`paths` null: every change). */
async function stageProjectGitFiles(projectId: string, folderPath: string, paths: unknown, stage: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  await git.stageFiles(folder.path, paths, !!stage);
  return { ok: true };
}

/** A commit message for what is staged in an attached repository (commit-message.js: rules, no AI). */
async function projectGitCommitMessage(projectId: string, folderPath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  const result = commitMessage.generateCommitMessage(await gitActions.readStagedChanges(folder.path));
  return result ? { ok: true, empty: false, ...(result as Result) } : { ok: true, empty: true };
}

/** Stage (side 'unstaged') or unstage (side 'staged') the picked lines of a file's diff. */
async function stageProjectGitLines(projectId: string, folderPath: string, filePath: string, side: unknown, diffId: unknown, lines: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  try {
    return { ok: true, ...(await git.stageLines(folder.path, filePath, side, diffId, lines)) };
  } catch (err) {
    if ((err as { code?: string }).code === 'STALE') return { ok: false, code: 'STALE', error: errMessage(err) };
    throw err;
  }
}

/** Discard the working-tree changes of files and folders (paths null: all); untracked files go to `trash`. */
async function discardProjectGitFiles(projectId: string, folderPath: string, paths: unknown, { trash }: { trash?: unknown } = {}) {
  const folder = requireGitFolder(projectId, folderPath);
  return { ok: true, ...(await git.discardFiles(folder.path, paths, { trash })) };
}

/** Add files and folders to the repository's .gitignore; with `untrack`, take what is tracked out of Git too. */
async function ignoreProjectGitPaths(projectId: string, folderPath: string, paths: unknown, untrack: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return { ok: true, ...(await git.ignorePaths(folder.path, paths, { untrack: !!untrack })) };
}

/** A changed file's text to edit from the Git tab, with its version and the staged copy it is compared with. */
async function readProjectGitEditFile(projectId: string, folderPath: string, filePath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  return { ok: true, ...(await git.readEditableFile(folder.path, filePath)) };
}

/** Save a file edited from the Git tab to the working tree; CHANGED when it changed on disk since `version`. */
async function saveProjectGitEditFile(projectId: string, folderPath: string, filePath: string, content: unknown, version?: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return git.saveEditedFile(folder.path, filePath, content, version || null);
}

// --- Git Graph tab: mutating + extended read operations ---
// Every function below re-checks the exact same boundary as projectGitDiff
// above (requireGitFolder) before doing anything with folderPath — a
// folderPath argument from the renderer is only ever used once it exactly
// matches a path projectGitFolders(projectId) itself returned: an attached
// folder, or the project folder while it is a repository. Business logic
// (payload assembly, action dispatch, config persistence) all lives one
// layer down in git-graph-service.js; this section stays a thin boundary.

/** Throws when folderPath is not attached to projectId (the Knowledge tab's boundary too). */
function requireAttachedFolder(projectId: string, folderPath: string) {
  if (!db.getProject(projectId)) throw new Error('Project not found');
  const folder = db.listProjectFolders(projectId).find(item => item.path === folderPath);
  if (!folder) throw new Error('Repository is not attached to this project');
  return folder;
}

/**
 * The boundary of every Git call: one of projectGitFolders(projectId), by its
 * exact path (the project folder only while it is a repository of its own).
 * Throws like requireAttachedFolder otherwise.
 */
function requireGitFolder(projectId: string, folderPath: string): GitFolder {
  const folders = projectGitFolders(projectId);
  const folder = folders.find(item => item.path === folderPath);
  if (!folder) throw new Error('Repository is not attached to this project');
  return folder;
}

/** Commits+refs+stashes+uncommitted for the Git Graph tab, paged. */
async function projectGitGraph(projectId: string, folderPath: string, opts?: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  gitGraphService.ensureRepoWatch(folder.path).catch(() => {});
  return gitGraphService.getProjectGitGraph(folder.path, opts || {});
}

/** Lazily-loaded full detail (body, signature, file list) for one commit. */
async function projectGitGraphCommitDetail(projectId: string, folderPath: string, hash: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphCommitDetail(folder.path, hash);
}

/** File list for the Comparison View between two revisions (or the working tree). */
async function projectGitGraphCompareDetail(projectId: string, folderPath: string, fromHash: unknown, toHash: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphCompareDetail(folder.path, fromHash, toHash);
}

async function projectGitGraphFileAtRevision(projectId: string, folderPath: string, rev: unknown, filePath: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphFileAtRevision(folder.path, rev, filePath);
}

async function projectGitGraphFileDiffBetween(projectId: string, folderPath: string, fromRev: unknown, toRevOrNull: unknown, filePath: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphFileDiffBetween(folder.path, fromRev, toRevOrNull, filePath);
}

async function projectGitGraphRepoConfig(projectId: string, folderPath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphRepoConfig(folder.path);
}

async function setProjectGitGraphRepoConfig(projectId: string, folderPath: string, patch?: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.setGitGraphRepoConfig(folder.path, patch || {});
}

async function trustProjectGitGraphRepoConfig(projectId: string, folderPath: string, trusted: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.trustGitGraphRepoConfig(folder.path, !!trusted);
}

/** Only ever called after main.js's own confirmation dialog for this exact host. */
async function setProjectGitGraphAvatarsSelfHostedGitLabHost(projectId: string, folderPath: string, host: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.setGitGraphAvatarsSelfHostedGitLabHost(folder.path, host);
}

/** Writes the repo's shareable Git Graph settings to .axiboard-git-graph.json at its root. */
async function exportProjectGitGraphRepoConfig(projectId: string, folderPath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.exportGitGraphRepoConfig(folder.path);
}

/** Local vs global git user.name/user.email for the User Details dialog. */
async function projectGitGraphUserDetails(projectId: string, folderPath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphUserDetails(folder.path);
}

async function projectGitGraphRemotes(projectId: string, folderPath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphRemotes(folder.path);
}

async function projectGitGraphTagDetails(projectId: string, folderPath: string, tagName: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphTagDetails(folder.path, tagName);
}

async function projectGitGraphAvatarUrl(projectId: string, folderPath: string, email: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphAvatarUrl(folder.path, email);
}

/** The generic whitelisted-action dispatcher — actionId is looked up in git-actions.js's ACTIONS table. */
async function runProjectGitGraphAction(projectId: string, folderPath: string, actionId: unknown, params?: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.runGitGraphAction(folder.path, actionId, params || {});
}

function cancelProjectGitGraphAction(projectId: string, folderPath: string, actionId: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.cancelGitGraphAction(folder.path, actionId);
}

// --- Pull Requests tab: the same attached-folder boundary, then pull-requests.js ---

/** Every open pull request of the folder's GitHub repository, with its merge settings. */
async function projectPullRequests(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequests.listOpen>[1]) {
  const folder = requireGitFolder(projectId, folderPath);
  return pullRequests.listOpen(folder.path, opts || {});
}

/** One page of its closed and/or merged pull requests. */
async function projectPullRequestsPage(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequests.listPage>[1]) {
  const folder = requireGitFolder(projectId, folderPath);
  return pullRequests.listPage(folder.path, opts || {});
}

/** The changed files of one pull request, each with its patch. */
async function projectPullRequestFiles(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequests.files>[1]) {
  const folder = requireGitFolder(projectId, folderPath);
  return pullRequests.files(folder.path, opts || {});
}

/** The diff of one file GitHub gave no patch for (a pull request's or a commit's), when its text can be compared. */
async function projectPullRequestFileDiff(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestFileDiff.textDiff>[1]) {
  const folder = requireGitFolder(projectId, folderPath);
  return pullRequestFileDiff.textDiff(folder.path, opts || {});
}

/** Merge, convert to draft, mark ready or close: pull-requests.js allows only those. */
async function runProjectPullRequestAction(projectId: string, folderPath: string, params?: Parameters<typeof pullRequests.runAction>[1]) {
  const folder = requireGitFolder(projectId, folderPath);
  return pullRequests.runAction(folder.path, params || {});
}

// What an open pull request shows, as GitHub's page does (pull-request-detail.js).
async function projectPullRequestConversation(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.conversation>[1]) {
  return pullRequestDetail.conversation(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectPullRequestCommits(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.commits>[1]) {
  return pullRequestDetail.commits(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectPullRequestCommitFiles(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.commitFiles>[1]) {
  return pullRequestDetail.commitFiles(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectPullRequestChecks(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.checks>[1]) {
  return pullRequestDetail.checks(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectPullRequestJobLog(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.jobLog>[1]) {
  return pullRequestDetail.jobLog(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectPullRequestViewed(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.viewed>[1]) {
  return pullRequestDetail.viewed(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectPullRequestBranches(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.branches>[1]) {
  return pullRequestDetail.branches(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectPullRequestCandidates(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.candidates>[1]) {
  return pullRequestDetail.candidates(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function renderProjectPullRequestMarkdown(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.renderMarkdown>[1]) {
  return pullRequestDetail.renderMarkdown(requireGitFolder(projectId, folderPath).path, opts || {});
}

/** What the list's search looks through: descriptions, comments, changed files' paths (pull-request-search.js). */
async function projectPullRequestTexts(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestSearch.texts>[1]) {
  return pullRequestSearch.texts(requireGitFolder(projectId, folderPath).path, opts || {});
}

/** Title, description, base, comments, reviews, labels…: pull-request-edits.js allows only its own kinds. */
async function editProjectPullRequest(projectId: string, folderPath: string, params?: Parameters<typeof pullRequestEdits.edit>[1]) {
  return pullRequestEdits.edit(requireGitFolder(projectId, folderPath).path, params || {});
}

// --- Actions tab: the same attached-folder boundary, then actions.js ---

// What GitHub's Actions tab shows (actions.js): the workflows, runs, a run, a job and its logs, workflow files.
async function projectActionsWorkflows(projectId: string, folderPath: string, opts?: Parameters<typeof actions.workflows>[1]) {
  return actions.workflows(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectActionsRuns(projectId: string, folderPath: string, opts?: Parameters<typeof actions.runs>[1]) {
  return actions.runs(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectActionsRun(projectId: string, folderPath: string, opts?: Parameters<typeof actions.run>[1]) {
  return actions.run(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectActionsJob(projectId: string, folderPath: string, opts?: Parameters<typeof actions.job>[1]) {
  return actions.job(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectActionsStepLog(projectId: string, folderPath: string, opts?: Parameters<typeof actions.stepLog>[1]) {
  return actions.stepLog(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectActionsJobLog(projectId: string, folderPath: string, opts?: Parameters<typeof actions.jobLog>[1]) {
  return actions.jobLog(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectActionsWorkflowFile(projectId: string, folderPath: string, opts?: Parameters<typeof actions.workflowFile>[1]) {
  return actions.workflowFile(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectActionsDispatchForm(projectId: string, folderPath: string, opts?: Parameters<typeof actions.dispatchForm>[1]) {
  return actions.dispatchForm(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectActionsRefs(projectId: string, folderPath: string, opts?: Parameters<typeof actions.refs>[1]) {
  return actions.refs(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectActionsCaches(projectId: string, folderPath: string, opts?: Parameters<typeof actions.caches>[1]) {
  return actions.caches(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectActionsRunners(projectId: string, folderPath: string, opts?: Parameters<typeof actions.runners>[1]) {
  return actions.runners(requireGitFolder(projectId, folderPath).path, opts || {});
}
async function projectActionsDeployments(projectId: string, folderPath: string, opts?: Parameters<typeof actions.deployments>[1]) {
  return actions.deployments(requireGitFolder(projectId, folderPath).path, opts || {});
}

/** Run, re-run, cancel, delete, enable…: actions-edits.js allows only its own kinds. */
async function editProjectActions(projectId: string, folderPath: string, params?: Parameters<typeof actionsEdits.edit>[1]) {
  return actionsEdits.edit(requireGitFolder(projectId, folderPath).path, params || {});
}
/** An artifact into a folder main.js asked the user for. */
async function downloadProjectActionsArtifact(projectId: string, folderPath: string, opts?: Parameters<typeof actionsEdits.downloadArtifact>[1]) {
  return actionsEdits.downloadArtifact(requireGitFolder(projectId, folderPath).path, opts || {});
}
/** A job's log or a run's log archive into a file main.js asked the user for. */
async function saveProjectActionsLog(projectId: string, folderPath: string, opts?: Parameters<typeof actionsEdits.saveLog>[1]) {
  return actionsEdits.saveLog(requireGitFolder(projectId, folderPath).path, opts || {});
}

export {
  init,
  projectsRoot, slugify, uniqueSlug, defaultBrief, managedBlock, addBriefSection, onFolderChange, onProjectCreated, onProjectDeleted,
  createProject, updateProject, setStarredOrder, setProjectIcon, projectIcon, deleteProject, attachFolder, detachFolder, requireAttachedFolder,
  projectGitFolders, requireGitFolder, projectRootIsRepo, projectFolderGit, initProjectGit, ensureProjectGitignore,
  folderGitStatus, folderGitInfo, projectGitInfo, projectGitDiff, stageProjectGitFiles, stageProjectGitLines, projectGitCommitMessage, discardProjectGitFiles, ignoreProjectGitPaths, readProjectGitEditFile, saveProjectGitEditFile,
  projectGitGraph, projectGitGraphCommitDetail, projectGitGraphCompareDetail,
  projectGitGraphFileAtRevision, projectGitGraphFileDiffBetween,
  projectGitGraphRepoConfig, setProjectGitGraphRepoConfig, trustProjectGitGraphRepoConfig,
  setProjectGitGraphAvatarsSelfHostedGitLabHost,
  exportProjectGitGraphRepoConfig, projectGitGraphUserDetails,
  projectGitGraphRemotes, projectGitGraphTagDetails, projectGitGraphAvatarUrl,
  runProjectGitGraphAction, cancelProjectGitGraphAction,
  projectPullRequests, projectPullRequestsPage, projectPullRequestFiles, projectPullRequestFileDiff, runProjectPullRequestAction,
  projectActionsWorkflows, projectActionsRuns, projectActionsRun, projectActionsJob, projectActionsStepLog, projectActionsJobLog,
  projectActionsWorkflowFile, projectActionsDispatchForm, projectActionsRefs,
  projectActionsCaches, projectActionsRunners, projectActionsDeployments,
  editProjectActions, downloadProjectActionsArtifact, saveProjectActionsLog,
  projectPullRequestConversation, projectPullRequestCommits, projectPullRequestCommitFiles, projectPullRequestChecks,
  projectPullRequestJobLog, projectPullRequestViewed, projectPullRequestBranches, projectPullRequestCandidates, renderProjectPullRequestMarkdown,
  projectPullRequestTexts,
  editProjectPullRequest,
  syncProjectBrief, syncAllProjectBriefs, saveBrief, createProjectFile, addProjectFiles, addProjectFileBytes, listAddedFiles, listRecentProjectFiles,
  launchContext, mergeAddDirs, worktreeParentFor,
  claudeAccountOf, envFilesFor, envFilesState, createEnvFile, excludeEnvFile, ensureProjectEnvFile, migrateLegacyEnvFiles, phoneEnvFilePath, ENV_FILE_NAME,
  PROJECT_FILES, ADDED_FILES_DIR,
  readProjectPlan, setPlanItem, appendPlanItem, recordPlanLink, adoptPlan,
  applyPlanOps, getPlanText, savePlanText, resolvePlanStraggler, exportPlanFiles, planBackupFolder, retryPlanMigration,
  changePlanLine, planFileAt, readPlanFile, savePlanFile,
  migrateAllPlans, planTools,
  initPlanWatch, refreshPlanWatchers, stopPlanWatchers,
  listTemplates, templatesRoot, renderTemplateText, editPlanItem,
  listEnvFiles, defaultEnvSelection, copyEnvFiles,
  registerWorktreeFolder, moveFolderPath, realOrResolved, isInside,
  createTrack, updateTrack, deleteTrack,
  listSchedules, createSchedule, updateSchedule, deleteSchedule, resolveScheduleLaunch, resolveScheduleContext,
  dueSchedules, missedSchedules, recordScheduleRun, importLegacySchedules, schedulePausedReason,
  assignSession, recordLaunchAssignment, recordSessionLaunch,
  projectForCwd, buildProjectTree,
};
