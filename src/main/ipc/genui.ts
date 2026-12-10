// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The interfaces agents showed with show_ui (window.api.getGenUi): a window opens one by the id
// in `axiboard-ui://<id>`. The record, or null when the id is not one or no longer there.

import type { IpcMainLike } from './handler-types';
import type { GenUiRecord } from '../../common/genui-types';

export interface GenUiDeps {
  get(id: unknown): GenUiRecord | null;
  /** Deletes the old records (genui-store.ts prune, which never throws). */
  prune?(): number;
}

/** Registers the handler, and prunes the records once: the app registers its handlers as it starts. */
export function register(ipcMain: IpcMainLike, deps: GenUiDeps): void {
  deps.prune?.();
  ipcMain.handle('get-gen-ui', (_event: unknown, id: unknown) => deps.get(id));
}
