// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows of their own: the Task Manager and Stats (app/page-windows.ts, with the place, size
// and pin remembered per kind), the sidebar (sidebar-window.ts), a project's tab
// (app/project-windows.ts), the Git History's Compare and one file of it (app/git-windows.ts) and
// any file (app/file-window.ts). Their sinks and handlers are added in that order, and main.ts's
// state is read when one opens. Moved from main.ts unchanged.

import { app, BrowserWindow, screen, shell } from 'electron';
import type { BrowserWindow as BrowserWindowType } from 'electron';
import path from 'path';
import * as appPaths from '../app-paths';
import { createSidebarWindow } from '../sidebar-window';
import { createFileWindow } from './file-window';
import type { FileWindowDeps } from './file-window';
import { createGitWindows } from './git-windows';
import { createPageWindows } from './page-windows';
import type { PageWindowsDeps } from './page-windows';
import { createProjectWindows } from './project-windows';
import type { ElectronMain } from '../main-types';

export interface OwnWindowsDeps {
  ipcMain: ElectronMain['ipcMain'];
  addSink: Parameters<typeof createProjectWindows>[0];
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  windowTheme: PageWindowsDeps['windowTheme'];
  pageThrottle: Parameters<typeof createSidebarWindow>[0]['throttle'];
  mainWindow: () => BrowserWindowType | null;
  isQuitting: () => boolean;
  openedFiles: FileWindowDeps['openedFiles'];
  watchRepo: (dir: string) => unknown;
  /** The list of the windows to open again, made after these (app/window-keeping.ts). */
  rememberOpenWindows: () => () => void;
}

type Pages = ReturnType<typeof createPageWindows>;

// The sidebar in a window of its own: from the button beside "Hide sidebar", the main window's page moves the
// sidebar into this window and keeps running it (src/renderer/views/sidebar/undock.tsx). It floats above the
// others until its pin says otherwise.
function createSidebar(deps: OwnWindowsDeps, pages: Pages) {
  const sidebarWindow = createSidebarWindow({
    getMainWindow: deps.mainWindow,
    isQuitting: deps.isQuitting,
    // The first time, `fallback` (over the main window) places it.
    savedBounds: (kind, spec, fallback) => {
      const place = pages.toolWindowSettings(kind).width ? null : fallback;
      return pages.pageWindowPlace(kind, spec, { place });
    },
    keepBounds: pages.keepPageWindowBounds,
    saveSettings: pages.saveToolWindowSettings,
    bringForward: pages.bringForward,
    openExternal: (url) => {
      shell.openExternal(url).catch(() => {});
    },
    title: () => `${app.name && app.name !== 'axiboard' ? app.name : 'Axiboard'} · Sidebar`,
    icon: appPaths.asset('build', 'icon.png'),
    throttle: deps.pageThrottle,
  });
  sidebarWindow.register(deps.ipcMain);
  return sidebarWindow;
}

export function createOwnWindows(deps: OwnWindowsDeps) {
  const { ipcMain, addSink, getSetting, setSetting, windowTheme, openedFiles, watchRepo, rememberOpenWindows } = deps;
  const pages = createPageWindows(() => ({
    getSetting,
    setSetting,
    appPaths,
    rememberOpenWindows: rememberOpenWindows(),
    BrowserWindow,
    windowTheme,
    shell,
    screen,
  }));
  const { createPageWindow, bringForward } = pages;
  const sidebarWindow = createSidebar(deps, pages);
  // One window per project and tab, from the button beside each tab of a project's page.
  const { projectWindows, openProjectWindow } = createProjectWindows(addSink, () => ({
    bringForward,
    createPageWindow,
    appPaths,
    rememberOpenWindows: rememberOpenWindows(),
  }));
  // From the History's toolbar, the Compare popup and a file's row.
  const { compareWindows, fileWindows, changesWindows } = createGitWindows(
    ipcMain,
    () => ({
      createPageWindow,
      appPaths,
      bringForward,
      watchRepo,
    }),
    addSink,
  );
  const viewerWindows = createFileWindow(ipcMain, addSink, () => ({ openedFiles, createPageWindow, path, appPaths }));
  return { ...pages, sidebarWindow, projectWindows, openProjectWindow, compareWindows, fileWindows, changesWindows, viewerWindows };
}
