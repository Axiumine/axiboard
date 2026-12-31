// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of session-alert-wiring.ts, for main.ts, which requires it.
import type { App, BrowserWindow, Notification, PowerMonitor } from 'electron';
import type { ListedSession } from '../activity/sources';
import type { SetupProject } from '../agent-setup/service';
import type { Harness } from '../harnesses/types';
import type { IpcMainLike } from '../ipc/handler-types';
import type { NotificationCenterDeps, NotificationCenterLike, NotificationSettings } from '../notification-center-types';
import type { createSessionAlerts } from '../session-alerts';
import type { QuietSession } from '../session-quiet';
import type { LiveSession } from '../session-states';
import type { TranscriptRow } from '../transcript-ops';
import type { TranscriptReads } from '../transcript-reads';
import type { AgentSetupDb } from './agent-setup-wiring';

/** The settings of the Notifications tab (settings-model.ts). */
export interface AlertSettings extends NotificationSettings {
  desktopNotifications: boolean;
  notifyAttention: boolean;
  notifyFinished: boolean;
  /** Minutes after which a session at work that is quiet is told of; 0 for never. */
  notifyQuietMinutes: number;
  /** Features tab: how long a session at work has been quiet; on unless false. */
  quietSessions?: boolean;
  /** Features tab: a session can be set aside until later; on unless false. */
  sessionLater?: boolean;
  /** Features tab: the warning about a project's agent setup; on unless false. */
  warnAgentSetup?: boolean;
  /** Settings › Features: the notification center lists the questions that wait. */
  showOpenQuestions: boolean;
}

export interface AlertWiringDeps {
  app: Pick<App, 'on' | 'focus'>;
  Notification: typeof Notification;
  powerMonitor: Pick<PowerMonitor, 'getSystemIdleState'>;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  log: { warn(message: string): void };
  /** Makes the notification center (notification-center.ts) over the app's database. */
  createCenter: (deps: Omit<NotificationCenterDeps, 'store'>) => NotificationCenterLike;
  settings: () => AlertSettings;
  /** Reads what the agent said, for the alert of a turn's end, and the question it waits on. */
  transcripts: Pick<TranscriptReads, 'recent' | 'openQuestion' | 'pendingCalls'>;
  /** Where a CLI keeps the transcripts of a session. */
  getHarness: (id: string | null | undefined) => Harness;
  ipcMain: IpcMainLike;
  /** The app's database: the dismissed questions are kept in its settings, and what was reviewed of a project's agent setup. */
  store: AgentSetupDb & { getSetting: (key: string) => unknown; setSetting: (key: string, value: unknown) => void };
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
    /** Every one that has a terminal. */
    all: () => Iterable<[string, LiveSession & QuietSession], unknown, unknown>;
    /** What is known of it: while it runs, from its transcript, and from what the user set. */
    live: (sessionId: string) => (Pick<QuietSession, '_titleAttention' | '_needsAttention'> & { _cliTitle?: string | null; projectPath?: string | null; exited?: boolean; runtime?: string | null; pty: { write(data: string): void } }) | null | undefined;
    row: (sessionId: string) => (TranscriptRow & ListedSession) | null | undefined;
    meta: (sessionId: string) => { name?: string | null; projectId?: string | null; archived?: number | null } | null | undefined;
  };
  projects: {
    byId: (projectId: string) => SetupProject | null | undefined;
    ofFolder: (folder: string | null | undefined) => SetupProject | null | undefined;
  };
}

export interface AlertWiringModule {
  createAlertCentre: (deps: AlertWiringDeps) => { sessionAlerts: ReturnType<typeof createSessionAlerts>; notifications: NotificationCenterLike; isLooking: (sessionId: string) => boolean };
}
