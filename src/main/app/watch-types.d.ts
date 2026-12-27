// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.ts hands app/watch-boot.ts, under its own names there.

import type { SessionTransitionsContext } from '../session-transitions';
import type { ProjectsWatcherDeps } from './projects-watcher';
import type { PendingLaunchDeps } from './pending-launch';
import type { HarnessWatchersDeps } from './harness-watchers';
import type { ClaudeAccounts } from '../claude-accounts';
import type { HarnessesModule } from '../main-types';

export interface WatchHost {
  PROJECTS_DIR: string;
  DEFAULT_HARNESS: string;
  activeSessions: SessionTransitionsContext['activeSessions'] & PendingLaunchDeps['activeSessions'];
  log: SessionTransitionsContext['log'] & PendingLaunchDeps['log'] & HarnessWatchersDeps['log'];
  emit: (channel: string, ...args: unknown[]) => void;
  dbModule: PendingLaunchDeps['dbModule'];
  copySessionAssignment: NonNullable<SessionTransitionsContext['copySessionAssignment']>;
  rekeySessionLaunch: NonNullable<SessionTransitionsContext['rekeySessionLaunch']>;
  moveSessionAssignment: PendingLaunchDeps['moveSessionAssignment'];
  rekeyPlanLinks: PendingLaunchDeps['rekeyPlanLinks'];
  getHarness: PendingLaunchDeps['getHarness'];
  harnessEnabled: ProjectsWatcherDeps['harnessEnabled'];
  claudeHarness: ProjectsWatcherDeps['claudeHarness'];
  claudeAccounts: ClaudeAccounts;
  refreshFolder: ProjectsWatcherDeps['refreshFolder'] & HarnessWatchersDeps['refreshFolder'];
  refreshHarnessTitles: HarnessWatchersDeps['refreshHarnessTitles'];
  notifyRendererProjectsChanged: ProjectsWatcherDeps['notifyRendererProjectsChanged'];
  availableHarnesses: HarnessWatchersDeps['availableHarnesses'];
  allHarnesses: HarnessesModule['allHarnesses'];
  getHarnessForFolder: HarnessWatchersDeps['getHarnessForFolder'];
  sessionCache: HarnessWatchersDeps['sessionCache'];
  opencodeTools: HarnessWatchersDeps['opencodeTools'];
}
