// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab's channels, through the GitLab CLI (src/main/gitlab/). Every handler first checks, through
// projects.requireGitFolder, that the folder is one attached to the project, and runs glab outside it. The views'
// own channels are in gitlab-mrs.ts, gitlab-issues.ts and gitlab-pipelines.ts.

import { projectStatus } from '../gitlab/status';
import { folderChecker, remoteOf } from './gitlab-common';
import { registerIssues } from './gitlab-issues';
import { registerMergeRequests } from './gitlab-mrs';
import { register as registerPipelines } from './gitlab-pipelines';
import type { PipelinesDeps } from './gitlab-pipelines';
import type { IpcMainLike, Wrappers } from './handler-types';

export { remoteOf };

export function register(ipcMain: IpcMainLike, wrappers: Pick<Wrappers, 'guarded' | 'guardedEvent'>, get: () => PipelinesDeps): void {
  const folderOf = folderChecker(get);
  // What the tab can show of a folder: glab, the project, the sign-in (status.ts).
  ipcMain.handle('get-gitlab-status', wrappers.guarded((id: unknown, folderPath: unknown, opts: unknown) => projectStatus(folderOf(id, folderPath), remoteOf(opts))));
  // The merge requests' channels (gitlab-mrs.ts).
  registerMergeRequests(ipcMain, wrappers, folderOf);

  // The issues' channels (gitlab-issues.ts) are registered here, with their view.
  registerIssues(ipcMain, wrappers, get);

  // The pipelines' channels (gitlab-pipelines.ts), with the downloads' dialogs.
  registerPipelines(ipcMain, wrappers, get);
}
