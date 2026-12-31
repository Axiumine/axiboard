// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows of their own open again at the next start: the list in the
// settings follows every window that opens or closes, is frozen when the app
// quits or the main window closes, and opens them again with the next main
// window (window-restore.js reads and writes the list). Moved from main.js
// unchanged; openWindowsFrozen is this module's own now, and main.js's state is
// read through `get` when these run.

import type { BrowserWindow } from 'electron';
import { saidBy } from '../../common/unknown-values';
import type { OpenSessionWindow } from '../window-restore';
import type { WindowSettings } from './page-windows';

interface Log {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
}

interface RestoreEntry {
  kind: string;
  projectId?: string | undefined;
  tab?: string | undefined;
  scope?: string;
  sessionIds?: string[];
  bounds?: WindowSettings;
}

export interface OpenWindowsDeps {
  getSetting: (key: 'global') => { openWindows?: unknown } | null | undefined;
  setSetting: (key: string, value: unknown) => void;
  describeOpenWindows: (toolWindows: Map<string, BrowserWindow>, projectWindows: Map<string, BrowserWindow>, sessionWindows: OpenSessionWindow[]) => unknown;
  windowsToRestore: (list: unknown, options: { toolKinds: Set<string>; projectTabs: Set<string>; projectExists(id: string): boolean; sessionRuns(id: string): boolean }) => RestoreEntry[];
  toolWindows: Map<string, BrowserWindow>;
  projectWindows: Map<string, BrowserWindow>;
  log: Log;
  TOOL_WINDOWS: Record<string, unknown>;
  PROJECT_WINDOW_TABS: Set<string>;
  dbModule: { getProject(id: string): unknown };
  openProjectWindow: (projectId: unknown, tab: string, options: { bounds?: WindowSettings | undefined; inactive: boolean }) => unknown;
  openToolWindow: (kind: string, options: { bounds?: WindowSettings | undefined; inactive: boolean }) => unknown;
  sessionWindows: { describe(): OpenSessionWindow[]; runs(id: string): boolean; openAgain(entry: RestoreEntry): unknown };
}

/** The saved windows that can be opened again; none when the list cannot be read. */
function savedWindows({ getSetting, windowsToRestore, log, TOOL_WINDOWS, PROJECT_WINDOW_TABS, dbModule, sessionWindows }: OpenWindowsDeps): RestoreEntry[] {
  try {
    return windowsToRestore((getSetting('global') || {}).openWindows, {
      toolKinds: new Set(Object.keys(TOOL_WINDOWS)),
      projectTabs: PROJECT_WINDOW_TABS,
      projectExists: (id) => !!dbModule.getProject(id),
      sessionRuns: (id) => sessionWindows.runs(id),
    });
  } catch (err) {
    log.warn(`[windows] could not read the windows to open again: ${saidBy(err)}`);
    return [];
  }
}

/** Opens a saved window where it was; one that fails is logged, and the others still open. */
function openAgain({ openProjectWindow, openToolWindow, sessionWindows, log }: OpenWindowsDeps, entry: RestoreEntry): void {
  try {
    if (entry.kind === 'project') openProjectWindow(entry.projectId, String(entry.tab), { bounds: entry.bounds, inactive: true });
    else if (entry.kind === 'session') sessionWindows.openAgain(entry);
    else openToolWindow(entry.kind, { bounds: entry.bounds, inactive: true });
  } catch (err) {
    log.warn(`[windows] could not open ${entry.kind} again: ${saidBy(err)}`);
  }
}

export function createOpenWindows(get: () => OpenWindowsDeps) {
  // --- The windows of their own open again at the next start ---
  // The list in the settings follows every window that opens or closes. When
  // the app quits, or the main window closes and takes the others with it,
  // the list is taken as it is and stays so (the closing that follows does
  // not empty it) until the next main window has opened them again.
  let openWindowsFrozen = true; // until the start has opened the saved ones

  function rememberOpenWindows(): void {
    const { getSetting, setSetting, describeOpenWindows, toolWindows, projectWindows, sessionWindows, log } = get();
    if (openWindowsFrozen) return;
    try {
      const global = getSetting('global') || {};
      global.openWindows = describeOpenWindows(toolWindows, projectWindows, sessionWindows.describe());
      setSetting('global', global);
    } catch (err) {
      log.warn(`[windows] could not remember the open windows: ${saidBy(err)}`);
    }
  }

  function freezeOpenWindows(): void {
    if (openWindowsFrozen) return;
    rememberOpenWindows();
    openWindowsFrozen = true;
  }

  function restoreOpenWindows(): void {
    const deps = get();
    if (!openWindowsFrozen) return;
    const list = savedWindows(deps);
    for (const entry of list) openAgain(deps, entry);
    if (list.length) deps.log.info(`[windows] opened again ${list.length} window(s) of their own`);
    openWindowsFrozen = false;
    rememberOpenWindows();
  }

  return { rememberOpenWindows, freezeOpenWindows, restoreOpenWindows };
}
