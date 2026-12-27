// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The projects' and tracks' handlers (ipc/projects.ts): the folder picker, a project added,
// hidden, made, changed or deleted, its icon and folders, a session's place, the tracks and the
// projects' lists. Every mutating handler notifies the renderer itself (projects.ts), so both the
// Sessions and the Projects tab refresh from one event. What main.ts has is read when a window or
// a phone asks. Moved from main.ts unchanged.

import { BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';
import { encodeProjectPath } from '../encode-project-path';
import { LAST_ADDED_FOLDER_KEY, pickerStartFolder } from '../folder-picker';
import { register as registerProjects } from '../ipc/projects';
import type { ProjectsDeps } from '../ipc/projects';
import { createIconRenderer } from '../project-icon-render';
import type { ElectronMain } from '../main-types';

/** main.ts's own, under their names there, that exist when the handlers are registered. */
export type ProjectsIpcState = Pick<
  ProjectsDeps,
  | 'activeSessions'
  | 'buildProjectsFromCache'
  | 'dbModule'
  | 'deleteCachedFolder'
  | 'deleteSearchFolder'
  | 'deleteSetting'
  | 'dialog'
  | 'getSetting'
  | 'guarded'
  | 'isCachePopulated'
  | 'isSearchIndexPopulated'
  | 'log'
  | 'notifyRendererProjectsChanged'
  | 'populateCacheViaWorker'
  | 'projectFolderPaths'
  | 'projects'
  | 'PROJECTS_DIR'
  | 'reconcileCacheFromFilesystem'
  | 'refreshFolder'
  | 'sessionIndexer'
  | 'setSetting'
  | 'trustFolders'
  | 'trustingNewFolders'
>;

/** Those made after. */
export type ProjectsIpcLate = Pick<ProjectsDeps, 'mainWindow' | 'opencodeTools' | 'hasPendingLaunches' | 'sweepPendingLaunches'>;

export function createProjectsIpc(ipcMain: ElectronMain['ipcMain'], state: ProjectsIpcState, late: () => ProjectsIpcLate): void {
  // A phone sends the picked file itself: the icon is made here, then kept like the window's.
  const renderProjectIcon = createIconRenderer({ BrowserWindow });
  registerProjects(ipcMain, {
    ...state,
    BrowserWindow,
    console,
    encodeProjectPath,
    fs,
    LAST_ADDED_FOLDER_KEY,
    path,
    pickerStartFolder,
    renderProjectIcon,
    get mainWindow() {
      return late().mainWindow;
    },
    get opencodeTools() {
      return late().opencodeTools;
    },
    get hasPendingLaunches() {
      return late().hasPendingLaunches;
    },
    get sweepPendingLaunches() {
      return late().sweepPendingLaunches;
    },
  });
}
