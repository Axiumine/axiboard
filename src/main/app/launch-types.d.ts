// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.ts hands app/launch-boot.ts, under its own names there.

import type { MainState } from './main-state';
import type { OpenTerminalDeps } from './open-terminal';
import type { GuardRulesDeps, LaunchHelpersDeps } from './open-terminal-launch';
import type { ActivityParts } from './activity-wiring';
import type { DbModule, ElectronMain, MainSession } from '../main-types';

export interface ShellSessionDeps {
  dataDir: string;
  getSetting: (key: string) => { shellProfile?: string | null } | null | undefined;
  /** The shell profile until one is saved (app/setting-defaults.ts). */
  defaultProfile: () => string;
}

export interface LaunchHost {
  ipcMain: ElectronMain['ipcMain'];
  state: MainState;
  getMeta: DbModule['getMeta'];
  projects: LaunchHelpersDeps['projects'];
  log: LaunchHelpersDeps['log'] & OpenTerminalDeps['log'];
  activeSessions: Map<string, MainSession>;
  sessionWindows: LaunchHelpersDeps['sessionWindows'] & OpenTerminalDeps['sessionWindows'];
  getCachedSession: DbModule['getCachedSessionInfo'];
  sessionMcpDir: GuardRulesDeps['sessionMcpDir'];
  effectiveSettings: GuardRulesDeps['effectiveSettings'];
  activity: ActivityParts;
  DEFAULT_HARNESS: string;
  getHarness: OpenTerminalDeps['getHarness'];
  confirmFolderTrust: OpenTerminalDeps['confirmFolderTrust'];
  renewFolderTrust: OpenTerminalDeps['renewFolderTrust'];
  effectiveShellProfileId: OpenTerminalDeps['effectiveShellProfileId'];
  PROJECTS_DIR: string;
  endTools: OpenTerminalDeps['endTools'];
  closeMcpServer: OpenTerminalDeps['closeMcpServer'];
  opencodeTools: OpenTerminalDeps['opencodeTools'];
  cleanPtyEnv: OpenTerminalDeps['cleanPtyEnv'];
  shellEnvWrapperDir: OpenTerminalDeps['shellEnvWrapperDir'];
  spawnSessionPty: OpenTerminalDeps['spawnSessionPty'];
  knowledge: OpenTerminalDeps['knowledge'];
  CLIS_WITH_TOOLS: OpenTerminalDeps['CLIS_WITH_TOOLS'];
  startMcpServer: OpenTerminalDeps['startMcpServer'];
  giveTools: OpenTerminalDeps['giveTools'];
  claimKnownClaudeId: OpenTerminalDeps['claimKnownClaudeId'];
  startTerminalActivitySweep: () => void;
  wireSessionPty: OpenTerminalDeps['wireSessionPty'];
  claudeAccounts: OpenTerminalDeps['accounts'];
  accountWatch: OpenTerminalDeps['accountWatch'];
  /** The CLIs the user added (other-clis.ts). */
  otherClis: { get: OpenTerminalDeps['otherCli'] };
}
