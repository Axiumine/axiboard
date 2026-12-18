// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab's channels, through the GitLab CLI (src/main/gitlab/). Every handler first checks, through
// projects.requireGitFolder, that the folder is one attached to the project, and runs glab outside it.

import { projectStatus } from '../gitlab/status';
import type { IpcMainLike, Wrappers } from './handler-types';

export interface GitlabDeps {
  projects: { requireGitFolder(id: unknown, folderPath: string): { path: string } };
}

/** The remote a caller names, when it is a plain name; never something that reads as an option. */
export function remoteOf(opts: unknown): string | null {
  const remote = (opts as { remote?: unknown } | null | undefined)?.remote;
  return typeof remote === 'string' && remote && !remote.startsWith('-') && remote.length <= 200 ? remote : null;
}

export function register(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, get: () => GitlabDeps): void {
  const folderOf = (id: unknown, folderPath: unknown): string => get().projects.requireGitFolder(id, typeof folderPath === 'string' ? folderPath : '').path;
  // What the tab can show of a folder: glab, the project, the sign-in (status.ts).
  ipcMain.handle('get-gitlab-status', guarded((id: unknown, folderPath: unknown, opts: unknown) => projectStatus(folderOf(id, folderPath), remoteOf(opts))));
}
