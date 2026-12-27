// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of the projects (projects.ts) share: what init() was given, the state they keep, and Git.

import * as gitModule from './git';
import { shareAware } from './hg-share-detach';
import type { PlanMigration } from './plan-migration';
import type { PlanStore } from './plan-store';
import type { PlanCtx, ProjectsDb, ProjectsLog, SessionFolders } from './projects-types';

type Result = Record<string, unknown>;

/**
 * The calls of git.ts the projects make. Methods: the projects hand over what a page sent, which git.ts checks itself.
 */
interface GitApi {
  run(args: string[], cwd?: string): Promise<string>;
  gitCommonDir(...args: unknown[]): Promise<string>;
  repoRoot(...args: unknown[]): Promise<string>;
  worktreeAdd(...args: unknown[]): Promise<unknown>;
  worktreeRemove(...args: unknown[]): Promise<unknown>;
  isDirtyWorktreeError(err: unknown): boolean;
  isGitRepo(...args: unknown[]): Promise<boolean>;
  status(...args: unknown[]): Promise<Result>;
  snapshot(...args: unknown[]): Promise<Result>;
  sideDiff(...args: unknown[]): Promise<Result & { change?: unknown }>;
  fileDiff(...args: unknown[]): Promise<Result>;
  stageFiles(...args: unknown[]): Promise<unknown>;
  stageLines(...args: unknown[]): Promise<Result>;
  discardFiles(...args: unknown[]): Promise<Result>;
  ignorePaths(...args: unknown[]): Promise<Result>;
  readEditableFile(...args: unknown[]): Promise<Result>;
  saveEditedFile(...args: unknown[]): Promise<Result>;
}

export const git = shareAware<GitApi>(gitModule);

export const noClaudeDirs = (): string[] => [];
export const onlyDefaultAccount = (id: unknown): boolean => id === 'default';

class ProjectsState {
  declare db: ProjectsDb;
  declare log: ProjectsLog;
  declare buildProjectsFromCache: SessionFolders;
  declare notifyRendererProjectsChanged: () => void;
  declare isHarnessId: (id: string) => boolean;
  declare plansDir: string;
  claudePlanDirs: () => string[] = noClaudeDirs;
  isClaudeAccount: (id: unknown) => boolean = onlyDefaultAccount;
  /** Project templates; null for the data folder's. */
  templatesDir: string | null = null;
  /** The projects' pictures; null for the data folder's. */
  iconsDir: string | null = null;
  declare uniqueNames: (names: string[]) => string[];
  planStore: PlanStore | null = null;
  planMigration: PlanMigration | null = null;
  /** What initPlanWatch() was given. */
  planCtx: PlanCtx | null = null;
}

/** Filled by init() (projects.ts). */
export const state = new ProjectsState();
