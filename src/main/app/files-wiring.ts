// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files as the windows use them: the browser and the file manager (ipc/shell.ts), the diff
// answers and the panels, the editor and the Files tab (ipc/files.ts), the unsaved edits
// (file-drafts.ts, ipc/drafts.ts) and the viewer panels' watches (app/file-watch.ts). Moved from
// main.ts unchanged.

import { execFile } from 'child_process';
import { BrowserWindow, shell, ShareMenu } from 'electron';
import type { BrowserWindow as BrowserWindowType } from 'electron';
import fs from 'fs';
import path from 'path';
import * as FileSelection from '../../../shared/src/file-selection';
import { createDraftStore } from '../file-drafts';
import { createProjectEntry, duplicateProjectEntry, manageProjectEntry, pasteProjectEntry, revealFile, shareFile, trashProjectEntries } from '../file-management';
import { getFileAtCommit, getFileTimeline, getFileTimelineDiff } from '../file-timeline';
import { stagedVersion } from '../git';
import { register as registerDrafts } from '../ipc/drafts';
import type { DraftsDeps } from '../ipc/drafts';
import { register as registerFiles } from '../ipc/files';
import type { FilesDeps } from '../ipc/files';
import { register as registerShell } from '../ipc/shell';
import type { ShellDeps } from '../ipc/shell';
import { resolvePendingDiff } from '../mcp-bridge';
import { listProjectDirectory, openFileExternally, readPreviewFile, readProjectFile, resolveProjectEntry } from '../project-files';
import * as projectSearch from '../project-search';
import { draftId } from '../remote-drafts';
import { resolveDocumentLink, resolveTerminalFiles } from '../terminal-file-links';
import { register as registerFileWatch } from './file-watch';

export interface FilesWiringDeps {
  ipcMain: Parameters<typeof registerFiles>[0];
  dataDir: string;
  log: ShellDeps['log'] & DraftsDeps['log'];
  emit: (channel: string, ...args: unknown[]) => void;
  dialog: FilesDeps['dialog'];
  mainWindow: () => BrowserWindowType | null;
}

export function createFilesIpc({ ipcMain, dataDir, log, emit, dialog, mainWindow }: FilesWiringDeps) {
  // The browser and the file manager (ipc/shell.ts).
  registerShell(ipcMain, () => ({ log, shell, path, fs, revealFile }));

  // What an editor holds and has not saved is written here as it is typed, so
  // closing a view, a window or the app loses nothing. Synchronous: a window
  // that closes writes its last keys before it goes. Every other window with the
  // same file open follows, so one file has one unsaved text.
  const drafts = createDraftStore({ dir: path.join(dataDir, 'drafts') });

  // The diff answers, and files as the panels, the editor and the Files tab use them (ipc/files.ts).
  registerFiles(ipcMain, () => ({
    resolvePendingDiff,
    resolveTerminalFiles,
    resolveDocumentLink,
    openFileExternally,
    shell,
    log,
    BrowserWindow,
    ShareMenu,
    shareFile,
    readPreviewFile,
    stagedVersion,
    listProjectDirectory,
    manageProjectEntry,
    dialog,
    mainWindow: mainWindow(),
    path,
    drafts,
    trashProjectEntries,
    FileSelection,
    createProjectEntry,
    duplicateProjectEntry,
    pasteProjectEntry,
    fileTimeline: { getFileTimeline, getFileTimelineDiff, getFileAtCommit },
    resolveProjectEntry,
    fs,
    execFile,
    projectSearch,
    readProjectFile,
  }));

  // What the editors keep unsaved, read, dropped and listed (ipc/drafts.ts).
  registerDrafts(ipcMain, () => ({ drafts, BrowserWindow, log, changed: (filePath, state) => emit('file-draft-changed', draftId(String(filePath)), state) }));

  // The files the viewer panels follow (app/file-watch.ts), read when a window asks and when a file changes.
  registerFileWatch(ipcMain, () => ({ path, fs, emit, setTimeout, clearTimeout, log }));

  return { drafts };
}
