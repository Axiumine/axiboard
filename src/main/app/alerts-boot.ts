// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who hears of a session: the unread and needs-you marks and what phones have on screen
// (session-notices.ts), a session in a window of its own (session-windows.ts: index.html?
// sessionWindow=<id>, opened from the main window at its size, which gets the session's terminal
// output and closes with the main window), and a session that needs you, or finishes, while nobody
// looks at it, or what an agent tells you: a system notification here, one on each paired phone,
// and the list that keeps them (session-alerts.ts, notification-center.ts,
// app/session-alert-wiring.ts), with what one device sends to others (sent-center.ts,
// app/notifications-wiring.ts). Moved from main.ts unchanged.

import { app, BrowserWindow, dialog, Notification, powerMonitor } from 'electron';
import type { createSessionWindows, registerSessionOwners } from '../session-windows';
import { showWindow } from '../window-lifecycle';
import type { createNotifications, NotificationsWiringDeps } from './notifications-wiring';
import type { AlertWiringDeps, AlertWiringModule } from './session-alert-wiring-types';
import type { ElectronMain, MainSession, NoticesModule } from '../main-types';

type WindowsDeps = Parameters<typeof createSessionWindows>[0];
type Windows = AlertWiringDeps['windows'];

export interface AlertsBootDeps {
  ipcMain: ElectronMain['ipcMain'];
  /** main.ts's modules, which it requires in its order. */
  createSessionNotices: NoticesModule['createSessionNotices'];
  createSessionWindows: typeof createSessionWindows;
  registerSessionOwners: typeof registerSessionOwners;
  createNotifications: typeof createNotifications;
  createAlertCentre: AlertWiringModule['createAlertCentre'];
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: AlertWiringDeps['addSink'];
  log: AlertWiringDeps['log'] & WindowsDeps['log'];
  createPageWindow: WindowsDeps['createPageWindow'];
  bringForward: WindowsDeps['bringForward'] & Windows['bringForward'];
  activeSessions: Map<string, MainSession>;
  mainWindow: () => BrowserWindow | null;
  isQuitting: () => boolean;
  rememberOpenWindows: () => void;
  database: NotificationsWiringDeps['db'];
  sentDir: string;
  desktopName: string;
  remote: NotificationsWiringDeps['remote'];
  transcripts: AlertWiringDeps['transcripts'];
  getHarness: AlertWiringDeps['getHarness'];
  store: AlertWiringDeps['store'];
  settings: AlertWiringDeps['settings'];
  focusedWindow: Windows['focused'];
  sidebarWindow: { isSidebarWindow: (win: ReturnType<Windows['focused']>) => boolean };
  toolWindows: ReadonlyMap<string, BrowserWindow>;
  openToolWindow: (kind: string) => unknown;
  createWindow: () => void;
  front: () => string | null;
  liveSession: AlertWiringDeps['sessions']['live'];
  getCachedSession: AlertWiringDeps['sessions']['row'];
  getMeta: AlertWiringDeps['sessions']['meta'];
  projects: AlertWiringDeps['projects'];
}

function createWindows(deps: AlertsBootDeps) {
  const { ipcMain, emit, addSink, log, createPageWindow, bringForward, activeSessions, mainWindow, isQuitting, rememberOpenWindows } = deps;
  const sessionNotices = deps.createSessionNotices({ emit });
  addSink(sessionNotices.eventSink);
  // The window that shows a session gets its terminal output; a split in the window is started by
  // the main window, which then moves the session to it.
  const sessionWindows = deps.createSessionWindows({ createPageWindow, getMainWindow: mainWindow, activeSessions, sessionNotices, emit, bringForward, changed: () => rememberOpenWindows(), quitting: isQuitting, log });
  addSink(sessionWindows.windowSink);
  deps.registerSessionOwners(ipcMain, { activeSessions, sessionWindows });
  return { sessionNotices, sessionWindows };
}

function alertWindows(deps: AlertsBootDeps, sessionWindows: ReturnType<typeof createSessionWindows>): Windows {
  const { sidebarWindow, focusedWindow, mainWindow, toolWindows, openToolWindow, bringForward, createWindow } = deps;
  return {
    // The sidebar's own window is part of the main one.
    focused: () => {
      const focused = focusedWindow();
      return sidebarWindow.isSidebarWindow(focused) ? mainWindow() : focused;
    },
    main: mainWindow,
    ofSession: (id) => sessionWindows.windowFor(id),
    ofNotifications: () => toolWindows.get('notifications'),
    openNotifications: () => openToolWindow('notifications'),
    bringForward,
    showMain: showWindow,
    createMain: createWindow,
  };
}

function createAlerts(deps: AlertsBootDeps, { sessionNotices, sessionWindows }: ReturnType<typeof createWindows>) {
  const { ipcMain, emit, addSink, log, database, sentDir, desktopName, remote, transcripts, getHarness, store, settings, projects } = deps;
  const { createCenter, phoneMethods, agentSends } = deps.createNotifications(ipcMain, {
    db: database,
    sentDir,
    desktopName,
    remote,
    dialog,
    BrowserWindow,
    downloads: () => app.getPath('downloads'),
  });
  const { sessionAlerts, notifications, isLooking } = deps.createAlertCentre({
    app,
    Notification,
    powerMonitor,
    emit,
    addSink,
    log,
    createCenter,
    transcripts,
    getHarness,
    ipcMain,
    store,
    settings,
    windows: alertWindows(deps, sessionWindows),
    sessions: { front: deps.front, onPhone: sessionNotices.viewedByPhone, all: () => deps.activeSessions, live: deps.liveSession, row: deps.getCachedSession, meta: deps.getMeta },
    projects,
  });
  return { phoneNotificationMethods: phoneMethods, agentSends, sessionAlerts, userNotifications: notifications, isLooking };
}

export function createAlertsBoot(deps: AlertsBootDeps) {
  const windows = createWindows(deps);
  return { ...windows, ...createAlerts(deps, windows) };
}
