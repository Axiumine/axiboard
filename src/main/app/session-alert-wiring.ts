// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The alerts of the sessions (session-alerts.ts), the computer's notifications
// (desktop-notifications.ts) and the notification centre that keeps them
// (user-notifications.ts), put together from what main.ts has: which windows
// there are and what they show, the sessions' names and projects, the settings.
// The windows and the phones reach the centre through ipc/notifications.ts and
// remote-notifications.ts.
// main.ts's state is read through the functions of `deps` when it is needed.

import type { App, BrowserWindow, Notification, PowerMonitor } from 'electron';
import { createDesktopNotifications, createLookingCheck } from '../desktop-notifications';
import type { NotificationStore } from '../notification-store';
import type { IpcMainLike } from '../ipc/handler-types';
import { register } from '../ipc/notifications';
import { createSessionAlerts } from '../session-alerts';
import '../remote-notifications';
import { UserNotifications } from '../user-notifications';
import type { NotificationSettings } from '../user-notifications';

/** How often what is too old leaves the notification centre. */
export const SWEEP_MS = 24 * 60 * 60 * 1000;

/** The settings of the Notifications tab (settings-model.ts). */
export interface AlertSettings extends NotificationSettings {
  desktopNotifications: boolean;
  notifyAttention: boolean;
  notifyFinished: boolean;
}

export interface AlertWiringDeps {
  app: Pick<App, 'on' | 'focus'>;
  ipcMain: IpcMainLike;
  Notification: typeof Notification;
  powerMonitor: Pick<PowerMonitor, 'getSystemIdleState'>;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  log: { warn(message: string): void };
  store: NotificationStore;
  settings: () => AlertSettings;
  windows: {
    /** The window in use; the sidebar's own counts as the main one. */
    focused: () => BrowserWindow | null;
    main: () => BrowserWindow | null;
    ofSession: (sessionId: string) => BrowserWindow | null | undefined;
    /** The notification centre in a window of its own, while it is open. */
    ofNotifications: () => BrowserWindow | undefined;
    bringForward: (win: BrowserWindow) => void;
    showMain: (win: BrowserWindow) => void;
    createMain: () => void;
  };
  sessions: {
    /** The one in front in the main window. */
    front: () => string | null;
    onPhone: (sessionId: string) => boolean;
    /** What is known of it: while it runs, from its transcript, and from what the user set. */
    live: (sessionId: string) => { _cliTitle?: string | null; projectPath?: string | null } | null | undefined;
    row: (sessionId: string) => { aiTitle?: string | null; summary?: string | null; projectPath?: string | null } | null | undefined;
    meta: (sessionId: string) => { name?: string | null; projectId?: string | null } | null | undefined;
  };
  projects: {
    byId: (projectId: string) => { name: string } | null | undefined;
    ofFolder: (folder: string | null | undefined) => { name: string } | null | undefined;
  };
}

/** A session's name as the lists show it, on one short line; '' without one. */
function titleIn({ live, row, meta }: AlertWiringDeps['sessions'], sessionId: string): string {
  const known = row(sessionId);
  const name = meta(sessionId)?.name || known?.aiTitle || known?.summary || live(sessionId)?._cliTitle || '';
  return name.replace(/<\/?[a-zA-Z][^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** The name of the project a session is filed in, else of the one its folder is in. */
function projectIn({ sessions, projects }: AlertWiringDeps, sessionId: string): string | null {
  const filed = sessions.meta(sessionId)?.projectId;
  const project = filed ? projects.byId(filed) : projects.ofFolder(sessions.live(sessionId)?.projectPath || sessions.row(sessionId)?.projectPath);
  return project?.name ?? null;
}

/** Brings the window that shows a session to the front, and the session in it. */
function sessionOpener({ app, windows }: Pick<AlertWiringDeps, 'app' | 'windows'>) {
  return function openSession(sessionId: string): void {
    const own = windows.ofSession(sessionId);
    if (own) {
      windows.bringForward(own);
      return;
    }
    const main = windows.main();
    if (!main || main.isDestroyed()) {
      windows.createMain();
      return;
    }
    windows.showMain(main);
    if (process.platform === 'darwin') app.focus({ steal: true });
    main.webContents.send('open-session-alert', sessionId);
  };
}

export function createAlertCentre(deps: AlertWiringDeps) {
  const { app, emit, addSink, log, store, settings, windows, sessions } = deps;
  const bringSession = sessionOpener(deps);
  const titleOf = (sessionId: string) => titleIn(sessions, sessionId);
  const isLooking = createLookingCheck({
    powerMonitor: deps.powerMonitor, focusedWindow: windows.focused, mainWindow: windows.main, frontSessionId: sessions.front, sessionWindow: windows.ofSession,
  });
  const desktop = createDesktopNotifications({
    Notification: deps.Notification, enabled: () => settings().desktopNotifications, log,
    open: (sessionId) => { sessionAlerts.opened(sessionId); bringSession(sessionId); },
  });
  const sessionAlerts = createSessionAlerts({
    emit, titleOf, isLooking, onPhone: sessions.onPhone, show: desktop.show, close: desktop.close,
    wanted: kind => (kind === 'finished' ? settings().notifyFinished : settings().notifyAttention),
    record: alert => notifications.record(alert),
    seen: sessionId => notifications.seen(sessionId),
    unreadSessions: () => notifications.unreadSessions(),
  });
  const notifications = new UserNotifications({
    store, emit, settings, show: desktop.show, close: desktop.close,
    about: sessionId => ({ session: titleOf(sessionId), project: projectIn(deps, sessionId) }),
    isSeen: sessionId => isLooking(sessionId) || sessions.onPhone(sessionId),
    alerts: { standing: () => sessionAlerts.snapshot().map(alert => alert.sessionId), read: sessionAlerts.read },
    openSession: (sessionId) => {
      if (!sessions.live(sessionId) && !sessions.row(sessionId)) return false;
      bringSession(sessionId);
      return true;
    },
  });

  addSink(sessionAlerts.eventSink);
  addSink((channel, args) => {
    notifications.hear(channel, args);
    const win = channel === 'notifications-changed' ? windows.ofNotifications() : undefined;
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
  });
  register(deps.ipcMain, () => notifications);
  app.on('browser-window-focus', () => sessionAlerts.refresh());
  notifications.sweep();
  setInterval(() => { notifications.sweep(); }, SWEEP_MS).unref();
  return { sessionAlerts, notifications };
}
