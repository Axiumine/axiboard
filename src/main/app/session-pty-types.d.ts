// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.ts hands app/session-pty-boot.ts, under its own names there.

import type { MainState } from './main-state';
import type { HcAdoptDeps } from './hc-adopt';
import type { WireExitDeps, WireDataDeps } from './wire-session-pty';
import type { DbModule, MainSession } from '../main-types';

export interface SessionPtyHost {
  sendTerminalBusy: WireDataDeps['sendTerminalBusy'];
  isOwnStatusReport: WireDataDeps['isOwnStatusReport'];
  applyStatusReport: WireDataDeps['applyStatusReport'];
  emit: (channel: string, ...args: unknown[]) => void;
  getCachedSession: DbModule['getCachedSessionInfo'];
  notifyRendererProjectsChanged: WireDataDeps['notifyRendererProjectsChanged'];
  markBusy: WireDataDeps['markBusy'];
  markIdle: WireDataDeps['markIdle'];
  progressBusyState: WireDataDeps['progressBusyState'];
  MAX_BUFFER_SIZE: number;
  terminalFanout: WireDataDeps['terminalFanout'];
  log: Log;
  endSessionTools: WireExitDeps['endSessionTools'];
  closeMcpServer: WireExitDeps['closeMcpServer'];
  detachMcpServer: WireExitDeps['detachMcpServer'];
  activeSessions: Map<string, MainSession>;
  knowledge: WireExitDeps['knowledge'] & HcAdoptDeps['knowledge'];
  state: MainState;
  getSetting: DbModule['getSetting'];
  dbModule: DbModule;
  initIdeBridge: typeof import('../mcp-bridge').initIdeBridge;
  pty: typeof import('node-pty');
  sessionBegan: typeof import('../low-priority').sessionBegan;
  cleanPtyEnv: Record<string, string | undefined>;
  locateHc: typeof import('../hc-engine').locateHc;
  createHcEngine: typeof import('../hc-engine').createHcEngine;
  hcSessionName: typeof import('../hc-engine').hcSessionName;
  PROJECTS_DIR: string;
  DEFAULT_HARNESS: string;
  getHarness: HcAdoptDeps['getHarness'];
  getMeta: DbModule['getMeta'];
  startTerminalActivitySweep: () => void;
  opencodeTools: HcAdoptDeps['opencodeTools'];
  adoptMcpServer: HcAdoptDeps['adoptMcpServer'];
  accountWatch: NonNullable<HcAdoptDeps['accountWatch']>;
  claimSessionId: (id: string) => void;
}

type Log = WireDataDeps['log'] &
  HcAdoptDeps['log'] & {
    debug: (message: string) => void;
    info: (message: string) => void;
    warn: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
  };
