// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How many plans there are and which files are opened, for the numbers on the icons
// of the sidebar and of a phone's tabs. They are asked for every few seconds:
// the plans folders are listed and no plan is read, unlike get-plans, which
// reads them all and refreshes their search.

import { promises as files } from 'node:fs';
import type { SidebarCounts } from '../../../shared/src/remote/dto-files';
import type { IpcMainLike } from './handler-types';
import type { SidebarCountsDeps } from './sidebar-counts-types';

/** The plans in a folder, as readPlans finds them (plans-source.ts); none when it is not there. */
async function countPlans(dir: string): Promise<number> {
  const names = await files.readdir(dir).catch(() => []);
  return names.filter((name) => name.endsWith('.md')).length;
}

function register(ipcMain: IpcMainLike, get: () => SidebarCountsDeps): void {
  ipcMain.handle('get-sidebar-counts', async (): Promise<SidebarCounts> => {
    const { claudeAccounts, readOpenedFilesState } = get();
    const counts = await Promise.all(claudeAccounts.each((id) => claudeAccounts.plansDir(id)).map(({ path: dir }) => countPlans(dir)));
    return { plans: counts.reduce((sum, count) => sum + count, 0), openedFiles: readOpenedFilesState().opened.map((file) => file.filePath) };
  });
}

Object.assign(module, { exports: { register } }); // module.exports itself would be untyped (`any`)
