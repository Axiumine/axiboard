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

interface Log {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
}

interface RestoreEntry {
  kind: string;
  projectId?: string;
  tab?: string;
  bounds?: object;
}

export interface OpenWindowsDeps {
  getSetting(key: 'global'): { openWindows?: unknown } | null | undefined;
  setSetting(key: string, value: unknown): void;
  describeOpenWindows(toolWindows: Map<string, BrowserWindow>, projectWindows: Map<string, BrowserWindow>): unknown;
  windowsToRestore(list: unknown, options: { toolKinds: Set<string>; projectTabs: Set<string>; projectExists(id: string): boolean }): RestoreEntry[];
  toolWindows: Map<string, BrowserWindow>;
  projectWindows: Map<string, BrowserWindow>;
  log: Log;
  TOOL_WINDOWS: Record<string, unknown>;
  PROJECT_WINDOW_TABS: Set<string>;
  dbModule: { getProject(id: string): unknown };
  openProjectWindow(projectId: unknown, tab: string, options: { bounds?: object; inactive: boolean }): unknown;
  openToolWindow(kind: string, options: { bounds?: object; inactive: boolean }): unknown;
}

export function createOpenWindows(get: () => OpenWindowsDeps) {
  // --- The windows of their own open again at the next start ---
  // The list in the settings follows every window that opens or closes. When
  // the app quits, or the main window closes and takes the others with it,
  // the list is taken as it is and stays so (the closing that follows does
  // not empty it) until the next main window has opened them again.
  let openWindowsFrozen = true; // until the start has opened the saved ones

  function rememberOpenWindows(): void {
    const { getSetting, setSetting, describeOpenWindows, toolWindows, projectWindows, log } = get();
    if (openWindowsFrozen) return;
    try {
      const global = getSetting('global') || {};
      global.openWindows = describeOpenWindows(toolWindows, projectWindows);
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
    const { getSetting, windowsToRestore, log, TOOL_WINDOWS, PROJECT_WINDOW_TABS, dbModule, openProjectWindow, openToolWindow } = get();
    if (!openWindowsFrozen) return;
    let list: RestoreEntry[] = [];
    try {
      list = windowsToRestore((getSetting('global') || {}).openWindows, {
        toolKinds: new Set(Object.keys(TOOL_WINDOWS)),
        projectTabs: PROJECT_WINDOW_TABS,
        projectExists: id => !!dbModule.getProject(id),
      });
    } catch (err) {
      log.warn(`[windows] could not read the windows to open again: ${saidBy(err)}`);
    }
    for (const entry of list) {
      try {
        if (entry.kind === 'project') openProjectWindow(entry.projectId, String(entry.tab), { bounds: entry.bounds, inactive: true });
        else openToolWindow(entry.kind, { bounds: entry.bounds, inactive: true });
      } catch (err) {
        log.warn(`[windows] could not open ${entry.kind} again: ${saidBy(err)}`);
      }
    }
    if (list.length) log.info(`[windows] opened again ${list.length} window(s) of their own`);
    openWindowsFrozen = false;
    rememberOpenWindows();
  }

  return { rememberOpenWindows, freezeOpenWindows, restoreOpenWindows };
}
