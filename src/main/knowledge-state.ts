// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge tab's service holds (knowledge.ts): what init() was handed, and what it remembers
// between calls. Kept here alone, for its parts (knowledge-*.ts) to read and change.

import type { AgentsStatus, CbmClient, CbmDir, CbmLocator, DownloadState, Emit, ExclusionIssue, FetchImpl, Job, KnowledgeDb, KnowledgeProjects, LinkResult, Logger, ModulesResult, OnGraphOff, RunConfig, RunGit, RunInstall, Timers, WatchRepo } from './knowledge-types';

export interface Deps {
  db: KnowledgeDb;
  log: Logger;
  projects: KnowledgeProjects;
  client: CbmClient;
  locator: CbmLocator;
  emit: Emit;
  runConfig: RunConfig;
  fetchImpl: FetchImpl;
  now: () => number;
  timers: Timers;
  watchRepo: WatchRepo | null;
  syncBrief: (projectId: string) => unknown;
  cbmDir: CbmDir;
  runInstall: RunInstall;
  runGit: RunGit;
  onGraphOff: OnGraphOff;
}

/** Filled by init(), before anything else is called. */
export const deps = {} as Deps;

interface Memory {
  /** folderPath → { projectId, name, state, mode, startedAt, finishedAt, error, kind, again } */
  jobs: Map<string, Job>;
  /** folderPath → timeout */
  refreshTimers: Map<string, unknown>;
  /** projectId → the cross-repo link under way */
  linking: Map<string, Promise<LinkResult>>;
  /** names are picked one at a time */
  naming: Promise<unknown>;
  /** graphs of folders that left, deleted one at a time */
  forgetting: Promise<unknown>;
  /** folders that joined a project with the graph on, read one at a time */
  autoIndexing: Promise<unknown>;
  agentsCache: { at: number; value: AgentsStatus } | null;
  latestVersion: string | null;
  latestAsked: boolean;
  /** { step, error } while a download runs or after it failed */
  download: DownloadState | null;
  /** .cbmignore blocks, written one pass at a time */
  reconciling: Promise<unknown>;
  /** folderPath → the last modules() answer, for the brief */
  moduleCache: Map<string, ModulesResult>;
  /** Folders whose block could not be written, by folder: { reason, inside: [rel] }. */
  exclusionIssues: Map<string, ExclusionIssue>;
  keepAlive: ReturnType<typeof setInterval> | null;
}

export const memory: Memory = {
  jobs: new Map(),
  refreshTimers: new Map(),
  linking: new Map(),
  naming: Promise.resolve(),
  forgetting: Promise.resolve(),
  autoIndexing: Promise.resolve(),
  agentsCache: null,
  latestVersion: null,
  latestAsked: false,
  download: null,
  reconciling: Promise.resolve(),
  moduleCache: new Map(),
  exclusionIssues: new Map(),
  keepAlive: null,
};

/** Start again with what init() is handed: the timers that wait and what was remembered go. */
export function resetState(next: Deps): void {
  Object.assign(deps, next);
  memory.jobs.clear();
  memory.reconciling = Promise.resolve();
  memory.moduleCache.clear();
  for (const t of memory.refreshTimers.values()) deps.timers.clearTimeout(t);
  memory.refreshTimers.clear();
  memory.linking.clear();
  memory.naming = Promise.resolve();
  memory.forgetting = Promise.resolve();
  memory.autoIndexing = Promise.resolve();
  memory.agentsCache = null;
  memory.latestVersion = null;
  memory.latestAsked = false;
  memory.download = null;
}

/** The app's own folder for CBM's files, as it is now. */
export const currentCbmDir = (): string | null | undefined => (typeof deps.cbmDir === 'function' ? deps.cbmDir() : deps.cbmDir);
