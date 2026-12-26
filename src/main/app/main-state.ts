// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What of the main process changes while it runs, shared by main.ts and its parts.

import type { BrowserWindow } from 'electron';
import type { HcEngine } from '../hc-engine';

export interface TerminalEngineStatus {
  engine: string;
  reason?: string;
  version?: string;
  source?: string;
  path?: string;
  session?: string;
}

export interface MainState {
  mainWindow: BrowserWindow | null;
  appIsQuitting: boolean;
  /** The session in front in the main window. */
  frontSessionId: string | null;
  /** Sessions can run in herdr-core (hc-engine.ts), which keeps them alive when Axiboard quits; with no hc they run in node-pty. */
  hcEngine: HcEngine | null;
  terminalEngineStatus: TerminalEngineStatus;
  /** Handlers that list or start sessions wait until the ones hc kept are found again. */
  sessionsReady: Promise<unknown>;
  /** Over once the server of Axiboard's tools has started, or cannot (its url() is then ''). Never rejects. */
  sessionControlReady: Promise<unknown>;
  /** The ids of what herdr-core may have been running when the app started (recordedIds), or null when they are not all known. */
  keptSessionIds: string[] | null;
}

export function createMainState(): MainState {
  return {
    mainWindow: null,
    appIsQuitting: false,
    frontSessionId: null,
    hcEngine: null,
    terminalEngineStatus: { engine: 'inside', reason: 'starting' },
    sessionsReady: Promise.resolve(),
    sessionControlReady: Promise.resolve(),
    keptSessionIds: null,
  };
}
