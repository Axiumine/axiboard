// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of the projects (projects.ts) share: what init() was given, the state they keep, and Git.

import * as gitModule from './git';
import { shareAware } from './hg-share-detach';
import type { PlanMigration } from './plan-migration';
import type { PlanStore } from './plan-store';
import type { PlanCtx, ProjectsDb, ProjectsLog, SessionFolders } from './projects-types';

type Result = Record<string, unknown>;
type AsyncResult = (...args: unknown[]) => Promise<Result>;

/** The calls of git.ts the projects make. */
interface GitApi {
  run: (args: string[], cwd?: string) => Promise<string>;
  gitCommonDir: (...args: unknown[]) => Promise<string>;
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

export const git = shareAware(gitModule as unknown as GitApi);

export const noClaudeDirs = (): string[] => [];
export const onlyDefaultAccount = (id: unknown): boolean => id === 'default';

interface ProjectsState {
  db: ProjectsDb;
  log: ProjectsLog;
  buildProjectsFromCache: SessionFolders;
  notifyRendererProjectsChanged: () => void;
  isHarnessId: (id: string) => boolean;
  plansDir: string;
  claudePlanDirs: () => string[];
  isClaudeAccount: (id: unknown) => boolean;
  /** Project templates; null for the data folder's. */
  templatesDir: string | null;
  /** The projects' pictures; null for the data folder's. */
  iconsDir: string | null;
  uniqueNames: (names: string[]) => string[];
  planStore: PlanStore | null;
  planMigration: PlanMigration | null;
  /** What initPlanWatch() was given. */
  planCtx: PlanCtx | null;
}

/** Filled by init() (projects.ts). */
export const state = {
  claudePlanDirs: noClaudeDirs,
  isClaudeAccount: onlyDefaultAccount,
  templatesDir: null,
  iconsDir: null,
  planStore: null,
  planMigration: null,
  planCtx: null,
} as ProjectsState;
