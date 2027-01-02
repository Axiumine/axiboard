// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes the Worktrees tab (worktrees.ts and its parts) is handed or reads.

import type { EnvFilesDb } from './command-env-files';
import type { FolderDb } from './worktree-folders';

/** What the project tables hold for a project (db.getProject). */
export interface ProjectRow {
  root: string;
}

/** An attached folder of a project (db.listProjectFolders). */
export interface ProjectFolder {
  path: string;
  mode?: string | null;
  sourcePath?: string | null;
  branch?: string | null;
}

export interface WorktreeDb extends EnvFilesDb, FolderDb {
  listProjects(): { id: string; root: string; defaultCwd?: string | null }[];
  getProject(projectId: string): ProjectRow | null | undefined;
  listProjectFolders(projectId: string): ProjectFolder[];
  getSetting: (key: string) => unknown;
  setSetting(key: string, value: unknown): unknown;
}

/** The answer of a projects.js action: an error, or what the action returns. */
export interface ActionResult {
  error?: string;
  [key: string]: unknown;
}

export interface WorktreeProjects {
  realOrResolved(p: string): string;
  isInside(child: string, parent: string): boolean;
  copyEnvFiles(source: string, target: string, names: string[]): { copied: string[]; skipped: unknown[] };
  registerWorktreeFolder(projectId: string, spec: { path: string; sourcePath: string; branch?: string }): Promise<ActionResult>;
  detachFolder(projectId: string, folderPath: string): Promise<ActionResult>;
  moveFolderPath(projectId: string, fromPath: string, toPath: string): Promise<unknown>;
  attachFolder(projectId: string, spec: { path: string; mode: string }): Promise<ActionResult>;
}

export interface WorktreeLog {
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

export interface GitCommit {
  hash: string;
  time: number;
  subject: string;
}

export interface GitStatus {
  dirty: boolean;
  ahead: number | null;
  behind: number | null;
  changed?: string[];
}

export type GitSnapshot =
  | { git: false }
  | {
      git: true;
      changes: unknown[];
      branch: string;
      detached: boolean;
      head: string;
      operation: unknown;
      ahead: number | null;
      behind: number | null;
      stats: unknown;
      commits: unknown[];
    };

export interface GitBranches {
  local: Array<{ name: string; head: string; upstream: string }>;
  remote: Array<{ name: string; remote: string; head: string }>;
}

export interface WorktreeAddOptions {
  createBranch?: boolean;
  startPoint?: string;
  track?: boolean;
  detach?: boolean;
}

export interface GitApi {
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
  worktreeAdd(repo: string, targetPath: string, branch: string, options?: WorktreeAddOptions): Promise<string>;
  worktreeRemove(repo: string, targetPath: string, opts?: { force?: boolean; prune?: boolean }): Promise<void>;
  worktreeLock(repo: string, targetPath: string, reason?: string): Promise<void>;
  worktreeUnlock(repo: string, targetPath: string): Promise<void>;
  worktreeMove(repo: string, fromPath: string, toPath: string): Promise<void>;
  worktreePrune(repo: string): Promise<unknown[]>;
  worktreeRepair(repo: string, paths?: string[]): Promise<string>;
  deleteBranch(repo: string, name: string, opts?: { force?: boolean }): Promise<void>;
  isDirtyWorktreeError(err: unknown): boolean;
  isUnmergedBranchError(err: unknown): boolean;
  snapshot(dir: string, opts?: { commitLimit?: number }): Promise<GitSnapshot>;
  unpushedCommits(dir: string, opts?: { fallbackBase?: string }): Promise<unknown>;
  fileDiff(dir: string, filePath: string): Promise<Record<string, unknown>>;
}

/**
 * The project's repositories, one per shared .git directory: an attached
 * worktree and the clone it came from are the same repository.
 * [{ commonDir, dirs, attachedFolders, nested }]
 */
export interface RepoGroup {
  commonDir: string;
  dirs: string[];
  attachedFolders: string[];
  nested: boolean;
}

export interface RepoCandidate {
  dir: string;
  folder: string;
  nested: boolean;
  commonDir?: string | null;
}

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

export interface UserCommandResult {
  ok: boolean;
  code: number | null;
  timedOut: boolean;
  output: string;
}
