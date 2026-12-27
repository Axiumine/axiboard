// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What holds for all the windows of their own: the list of those to open again at the next start
// (app/open-windows.ts), the always-on-top pin (app/window-pin.ts) and their handlers
// (ipc/windows.ts). Made after the windows themselves; main.ts's state is read when they run.
// Moved from main.ts unchanged.

import { BrowserWindow, webContents } from 'electron';
import type { BrowserWindow as BrowserWindowType } from 'electron';
import { register as registerWindows } from '../ipc/windows';
import type { createSessionWindows } from '../session-windows';
import { describeOpenWindows, windowsToRestore } from '../window-restore';
import { createOpenWindows } from './open-windows';
import type { OpenWindowsDeps } from './open-windows';
import { TOOL_WINDOWS } from './page-windows';
import { PROJECT_WINDOW_RUN, PROJECT_WINDOW_TABS } from './project-windows';
import { createWindowPin } from './window-pin';
import type { WindowPinDeps } from './window-pin';
import type { ElectronMain } from '../main-types';

export interface WindowKeepingDeps {
  ipcMain: ElectronMain['ipcMain'];
  getSetting: OpenWindowsDeps['getSetting'];
  setSetting: OpenWindowsDeps['setSetting'];
  dbModule: OpenWindowsDeps['dbModule'];
  log: OpenWindowsDeps['log'];
  mainWindow: () => BrowserWindowType | null;
  sessionWindows: () => ReturnType<typeof createSessionWindows>;
  windows: ReturnType<typeof import('./own-windows').createOwnWindows>;
  webWindows: WindowPinDeps['webWindows'];
  commandsWindows: WindowPinDeps['commandsWindows'];
}

export function createWindowKeeping(deps: WindowKeepingDeps) {
  const { ipcMain, getSetting, setSetting, dbModule, log, mainWindow, sessionWindows, windows, webWindows, commandsWindows } = deps;
  const { toolWindows, projectWindows, compareWindows, fileWindows, changesWindows, viewerWindows, openProjectWindow, openToolWindow, bringForward, saveToolWindowSettings } = windows;
  const { viewerFileWindows } = viewerWindows;
  // The list in the settings follows every window that opens or closes, until the app quits or the main window closes.
  const { rememberOpenWindows, freezeOpenWindows, restoreOpenWindows } = createOpenWindows(() => ({ getSetting, setSetting, describeOpenWindows, windowsToRestore, toolWindows, projectWindows, log, TOOL_WINDOWS, PROJECT_WINDOW_TABS, dbModule, openProjectWindow, openToolWindow, sessionWindows: sessionWindows() }));
  // The pin of a window of its own: the kind of window a page runs in, and set-window-on-top.
  const windowPin = createWindowPin(() => ({ toolWindows, projectWindows, compareWindows, fileWindows, changesWindows, viewerFileWindows, webWindows, commandsWindows, sessionWindows: sessionWindows(), BrowserWindow, saveToolWindowSettings }));
  // The tool and project windows, the always-on-top pin, and the session windows; the pin's handler,
  // windowPin.setWindowOnTop, is read when they are registered.
  registerWindows(ipcMain, {
    get bringForward() {
      return bringForward;
    },
    get BrowserWindow() {
      return BrowserWindow;
    },
    get mainWindow() {
      return mainWindow();
    },
    get openProjectWindow() {
      return openProjectWindow;
    },
    get openToolWindow() {
      return openToolWindow;
    },
    get PROJECT_WINDOW_RUN() {
      return PROJECT_WINDOW_RUN;
    },
    get PROJECT_WINDOW_TABS() {
      return PROJECT_WINDOW_TABS;
    },
    get projectWindows() {
      return projectWindows;
    },
    get rememberOpenWindows() {
      return rememberOpenWindows;
    },
    get sessionWindows() {
      return sessionWindows();
    },
    get webContents() {
      return webContents;
    },
    get windowPin() {
      return windowPin;
    },
  });
  return { rememberOpenWindows, freezeOpenWindows, restoreOpenWindows, windowPin };
}
