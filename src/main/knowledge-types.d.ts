// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the Node Knowledge tab's service (knowledge.ts): what it is handed, and what it keeps and gives.

export type Dict = Record<string, unknown>;

export interface Logger {
  warn?: (...args: unknown[]) => void;
}

export interface Timers {
  setTimeout(fn: () => void, ms?: number): unknown;
  clearTimeout(handle: unknown): void;
}

export type FetchImpl = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean }>;

/** What the module reads of a project row. */
export interface ProjectRow {
  id: string;
  root?: string | null;
}

/** A folder of the tab: an attached folder's row, or the project folder (mode 'project'). */
export interface FolderRow {
  path: string;
  mode: string;
  sourcePath?: string | null;
  branch?: string | null;
  attached?: boolean;
}

/** What the module calls on the database. */
export interface KnowledgeDb {
  getSetting(key: string): unknown;
  setSetting(key: string, value: unknown): void;
  deleteSetting?(key: string): void;
  listProjects(): ProjectRow[];
  getProject(id: string): ProjectRow | null | undefined;
  listProjectFolders(projectId: string): FolderRow[];
}

export interface KnowledgeProjects {
  requireAttachedFolder(projectId: string, folderPath: string): FolderRow;
}

/** What the module reads of the program the client found. */
export interface CbmFound {
  path: string;
  version?: string | null;
  source?: string;
  ok?: boolean;
}

/** The app's one session with CBM (cbm-client.ts). */
export interface CbmClient {
  call(tool: 'list_projects', args?: Dict): Promise<ListPage | null | undefined>;
  call(tool: 'index_repository', args?: Dict, opts?: { timeoutMs?: number; job?: boolean }): Promise<JobAnswer | null | undefined>;
  call(tool: 'check_index_coverage', args?: Dict): Promise<CoverageAnswer | null | undefined>;
  call(tool: string, args?: Dict, opts?: { timeoutMs?: number; job?: boolean }): Promise<unknown>;
  prompt(name: string, args?: Dict): Promise<unknown>;
  refresh(): CbmFound | null;
  reset(): void;
  status(): unknown;
}

/** What the module uses of cbm-locator. */
export interface CbmLocator {
  MIN_VERSION: number[];
  CBM_VERSION: string;
  RELEASE_PAGE: string;
  SERVER_NAME: string;
  latestCbm(opts: { fetchImpl: FetchImpl }): Promise<string | null>;
  assetFor(): unknown;
  isNewerVersion(a: string, b: string | null | undefined): boolean;
  defaultInstallDir(): string;
  registeredServer(opts?: { configPath: string }): unknown;
  codexRegistered(): unknown;
  opencodeRegistered(): unknown;
  downloadCbm(opts: { fetchImpl: FetchImpl; onStep: (step: string) => void }): Promise<unknown>;
}

export interface InstallResult {
  ok: boolean;
  output: string;
  error: string | null;
}

export type Emit = (event: string, payload: Dict) => void;
export type RunConfig = (bin: string, args: string[]) => Promise<string>;
export type RunInstall = (bin: string, args: string[]) => Promise<InstallResult>;
export type RunGit = (cwd: string, args: string[]) => Promise<string | null>;
export type WatchRepo = (folder: string) => unknown;
export type OnGraphOff = (projectId: string, folders: string[], otherFolders: string[]) => void;
export type CbmDir = string | (() => string | null | undefined) | null;

export interface KnowledgeContext {
  db: KnowledgeDb;
  log?: Logger;
  projects: KnowledgeProjects;
  client: CbmClient;
  locator?: CbmLocator;
  emit?: Emit;
  runConfig?: RunConfig;
  fetchImpl?: FetchImpl;
  now?: () => number;
  timers?: Timers;
  watchRepo?: WatchRepo | null;
  syncBrief?: (projectId: string) => unknown;
  cbmDir?: CbmDir;
  runInstall?: RunInstall;
  runGit?: RunGit;
  onGraphOff?: OnGraphOff;
}

export interface SavedQuery {
  name: string;
  query: string;
}

/** A project's Node Knowledge settings, as normalizeSettings() gives them. */
export interface KnowledgeSettings {
  enabled: boolean;
  mode: string;
  toolProfile: string;
  crossRepo: boolean;
  autoRefresh: boolean;
  names: Partial<Record<string, string>>;
  indexed: Partial<Record<string, true>>;
  share: Partial<Record<string, true>>;
  worktrees: Partial<Record<string, true>>;
  savedQueries: SavedQuery[];
}

/** One of CBM's graphs, as list_projects gives it. */
export interface CbmProject {
  name: string;
  root_path: string;
}

/** A graph inside a folder of the tab that is not a folder of the tab (innerGraphs). */
export interface InnerGraph {
  name: string;
  path: string;
  rel: string;
}

/** The answer of index_repository (start and status). */
export interface JobAnswer {
  state?: unknown;
  status?: unknown;
  error?: unknown;
  message?: unknown;
}

/** Why something failed: the text of what was thrown, when it has one. */
export interface Failing {
  error: string | null | undefined;
}

export interface Job {
  projectId: string;
  name: string | null;
  state: string;
  mode: string;
  kind: string;
  startedAt: number;
  finishedAt: number | null;
  error: string | null | undefined;
  again: boolean;
  done?: Promise<Job>;
}

export interface JobView {
  state: string;
  mode: string;
  kind: string;
  startedAt: number;
  finishedAt: number | null;
  error: string | null | undefined;
}

export interface IndexOpts {
  mode?: string;
  kind?: string;
  wait?: boolean;
}

export interface StatusFolder extends Partial<Failing> {
  path: string;
  mode: string;
  sourcePath: string | null;
  branch: string | null;
  name: string | null;
  shared: boolean;
  indexed: boolean;
  index: unknown;
  job: JobView | null;
  inner: InnerGraph[];
}

/** A folder of the tab across projects (allKnowledgeFolders). */
export interface FolderEntry {
  path: string;
  mode: string;
  projectIds: string[];
  indexed: boolean;
}

export interface LinkResult {
  ok: boolean;
  linked: number;
  errors?: Record<string, string>;
}

export interface Orphan {
  name: string;
  path: string | null;
}

export interface OrphanRaw {
  name?: unknown;
  path?: unknown;
}

export interface ExclusionIssue {
  reason: string;
  inside: string[];
}

export interface ModuleHit {
  rel: string;
  kind: string;
}

export interface ModuleEntry {
  path: string;
  rel: string;
  kind: string;
  attached: boolean;
  state: string;
  gaps: number;
  graph: string | null | undefined;
}

export interface ModulesResult {
  ok: boolean;
  folder: string;
  modules: ModuleEntry[];
  limited: boolean;
  at: number;
}

export interface CoverageEntry {
  kind?: string;
  path?: unknown;
}

export interface CoverageScope {
  requested_scope?: string;
  scope?: string;
  entries?: (CoverageEntry | null)[];
}

export interface CoverageAnswer {
  scopes?: CoverageScope[];
}

export interface ListPage {
  projects?: CbmProject[];
  has_more?: unknown;
}

export interface CompareOpts {
  limit?: number;
  scan_limit?: number;
}

export interface PromptArgs {
  question?: unknown;
  change?: unknown;
  base_branch?: unknown;
}

export interface AdrOpts {
  mode?: string;
  section_limit?: number;
  section_offset?: number;
  content?: unknown;
  section_updates?: unknown;
}

export interface AgentsStatus {
  claude: string | null;
  codex: string | null;
  opencode: string | null;
}

export interface DownloadState extends Partial<Failing> {
  step: string;
  done: boolean;
}

export interface FolderChange {
  projectId?: string;
  folder?: Partial<FolderRow>;
  change?: string;
}
