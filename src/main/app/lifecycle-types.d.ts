// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.ts hands app/lifecycle-boot.ts, under its own names there.

import type { Event } from 'electron';
import type { MainState } from './main-state';
import type { ScheduleWiringDeps } from './schedule-wiring';
import type { OverviewWiringDeps } from './overview-wiring';
import type { MergeQueueWiringDeps } from './merge-queue-wiring';
import type { FactoryWiringDeps } from './factory-wiring-types';
import type { createMergeQueue } from './merge-queue-wiring';
import type { createFactory } from './factory-wiring';
import type { AlertValues, DbModule, ElectronMain, KnowledgeModule, MainSession, ScheduleRunnerModule, WebPagesSetup } from '../main-types';

export interface LifecycleHost {
  ipcMain: ElectronMain['ipcMain'];
  state: MainState;
  startTerminalEngine: () => Promise<unknown>;
  launchHelpers: { settleLaunches: (ids: string[] | null) => unknown };
  log: ScheduleWiringDeps['log'] &
    OverviewWiringDeps['log'] &
    MergeQueueWiringDeps['log'] &
    FactoryWiringDeps['log'] & {
      info: (...args: unknown[]) => void;
      warn: (...args: unknown[]) => void;
      error: (...args: unknown[]) => void;
    };
  projects: MergeQueueWiringDeps['projects'] & FactoryWiringDeps['projects'] & { importLegacySchedules: typeof import('../projects').importLegacySchedules } & import('./workboard-tables-wiring').TableProjects;
  scanSchedules: ScheduleRunnerModule['scanSchedules'];
  knowledge: KnowledgeModule & FactoryWiringDeps['knowledge'];
  activeSessions: Map<string, MainSession>;
  addSink: ScheduleWiringDeps['addSink'] & FactoryWiringDeps['addSink'];
  dbModule: DbModule;
  activity: { scheduling: ScheduleWiringDeps['projects']; service: OverviewWiringDeps['activity'] };
  emit: (channel: string, ...args: unknown[]) => void;
  cleanPtyEnv: Record<string, string | undefined>;
  notifyRendererProjectsChanged: (scope?: string) => void;
  effectiveSettings: NonNullable<ScheduleWiringDeps['effectiveSettings']>;
  userNotifications: ScheduleWiringDeps['notifications'] & FactoryWiringDeps['notifications'];
  sessionTools: MergeQueueWiringDeps['sessions'] & { awaitings: { restore: () => void }; server: { start: () => Promise<unknown>; stop: () => unknown } };
  claudeAccounts: MergeQueueWiringDeps['claudeAccounts'] & FactoryWiringDeps['claudeAccounts'] & OverviewWiringDeps['claudeAccounts'];
  guarded: OverviewWiringDeps['wrappers']['guarded'];
  guardedEvent: OverviewWiringDeps['wrappers']['guardedEvent'];
  harnessEnabled: OverviewWiringDeps['harnessEnabled'];
  sessionLauncher: FactoryWiringDeps['sessionLauncher'];
  /** The shell's parts the factory starts its CLIs with. */
  shellTools: FactoryWiringDeps['shell'];
  isTokenVar: FactoryWiringDeps['isTokenVar'];
  getSetting: DbModule['getSetting'];
  setSetting: DbModule['setSetting'];
  cbmClient: FactoryWiringDeps['cbm'] & { stop: () => unknown };
  createMergeQueue: typeof createMergeQueue;
  createFactory: typeof createFactory;
  SettingsModel: AlertValues & typeof import('../../../shared/src/settings-model');
  windowTheme: ReturnType<typeof import('../window-theme').createWindowTheme>;
  voice: {
    listening: { start: () => unknown; dispose: () => unknown };
    speech: { dispose: () => unknown };
    leaving: { begin: () => unknown; end: (event: Event, then: () => void, exit: () => void) => void };
  };
  webPage: WebPagesSetup;
  windowOfPage: (page: Electron.WebContents) => Electron.BrowserWindow | null;
  buildMenu: () => void;
  initializeHiddenProjectTimestamps: () => unknown;
  startIdeBridge: () => void;
  createWindow: () => void;
  openLaunchFiles: () => void;
  startProjectsWatcher: () => void;
  startHarnessWatchers: () => void;
  remoteAccessSettings: () => { enabled: boolean };
  startRemoteAccess: () => unknown;
  searchFtsRecreated: boolean;
  populateCacheViaWorker: () => unknown;
  appUpdates: { start: () => unknown };
  maintenance: { start: () => unknown; beforeClosing: () => unknown };
  unsavedClose: { mayQuit: (event: Event) => boolean };
  freezeOpenWindows: () => void;
  remoteTunnels: { stop: () => unknown };
  remoteServer: { stop: () => unknown };
  installerRunner: { stopAll: () => unknown };
  lspManager: { stopAll: () => unknown; killAll: () => unknown };
  isKeptRunning: (sessionId: string) => boolean;
  taskManager: { shutdown: () => unknown };
  stopProjectsWatcher: () => void;
  stopSessions: () => void;
  vcs: { stopWatches: () => unknown };
  closeDb: () => void;
  installerStore: { interruptRuns: () => unknown };
  openSecondLaunch: (argv: string[], workingDirectory: string) => boolean;
}
