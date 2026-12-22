// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of session-alert-wiring.ts, for main.ts, which requires it.
import type { App, BrowserWindow, Notification, PowerMonitor } from 'electron';
import type { SetupProject } from '../agent-setup/service';
import type { IpcMainLike } from '../ipc/handler-types';
import type { NotificationCenterDeps, NotificationCenterLike, NotificationSettings } from '../notification-center-types';
import type { createSessionAlerts } from '../session-alerts';
import type { TranscriptRow } from '../transcript-ops';
import type { TranscriptReads } from '../transcript-reads';
import type { AgentSetupDb } from './agent-setup-wiring';

/** The settings of the Notifications tab (settings-model.ts). */
export interface AlertSettings extends NotificationSettings {
  desktopNotifications: boolean;
  notifyAttention: boolean;
  notifyFinished: boolean;
  /** Features tab: the warning about a project's agent setup; on unless false. */
  warnAgentSetup?: boolean;
}

export interface AlertWiringDeps {
  app: Pick<App, 'on' | 'focus'>;
  Notification: typeof Notification;
  powerMonitor: Pick<PowerMonitor, 'getSystemIdleState'>;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  log: { warn(message: string): void };
  /** The app's database, for the warning about a project's agent setup; without it there is none. */
  store?: AgentSetupDb;
  /** Where the dialog of that warning's differences asks. */
  ipcMain?: IpcMainLike;
  /** Makes the notification center (notification-center.ts) over the app's database. */
  createCenter: (deps: Omit<NotificationCenterDeps, 'store'>) => NotificationCenterLike;
  settings: () => AlertSettings;
  /** Reads what the agent said, for the alert of a turn's end. */
  transcripts: Pick<TranscriptReads, 'recent'>;
  windows: {
    /** The window in use; the sidebar's own counts as the main one. */
    focused: () => BrowserWindow | null;
    main: () => BrowserWindow | null;
    ofSession: (sessionId: string) => BrowserWindow | null | undefined;
    /** The notification centre in a window of its own, while it is open. */
    ofNotifications: () => BrowserWindow | undefined;
    /** Opens it there, or brings it to the front. */
    openNotifications: () => void;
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
    row: (sessionId: string) => (TranscriptRow & { aiTitle?: string | null; summary?: string | null; projectPath?: string | null }) | null | undefined;
    meta: (sessionId: string) => { name?: string | null; projectId?: string | null } | null | undefined;
  };
  projects: {
    byId: (projectId: string) => SetupProject | null | undefined;
    ofFolder: (folder: string | null | undefined) => SetupProject | null | undefined;
  };
}

export interface AlertWiringModule {
  createAlertCentre: (deps: AlertWiringDeps) => { sessionAlerts: ReturnType<typeof createSessionAlerts>; notifications: NotificationCenterLike };
}
