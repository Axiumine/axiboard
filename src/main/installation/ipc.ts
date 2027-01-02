// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the settings and a paired phone ask of the check of the installation (service.ts), and the log's file, which only
// the computer shows in its folder (a phone reads the log in pieces: log-piece.ts). Of the pages, only the app's own may ask.
import { isAppPage, type PageEvent } from '../ipc/app-page';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { Installation } from './service';

export interface InstallationIpcDeps {
  installation: Pick<Installation, 'parts' | 'check'>;
  /** Shows the log's file in the system's file manager. */
  showLog: () => void;
}

const NO_PART = { error: 'There is no such part.' };
const NOT_OURS = { error: 'Only a page of Axiboard may ask this.' };

/** A page of the app, or no page at all: a phone, whose list of what it may call is remote-installation.ts. */
const isOurs = (event: PageEvent | null): boolean => event === null || isAppPage(event);

export function registerInstallation(ipcMain: IpcMainLike, { guardedEvent }: Pick<Wrappers, 'guardedEvent'>, { installation, showLog }: InstallationIpcDeps): void {
  ipcMain.handle(
    'get-installation-parts',
    guardedEvent((event: PageEvent | null) => (isOurs(event) ? installation.parts() : NOT_OURS)),
  );
  ipcMain.handle(
    'check-installation-part',
    guardedEvent((event: PageEvent | null, id: unknown) => (isOurs(event) ? (installation.check(id) ?? NO_PART) : NOT_OURS)),
  );
  ipcMain.handle(
    'show-log',
    guardedEvent((event: PageEvent | null) => {
      if (!isAppPage(event)) return NOT_OURS;
      showLog();
      return undefined;
    }),
  );
}
