// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab's Issues view: its list, an issue, what the sidebar and the filters pick from, the issue templates
// and every change (src/main/gitlab/issues*.ts). Each handler first checks, through the project, that the folder is one
// attached to it; the remote a caller names is passed on only when it is a plain name.

import * as detail from '../gitlab/issues-detail';
import * as edits from '../gitlab/issues-edits';
import * as pick from '../gitlab/issues-pick';
import * as issues from '../gitlab/issues';
import { folderChecker, remoteOf } from './gitlab-common';
import type { GitlabDeps } from './gitlab-common';
import type { IpcMainLike, Wrappers } from './handler-types';

/** What a view sent with its call: an object, never a list or nothing. */
const optionsOf = (opts: unknown): Record<string, unknown> => (typeof opts === 'object' && opts !== null && !Array.isArray(opts) ? opts as Record<string, unknown> : {});

type Options = { remote: string | null; [key: string]: unknown };

export function registerIssues(ipcMain: IpcMainLike, wrappers: Pick<Wrappers, 'guarded'>, get: () => GitlabDeps): void {
  const folderOf = folderChecker(get);
  const handler = (call: (dir: string, options: Options) => unknown) => wrappers.guarded((id: unknown, folderPath: unknown, opts: unknown) => call(folderOf(id, folderPath), { ...optionsOf(opts), remote: remoteOf(opts) }));
  ipcMain.handle('get-gitlab-issues', handler(issues.list));
  ipcMain.handle('get-gitlab-issue', handler(detail.detail));
  ipcMain.handle('get-gitlab-issue-candidates', handler(pick.candidates));
  ipcMain.handle('get-gitlab-issue-templates', handler(pick.templates));
  ipcMain.handle('edit-gitlab-issue', handler(edits.edit));
}
