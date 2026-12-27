// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files and the app's own handlers: the Files tab's opened and pinned files
// (app/opened-files-state.ts), the app's handlers (app/app-ipc-wiring.ts), the plans and the opened
// files counted for the sidebar's icons and a phone's tabs (ipc/sidebar-counts.ts), and files as
// the panels, the editor and the Files tab use them, with the unsaved edits (app/files-wiring.ts).
// Moved from main.ts unchanged.

import { createAppIpc } from './app-ipc-wiring';
import type { AppIpcState } from './app-ipc-wiring';
import { createFilesIpc } from './files-wiring';
import type { FilesWiringDeps } from './files-wiring';
import { createOpenedFilesState } from './opened-files-state';
import type { OpenedFilesStateDeps } from './opened-files-state';
import type { SidebarCountsModule } from '../ipc/sidebar-counts-types';
import type { ElectronMain } from '../main-types';

export interface FilesBootDeps {
  ipcMain: ElectronMain['ipcMain'];
  state: Omit<AppIpcState, 'describeOpenedFilesState' | 'indexOpenedFiles' | 'readOpenedFilesState' | 'saveOpenedFilesState' | 'deleteSearchType' | 'upsertSearchEntries'>;
  opened: OpenedFilesStateDeps;
  registerSidebarCounts: SidebarCountsModule['register'];
  dataDir: string;
  emit: FilesWiringDeps['emit'];
  log: FilesWiringDeps['log'];
  dialog: FilesWiringDeps['dialog'];
  mainWindow: FilesWiringDeps['mainWindow'];
}

export function createFilesBoot({ ipcMain, state, opened, registerSidebarCounts, dataDir, emit, log, dialog, mainWindow }: FilesBootDeps) {
  const { readOpenedFilesState, describeOpenedFilesState, indexOpenedFiles, saveOpenedFilesState } = createOpenedFilesState(opened);
  const { deleteSearchType, upsertSearchEntries } = opened;
  createAppIpc(
    ipcMain,
    {
      ...state,
      describeOpenedFilesState,
      indexOpenedFiles,
      readOpenedFilesState,
      saveOpenedFilesState,
      deleteSearchType,
      upsertSearchEntries,
    },
    () => ({ mainWindow: mainWindow() }),
  );
  registerSidebarCounts(ipcMain, () => ({ claudeAccounts: state.claudeAccounts, readOpenedFilesState }));
  const { drafts } = createFilesIpc({ ipcMain, dataDir, log, emit, dialog, mainWindow });
  return { readOpenedFilesState, describeOpenedFilesState, saveOpenedFilesState, drafts };
}
