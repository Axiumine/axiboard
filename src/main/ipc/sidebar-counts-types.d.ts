// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of sidebar-counts.ts, for main.ts, which requires it.
import type { ClaudeAccounts } from '../claude-accounts';
import type { IpcMainLike } from './handler-types';

export interface SidebarCountsDeps {
  claudeAccounts: Pick<ClaudeAccounts, 'each' | 'plansDir'>;
  readOpenedFilesState: () => { opened: readonly { filePath: string }[] };
}

export interface SidebarCountsModule {
  register: (ipcMain: IpcMainLike, get: () => SidebarCountsDeps) => void;
}
