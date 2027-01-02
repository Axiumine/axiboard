// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The handlers of a project's repositories and files: scheduled tasks (ipc/schedules.ts; the
// clock that fires them is app/schedule-clock.ts), the Git and Git Graph tabs, Mercurial's too,
// the Pull Requests tab, a project's files, Preload tab and plan, and the Worktrees tab. Moved
// from main.ts unchanged; main.ts's state made after this is read through `late`.

import { BrowserWindow, shell } from 'electron';
import type { BrowserWindow as BrowserWindowType } from 'electron';
import path from 'path';
import { forgeIpc } from '../forge-answers';
import { clearCache } from '../git-graph-avatars';
import * as gitGraphService from '../git-graph-service';
import { worktreesByVcs as worktrees } from '../hg-share-wiring';
import { register as registerGit } from '../ipc/git';
import { register as registerGithub } from '../ipc/github';
import type { GithubDeps } from '../ipc/github';
import { register as registerProjectFiles } from '../ipc/project-files';
import { register as registerSchedules } from '../ipc/schedules';
import type { SchedulesDeps } from '../ipc/schedules';
import { register as registerWorktrees } from '../ipc/worktrees';
import type { Wrappers } from '../ipc/handler-types';
import { startingFromTarget } from '../merge-queue/start-point';
import { findRepositories } from '../repo-scan';
import { folderWebUrl } from '../repo-web-url';
import { wireVcs } from '../vcs-wiring';
import type { DbModule, ElectronMain } from '../main-types';

export interface RepoWiringDeps {
  ipcMain: ElectronMain['ipcMain'];
  dialog: ElectronMain['dialog'];
  wrappers: Wrappers;
  dbModule: DbModule;
  projects: GithubDeps['projects'] & Parameters<typeof wireVcs>[2]['git'] & Parameters<typeof worktrees.init>[0]['projects'] & ReturnType<Parameters<typeof registerProjectFiles>[2]>['projects'];
  log: GithubDeps['log'] & NonNullable<Parameters<typeof worktrees.init>[0]['log']>;
  emit: (channel: string, ...args: unknown[]) => void;
  getSetting: GithubDeps['getSetting'];
  trustingNewFolders: Parameters<typeof worktrees.creating>[0];
  late: () => { mainWindow: BrowserWindowType | null; scheduling: SchedulesDeps['projects']; testCheck: SchedulesDeps['testCheck'] };
}

export function createRepoIpc(deps: RepoWiringDeps) {
  const { ipcMain, dialog, wrappers, dbModule, projects, log, emit, getSetting, trustingNewFolders, late } = deps;
  const { guarded } = wrappers;
  registerSchedules(ipcMain, { guarded }, () => ({ projects: late().scheduling, testCheck: late().testCheck }));
  const vcs = wireVcs(ipcMain, { guarded }, { db: dbModule, git: projects, gitWatch: (dir: string) => gitGraphService.ensureRepoWatch(dir), send: emit, graph: gitGraphService });
  // The Git tab and the Git Graph tab, Mercurial's too.
  registerGit(ipcMain, wrappers, () => ({
    projects: vcs.projects,
    repoWebUrl: { folderWebUrl },
    repoScan: { findRepositories },
    gitGraphService: { getGitGraphGlobalPreferences: gitGraphService.getGitGraphGlobalPreferences, setGitGraphGlobalPreferences: gitGraphService.setGitGraphGlobalPreferences },
    gitGraphAvatars: { clearCache },
    shell,
    dialog,
    mainWindow: late().mainWindow,
    path,
  }));
  // The Pull Requests tab (pull-requests.ts, through the GitHub CLI).
  registerGithub(forgeIpc(ipcMain), wrappers, () => ({
    projects,
    dialog,
    BrowserWindow,
    mainWindow: late().mainWindow,
    shell,
    getSetting,
    log,
  }));
  // A project's files, its Preload tab and its plan (ipc/project-files.ts).
  registerProjectFiles(ipcMain, { guarded }, () => ({ projects, emit, openPath: (dir: string) => shell.openPath(dir) }));

  // The Worktrees tab. worktrees.ts checks every path against the project's repositories itself.
  worktrees.init({ db: dbModule, log, projects });
  // The tab's new worktree, and the one an agent's start_session asks for
  // (session-control.ts): attached, it is trusted as any folder the user attaches.
  const createProjectWorktree = startingFromTarget(dbModule, worktrees.creating(trustingNewFolders));
  registerWorktrees(ipcMain, { guarded, trustingNewFolders, createProjectWorktree }, () => ({ worktrees }));
  return { vcs, createProjectWorktree };
}
