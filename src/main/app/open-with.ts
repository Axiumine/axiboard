// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file opened with Axiboard from the system: Finder's Open With and the
// Dock on macOS (app 'open-file'), Explorer's Open With on Windows and a file
// manager on Linux (the path, or a file:// URL, on the command line: the first
// launch's argv, or a second launch's, which second-instance hands over).
// Each file goes at the top of the Files tab's opened files, as a file dropped
// on the sidebar does, and opens in a window of its own (file-window.ts); the
// main window stays as it is. Files that come before the app is ready wait.

import path from 'path';
import { fileURLToPath } from 'url';
import type { OpenedFilesState } from '../opened-files';

export interface OpenWithDeps {
  openedFiles: {
    checkDroppedPaths(paths: unknown): { files: string[]; rejected: { filePath: string; reason: string }[] };
    addOpened(state: unknown, filePaths: unknown): OpenedFilesState;
  };
  readOpenedFilesState(): OpenedFilesState;
  saveOpenedFilesState(state: OpenedFilesState, options: { reindex?: boolean }): unknown;
  openFileWindow(filePath: string, options: { reuse: boolean }): boolean;
  emit(channel: string): void;
  log: { warn(...args: unknown[]): void };
}

/**
 * The files a command line names: not the executable, nor the app's folder
 * when Electron runs it (`electron .`), nor a switch. A file:// URL becomes
 * its path; a relative path is the launch's folder's.
 */
export function filesFromArgv(argv: readonly string[], { defaultApp, cwd }: { defaultApp: boolean; cwd: string }): string[] {
  const files: string[] = [];
  for (const arg of argv.slice(defaultApp ? 2 : 1)) {
    if (!arg || arg.startsWith('-')) continue;
    if (/^file:\/\//i.test(arg)) {
      try { files.push(fileURLToPath(arg)); } catch { /* not a local file */ }
      continue;
    }
    files.push(path.resolve(cwd, arg));
  }
  return files;
}

export function createOpenWith(get: () => OpenWithDeps) {
  let isReady = false;
  const waiting: string[] = [];

  function openNow(paths: readonly string[]): void {
    if (!paths.length) return;
    const deps = get();
    const { files, rejected } = deps.openedFiles.checkDroppedPaths([...paths]);
    for (const { filePath, reason } of rejected) deps.log.warn(`[open-with] not opened: ${filePath} (${reason})`);
    if (!files.length) return;
    deps.saveOpenedFilesState(deps.openedFiles.addOpened(deps.readOpenedFilesState(), files), { reindex: true });
    deps.emit('opened-files-changed');
    for (const file of files) deps.openFileWindow(file, { reuse: true });
  }

  return {
    /** Open these files now, or once the app is ready. */
    open(paths: readonly string[]): void {
      if (isReady) openNow(paths);
      else waiting.push(...paths);
    },
    /** The app is ready: the files that came before it open now, in order. */
    ready(): void {
      isReady = true;
      openNow(waiting.splice(0));
    },
  };
}
