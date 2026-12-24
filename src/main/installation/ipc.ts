// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the settings and a paired phone ask of the check of the installation (service.ts), and the log, which only the
// computer opens.
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { Installation } from './service';

export interface InstallationIpcDeps {
  installation: Pick<Installation, 'parts' | 'check'>;
  /** Shows the log's file in the system's file manager. */
  showLog: () => void;
}

const NO_PART = { error: 'There is no such part.' };

export function registerInstallation(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, { installation, showLog }: InstallationIpcDeps): void {
  ipcMain.handle('get-installation-parts', guarded(() => installation.parts()));
  ipcMain.handle('check-installation-part', guarded((id: unknown) => installation.check(id) ?? NO_PART));
  ipcMain.handle('show-log', guarded(() => { showLog(); }));
}
