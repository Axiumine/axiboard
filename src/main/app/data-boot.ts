// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The data the app starts from: the session cache and its indexer, the projects, the Git Graph's
// service and avatar cache, what of them a paired phone may use, the move of the plans into the
// database, the projects' briefs and the watch of their plan files. Moved from main.ts unchanged.

import os from 'os';
import path from 'path';
import { reasonOf } from '../../common/unknown-values';
import * as gitGraphAvatars from '../git-graph-avatars';
import * as gitGraphService from '../git-graph-service';
import { init as initPullRequests } from '../pull-requests';
// What of the Git Graph, the Worktrees tab, Node Knowledge, the prompt improver, the settings
// (global and CBM's), the Pull Requests tab and the Actions view (not the downloads) a paired phone may use.
import '../remote-git-graph';
import '../remote-worktrees';
import '../remote-knowledge';
import '../remote-prompt-improver';
import '../remote-settings';
import '../remote-pull-requests';
import '../remote-actions';
import '../remote-genui';
import '../remote-squad';
import '../remote-agents';
import '../remote-agents-profiles';
import '../remote-agents-catalog';
import '../remote-agents-knowledge';
import '../remote-agents-ask';
import '../remote-agents-learn';
import '../remote-agents-package';
import '../remote-agents-quality';
import '../remote-agents-squads';
import '../remote-agents-unattended';
import '../remote-agents-branch';
import type { ClaudeAccounts } from '../claude-accounts';
import type { DbModule, ScheduleReaders, SessionIndexerModule } from '../main-types';

type SessionCache = { buildProjectsFromCache: Parameters<Projects['init']>[0]['buildProjectsFromCache'] } & typeof import('../session-cache');
type Projects = ScheduleReaders & typeof import('../projects');
type InstanceOfIndexer = InstanceType<SessionIndexerModule['SessionIndexer']>;

export interface DataBootDeps {
  SessionIndexer: SessionIndexerModule['SessionIndexer'];
  sessionCache: SessionCache;
  projects: Projects;
  dbModule: DbModule;
  claudeAccounts: ClaudeAccounts;
  activeSessions: Parameters<SessionCache['init']>[0]['activeSessions'] & Parameters<Projects['initPlanWatch']>[0]['activeSessions'];
  log: Parameters<SessionCache['init']>[0]['log'] & { error: (...args: unknown[]) => void };
  emit: (channel: string, ...args: unknown[]) => void;
  PROJECTS_DIR: string;
  PLANS_DIR: string;
  claudePlanDirs: () => string[];
  allHarnesses: () => { id: string }[];
  /** The activity index, made after this, reads as the indexer goes. */
  onActivity: (progress: { read: number; left: number }) => void;
}

/** Session cache (session-cache.ts), with the indexer that fills it. */
function bootSessionCache({ SessionIndexer, sessionCache, dbModule, claudeAccounts, activeSessions, log, PROJECTS_DIR, onActivity }: DataBootDeps): InstanceOfIndexer {
  const sessionIndexer: InstanceOfIndexer = new SessionIndexer({
    projectsDir: PROJECTS_DIR,
    onStatus: (text, type) => sessionCache.sendStatus(text, type),
    onChanged: () => sessionCache.notifyRendererProjectsChanged('sessions'),
    onError: (err) => log.error('[indexer]', err),
    onActivity,
  });
  sessionCache.init({
    indexer: sessionIndexer,
    PROJECTS_DIR,
    claudeRoots: () => claudeAccounts.projectsRoots().map(({ root }) => root),
    activeSessions,
    log,
    db: dbModule, // what it reads and writes of the database is all there under its own names
  });
  return sessionIndexer;
}

/** The Git Graph tab: service and SSRF-safe avatar cache; and the Pull Requests tab's program. */
function bootGitServices({ dbModule, log, emit }: DataBootDeps): void {
  // Mirrors db.js's own DATA_DIR resolution (AXIBOARD_DATA_DIR override,
  // else ~/.axiboard) without depending on db.js's internals.
  const dataDir = process.env.AXIBOARD_DATA_DIR ? path.resolve(process.env.AXIBOARD_DATA_DIR) : path.join(os.homedir(), '.axiboard');
  gitGraphAvatars.init({
    dataDir: path.join(dataDir, 'git-graph-avatars'),
    log,
  });
  gitGraphService.init({ db: dbModule, log, send: emit });
  initPullRequests({ log });
}

function bootPlans({ projects, activeSessions, log, emit }: DataBootDeps): void {
  // Up to 1.4 a project's plan was plan.md, plan-tracker.md and todos.md in its
  // folder. Move each project's into the database once (plan-migration.ts, with
  // a backup), before the briefs below get the rules of the plan tools.
  try {
    projects.migrateAllPlans();
  } catch (err) {
    log.error('[projects] plan move failed:', reasonOf(err));
  }
  // An upgrade can change the working rules in the brief. Bring every project's
  // managed blocks up to date once at startup; unchanged files are not written.
  projects.syncAllProjectBriefs().catch((err: unknown) => log.error('[projects] brief sync failed:', reasonOf(err)));
  // Watch every project folder for the plan files a session with the old rules
  // still writes (they are read into the database) and for the note.
  projects.initPlanWatch({ activeSessions, send: emit });
}

export function bootData(deps: DataBootDeps) {
  const { sessionCache, projects, dbModule, claudeAccounts, log, PLANS_DIR, claudePlanDirs, allHarnesses } = deps;
  const sessionIndexer = bootSessionCache(deps);
  // Projects (a piece of work with a folder on disk).
  projects.init({
    db: dbModule,
    log,
    buildProjectsFromCache: sessionCache.buildProjectsFromCache,
    notifyRendererProjectsChanged: sessionCache.notifyRendererProjectsChanged,
    isHarnessId: (id) => allHarnesses().some((h) => h.id === id),
    plansDir: PLANS_DIR,
    isClaudeAccount: (id) => claudeAccounts.has(id),
    claudePlanDirs: () => claudePlanDirs(),
  });
  bootGitServices(deps);
  bootPlans(deps);
  return { sessionIndexer, gitGraphService, gitGraphAvatars };
}
