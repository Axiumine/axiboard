// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notice that Claude runs in Bypass mode (views/bypass-notice). A new install used to start with that mode saved as if
// the user had chosen it, and nothing in the database tells who did: each install that has it is told, until the user
// answers. It never writes the mode. Who has another one, or chooses this one later, is told nothing.
import { fieldsOf } from '../common/unknown-values';
import { isAppPage, type PageEvent } from './ipc/app-page';
import type { IpcMainLike, Wrappers } from './ipc/handler-types';

/** The setting: 'done' once the user answered, or once the mode was seen to be another; a new database has it from the start (db-schema.ts). */
const KEY = 'bypassNotice';

export interface BypassNoticeDeps {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
}

function isDue({ getSetting, setSetting }: BypassNoticeDeps): boolean {
  if (getSetting(KEY) === 'done') return false;
  // The bypass of a folder is a choice: only the one of the whole app was ever given.
  if (fieldsOf(getSetting('global')).permissionMode === 'bypassPermissions') return true;
  setSetting(KEY, 'done');
  return false;
}

/**
 * The same two for Axiboard Server, whose interface is no page of a window: the handlers below refuse it.
 * @public Axiboard Server asks (server/src/engine/desktop.cjs), by a path knip does not follow.
 */
export function bypassNoticeOf(deps: BypassNoticeDeps): { isDue: () => boolean; keep: () => void } {
  return {
    isDue: () => isDue(deps),
    keep: () => {
      deps.setSetting(KEY, 'done');
    },
  };
}

export function registerBypassNotice(ipcMain: IpcMainLike, { guardedEvent }: Pick<Wrappers, 'guardedEvent'>, deps: BypassNoticeDeps): void {
  ipcMain.handle(
    'get-bypass-notice',
    guardedEvent((event: PageEvent | null) => isAppPage(event) && isDue(deps)),
  );
  ipcMain.handle(
    'end-bypass-notice',
    guardedEvent((event: PageEvent | null) => {
      if (isAppPage(event)) deps.setSetting(KEY, 'done');
    }),
  );
}
