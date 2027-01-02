// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs › Other CLIs: reading, saving and removing one. For the computer's windows only: what is saved is a
// command this computer runs, so a paired phone is given none of these channels (remote-api.ts).

import type { SavedAnswer, SavedCli } from '../../common/other-clis';
import type { IpcMainLike } from './handler-types';

export interface OtherClisIpcDeps {
  clis: {
    list(): SavedCli[];
    save(id: unknown, asked: unknown): SavedAnswer;
    remove(id: unknown): void;
  };
  /** Tells every window that the list changed. */
  changed: () => void;
}

export function registerOtherClis(ipcMain: Pick<IpcMainLike, 'handle'>, { clis, changed }: OtherClisIpcDeps): void {
  ipcMain.handle('get-other-clis', () => clis.list());
  ipcMain.handle('save-other-cli', (_event: unknown, id: unknown, asked: unknown) => {
    const answer = clis.save(id, asked);
    if (!('error' in answer)) changed();
    return answer;
  });
  ipcMain.handle('remove-other-cli', (_event: unknown, id: unknown) => {
    clis.remove(id);
    changed();
  });
}
