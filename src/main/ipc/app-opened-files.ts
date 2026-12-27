// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The opened files' IPC handlers (app.ts): the files and their pins, as the setting keeps them (opened-files.ts).

import type { AppDeps } from './app-types';
import type { IpcMainLike } from './handler-types';

async function addOpenedFiles(ctx: AppDeps, paths: unknown): Promise<object> {
  const { openedFiles } = ctx;
  const { files, rejected, linked } = await openedFiles.checkDroppedPaths(paths);
  // The lists are read now, after the look: a change made meanwhile is kept.
  const described = files.length
    ? await ctx.saveOpenedFilesState(openedFiles.addOpened(ctx.readOpenedFilesState(), files, undefined, linked), { reindex: true })
    : await ctx.describeOpenedFilesState();
  return { ...described, added: files, rejected };
}

/** The changes of one file: what is not a file's path changes nothing. */
function registerFileChanges(ipcMain: IpcMainLike, ctx: AppDeps): void {
  ipcMain.handle('remove-opened-file', (_event: unknown, filePath: string) => {
    const { openedFiles } = ctx;
    if (!openedFiles.isFilePath(filePath)) return ctx.describeOpenedFilesState();
    return ctx.saveOpenedFilesState(openedFiles.removeOpened(ctx.readOpenedFilesState(), filePath), { reindex: true });
  });

  ipcMain.handle('set-file-pinned', (_event: unknown, filePath: string, pinned: unknown) => {
    const { openedFiles } = ctx;
    if (!openedFiles.isFilePath(filePath)) return ctx.describeOpenedFilesState();
    return ctx.saveOpenedFilesState(openedFiles.setPinned(ctx.readOpenedFilesState(), filePath, !!pinned));
  });

  ipcMain.handle('move-pinned-file', (_event: unknown, filePath: string, toIndex: number) => {
    const { openedFiles } = ctx;
    if (!openedFiles.isFilePath(filePath)) return ctx.describeOpenedFilesState();
    return ctx.saveOpenedFilesState(openedFiles.movePinned(ctx.readOpenedFilesState(), filePath, toIndex));
  });
}

export function registerOpenedFiles(ipcMain: IpcMainLike, ctx: AppDeps): void {
  ipcMain.handle('get-opened-files', () => {
    const state = ctx.readOpenedFilesState();
    ctx.indexOpenedFiles(state);
    return ctx.describeOpenedFilesState();
  });

  ipcMain.handle('add-opened-files', (_event: unknown, paths: unknown) => addOpenedFiles(ctx, paths));

  registerFileChanges(ipcMain, ctx);

  ipcMain.handle('set-files-project-pinned', (_event: unknown, key: string, pinned: unknown) =>
    ctx.saveOpenedFilesState(ctx.openedFiles.setProjectPinned(ctx.readOpenedFilesState(), key, !!pinned)));

  ipcMain.handle('move-pinned-files-project', (_event: unknown, key: string, toIndex: number) =>
    ctx.saveOpenedFilesState(ctx.openedFiles.movePinnedProject(ctx.readOpenedFilesState(), key, toIndex)));
}
