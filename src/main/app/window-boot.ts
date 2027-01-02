// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main window's side of the main process: the app's own updates from one release to the next
// (app-updates.ts), what every event does to the windows (broadcast.ts's sinks), the background
// throttling, the app theme, the window itself (app/main-window.ts) and the app menu
// (app/app-menu.ts). Moved from main.ts unchanged.

import { app, autoUpdater, dialog, nativeTheme, shell } from 'electron';
import { isList, isObject } from '../../common/unknown-values';
import { AppUpdates, findUpdater, hasCertificate, saysItCannot } from '../app-updates';
import type { AppUpdatesDeps } from '../app-updates';
import { createWindowTheme } from '../window-theme';
import { createAppMenu } from './app-menu';
import { backgroundThrottle } from './main-page';
import { openMainWindow } from './main-window';
import type { MainWindowDeps } from './main-window';
import type { MainState } from './main-state';
import type { MainSession, DbModule } from '../main-types';

export interface AppUpdatesWiringDeps {
  state: MainState;
  log: AppUpdatesDeps['log'];
  emit: (channel: string, ...args: unknown[]) => void;
  activeSessions: Map<string, MainSession>;
  stopsWithTheApp: (session: MainSession) => boolean;
  /** Made after this: asks about unsaved text before the install. */
  settle: (install: () => void) => Promise<void>;
}

export function createAppUpdates({ state, log, emit, activeSessions, stopsWithTheApp, settle }: AppUpdatesWiringDeps): AppUpdates {
  // On macOS quitAndInstall closes the window before before-quit, and a closed
  // window may only hide: mark the quit once Squirrel really starts it.
  if (process.platform === 'darwin')
    autoUpdater.on('before-quit-for-update', () => {
      state.appIsQuitting = true;
    });
  const updater = findUpdater({ packaged: app.isPackaged, env: process.env, execPath: process.execPath, resourcesPath: process.resourcesPath });
  return new AppUpdates({
    updater,
    log,
    emit: (update) => emit('updater-event', update),
    replaceable: async () => (process.platform === 'darwin' ? await hasCertificate(process.execPath) : !saysItCannot(updater)),
    openPage: (url) => {
      void shell.openExternal(url);
    },
    runningInside: () => [...new Set(activeSessions.values())].filter(stopsWithTheApp).length,
    ask: (options) => (state.mainWindow && !state.mainWindow.isDestroyed() ? dialog.showMessageBox(state.mainWindow, options) : dialog.showMessageBox(options)),
    settle,
  });
}

export interface WindowSinkDeps {
  state: MainState;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  activeSessions: Map<string, MainSession>;
  getSetting: DbModule['getSetting'];
  /** Made after this: whether a session's output goes to a window of its own. */
  routesAway: (channel: string, args: unknown[]) => boolean;
}

export function createWindowSinks({ state, addSink, activeSessions, getSetting, routesAway }: WindowSinkDeps) {
  // The background throttling of the main window's page, held off while it is needed (app/main-page.ts).
  const pageThrottle = backgroundThrottle(() => state.mainWindow);
  addSink((channel) => {
    // A running session is drawn on requestAnimationFrame, which a minimized window's page does not get.
    if (channel === 'process-exited' || (channel === 'terminal-data' && !pageThrottle.holding('sessions'))) {
      pageThrottle.hold(
        'sessions',
        [...activeSessions.values()].some((session) => !session.exited),
      );
    }
  });
  // The app theme as the main process needs it (window-theme.ts), applied again
  // when it changes, here or from a phone.
  const windowTheme = createWindowTheme({ getSetting, nativeTheme });
  addSink((channel, args) => {
    if (channel === 'global-settings-changed' && isObject(args[0]) && isList(args[0].changed) && args[0].changed.includes('appTheme')) windowTheme.apply();
  });
  // The desktop window receives every event; see broadcast.ts.
  addSink((channel, args) => {
    if (!state.mainWindow || state.mainWindow.isDestroyed()) return;
    // Not the output of a session shown in a window of its own (session-windows.ts).
    if (routesAway(channel, args)) return;
    state.mainWindow.webContents.send(channel, ...args);
  });
  return { pageThrottle, windowTheme };
}

type Window = MainWindowDeps<MainSession>;

/** What main.ts has when a window is made, and the dialog and engine the app menu asks. */
export interface MainWindowWiringDeps {
  late: () => Omit<Window, 'mainWindow' | 'setMainWindow' | 'isQuitting'>;
  state: MainState;
  activeSessions: Map<string, MainSession>;
}

export function createMainWindow({ late, state, activeSessions }: MainWindowWiringDeps) {
  function createWindow() {
    openMainWindow<MainSession>({
      ...late(),
      isQuitting: () => state.appIsQuitting,
      mainWindow: () => state.mainWindow,
      setMainWindow: (win) => {
        state.mainWindow = win;
      },
    });
  }
  const buildMenu = createAppMenu({ dialog, mainWindow: () => state.mainWindow, createWindow, activeSessions, hcEngine: () => state.hcEngine });
  return { createWindow, buildMenu };
}
