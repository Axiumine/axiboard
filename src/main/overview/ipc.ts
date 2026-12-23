// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a project's Overview asks of the main process (src/common/ipc/overview-api.d.ts). Every argument comes from a
// page or a phone and is checked here; a wrong one is answered with `{ error }`.
import type { ResetOverviewLayoutAnswer, SaveOverviewLayoutAnswer } from '../../../shared/src/remote/dto-overview';
import { isWhole } from '../../common/unknown-values';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { OverviewLayouts } from './layouts';

export interface OverviewIpcDeps {
  layouts: Pick<OverviewLayouts, 'get' | 'save' | 'reset'>;
  isProject: (projectId: string) => boolean;
  /** Tells every window and phone that a project's layout changed, or with null the common one. */
  layoutChanged: (projectId: string | null) => void;
}

const NO_PROJECT = { error: 'There is no such project.' };
const NO_REVISION = { error: 'A layout is saved from the revision it was read with.' };

export function registerOverview(ipcMain: Pick<IpcMainLike, 'handle'>, { guarded }: Pick<Wrappers, 'guarded'>, { layouts, isProject, layoutChanged }: OverviewIpcDeps): void {
  const isKnown = (projectId: unknown): projectId is string => typeof projectId === 'string' && isProject(projectId);

  ipcMain.handle('get-overview-layout', guarded((projectId: unknown) => (isKnown(projectId) ? layouts.get(projectId) : NO_PROJECT)));
  ipcMain.handle('save-overview-layout', guarded((projectId: unknown, layout: unknown, revision: unknown): SaveOverviewLayoutAnswer => {
    if (projectId !== null && !isKnown(projectId)) return NO_PROJECT;
    if (!isWhole(revision)) return NO_REVISION;
    const answer = layouts.save(projectId, layout, revision);
    if ('ok' in answer) layoutChanged(projectId);
    return answer;
  }));
  ipcMain.handle('reset-overview-layout', guarded((projectId: unknown): ResetOverviewLayoutAnswer => {
    if (!isKnown(projectId)) return NO_PROJECT;
    layouts.reset(projectId);
    layoutChanged(projectId);
    return { ok: true };
  }));
}
