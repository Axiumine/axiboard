// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The documents edited in Axiboard (documents/): their channels, and the kept originals that go with a deleted project.
import { registerDocuments } from '../documents/ipc';
import { forgetOriginals } from '../documents/originals';
import type { IpcMainLike } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import { beforeProjectDeleted } from '../project-hooks';

export function createDocuments(ipcMain: Pick<IpcMainLike, 'handle'>, db: Pick<DbModule, 'DATA_DIR' | 'listProjectFolders'>): void {
  registerDocuments(ipcMain, db.DATA_DIR);
  beforeProjectDeleted(({ id }) => {
    // Asked for now: once the project is gone, nothing says which folders were its.
    const folders = db.listProjectFolders(id).map((folder) => folder.path);
    return { clean: () => forgetOriginals(db.DATA_DIR, folders) };
  });
}
