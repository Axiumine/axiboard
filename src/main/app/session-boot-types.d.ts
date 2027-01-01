// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.ts hands app/session-boot.ts, under its own names there.

import type { MainState } from './main-state';
import type { ActivityWiringDeps } from './activity-wiring';
import type { MaintenanceWiringDeps } from './maintenance-wiring';
import type { SessionControlWiringDeps } from './session-control-wiring';
import type { LauncherDeps, LauncherModule, DbModule, ElectronMain, MainSession } from '../main-types';

export interface SessionHost {
  ipcMain: ElectronMain['ipcMain'];
  state: MainState;
  make: SessionControlWiringDeps['make'];
  createSessionLauncher: LauncherModule['createSessionLauncher'];
  sessionConfig: LauncherDeps['sessionConfig'];
  getHandler: (channel: string) => { fn: (event: null, ...args: unknown[]) => unknown } | null;
  effectiveSettings: ActivityWiringDeps['settingsFor'] & SessionControlWiringDeps['settingsFor'] & Parameters<LauncherModule['createSessionLauncher']>[0]['effectiveSettings'];
  activeSessions: Map<string, MainSession>;
  stopsWithTheApp: (session: MainSession) => boolean;
  getCachedSession: DbModule['getCachedSessionInfo'];
  notifyRendererProjectsChanged: (scope?: string) => void;
  dbModule: DbModule;
  projects: SessionControlWiringDeps['projects'];
  sessionIndexer: ActivityWiringDeps['indexer'] & MaintenanceWiringDeps['indexer'];
  transcripts: ActivityWiringDeps['transcripts'] & { lastMessages: import('../transcript-reads').TranscriptReads['lastMessages'] };
  guarded: ActivityWiringDeps['wrappers']['guarded'];
  guardedEvent: ActivityWiringDeps['wrappers']['guardedEvent'];
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: ActivityWiringDeps['addSink'] & SessionControlWiringDeps['addSink'];
  windowOfPage: ActivityWiringDeps['windowOf'];
  log: MaintenanceWiringDeps['log'] & SessionControlWiringDeps['log'];
  appUpdates: { state: { phase?: string } };
  claudeAccounts: SessionControlWiringDeps['claudeAccounts'] & Pick<import('../claude-accounts').ClaudeAccounts, 'has' | 'label' | 'list' | 'lastUsedIn' | 'configDir' | 'configFile' | 'settingsFile'>;
  sessionStates: SessionControlWiringDeps['sessionStates'];
  getSetting: DbModule['getSetting'];
  setSetting: DbModule['setSetting'];
  getHarness: SessionControlWiringDeps['getHarness'];
  buildProjectsFromCache: SessionControlWiringDeps['buildProjectsFromCache'];
  disabledHarnessIds: () => Set<string>;
  taskManager: SessionControlWiringDeps['taskManager'];
  places: SessionControlWiringDeps['places'];
  sessionNotices: { snapshot: SessionControlWiringDeps['notices']; lookedAt: (looking: SessionControlWiringDeps['isLooking']) => SessionControlWiringDeps['isLooking'] };
  sessionAlerts: { snapshot: SessionControlWiringDeps['alerts'] };
  isLooking: SessionControlWiringDeps['isLooking'];
  sessionWindows: { windowFor: (sessionId: string) => unknown };
  userNotifications: { send: SessionControlWiringDeps['notify'] };
  agentSends: SessionControlWiringDeps['devices'];
  createProjectWorktree: SessionControlWiringDeps['createWorktree'];
  claudeConfigFiles: () => string[];
  /** How a CLI is run out of sight, for a question to an agent (app/agent-tools-wiring.ts). */
  contextOf: SessionControlWiringDeps['consult']['contextOf'];
  newOpencodeId: SessionControlWiringDeps['consult']['newOpencodeId'];
  hideSession: SessionControlWiringDeps['consult']['hideSession'];
}
