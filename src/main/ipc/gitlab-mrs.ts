// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Merge Requests view's channels (src/main/gitlab/merge-request*.ts): the list, one part of a merge request's page,
// what the pickers choose from, and every change. Each handler first checks, through the folder checker, that the folder is
// one attached to the project; the remote a caller names passes only when it is a plain name.

import { qualityHooks } from '../agents/quality/hooks';
import { candidates } from '../gitlab/merge-request-candidates';
import { detail } from '../gitlab/merge-request-detail';
import { edit } from '../gitlab/merge-request-edits';
import { list } from '../gitlab/merge-requests';
import { remoteOf } from './gitlab-common';
import type { IpcMainLike, Wrappers } from './handler-types';
import { isList, isObject } from '../../common/unknown-values';

/** What a caller sent as its options, with the remote it may name. */
function optionsOf(opts: unknown): Record<string, unknown> & { remote: string | null } {
  const given = isObject(opts) && !isList(opts) ? opts : {};
  return { ...given, remote: remoteOf(opts) };
}

export function registerMergeRequests(ipcMain: IpcMainLike, wrappers: Pick<Wrappers, 'guarded'>, folderOf: (id: unknown, folderPath: unknown) => string): void {
  const { guarded } = wrappers;
  ipcMain.handle(
    'get-gitlab-merge-requests',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => list(folderOf(id, folderPath), optionsOf(opts))),
  );
  ipcMain.handle(
    'get-gitlab-merge-request',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => detail(folderOf(id, folderPath), optionsOf(opts))),
  );
  ipcMain.handle(
    'get-gitlab-merge-request-candidates',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => candidates(folderOf(id, folderPath), optionsOf(opts))),
  );
  ipcMain.handle(
    'edit-gitlab-merge-request',
    guarded(async (id: unknown, folderPath: unknown, params: unknown) => {
      const folder = folderOf(id, folderPath);
      const change = optionsOf(params);
      // A review the project asks before landing (agents/quality/landing.ts).
      const unreviewed = change.kind === 'merge' ? await qualityHooks.landingRefusal({ projectId: String(id), folder, commit: typeof change.sha === 'string' ? change.sha : '' }) : null;
      return unreviewed ? { error: unreviewed } : edit(folder, change);
    }),
  );
}
