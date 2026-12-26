// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the GitLab channels share: the check of a folder against the project, and the remote a caller may name.
import { fieldsIn } from '../../common/unknown-values';

export interface GitlabDeps {
  projects: { requireGitFolder(id: unknown, folderPath: string): { path: string } };
}

/** The remote a caller names, when it is a plain name; never something that reads as an option. */
export function remoteOf(opts: unknown): string | null {
  const { remote } = fieldsIn(opts);
  return typeof remote === 'string' && remote && !remote.startsWith('-') && remote.length <= 200 ? remote : null;
}

/** The folder a channel works in: the one a caller names, once the project has said it is one of its own. */
export function folderChecker(get: () => GitlabDeps): (id: unknown, folderPath: unknown) => string {
  return (id, folderPath) => get().projects.requireGitFolder(id, typeof folderPath === 'string' ? folderPath : '').path;
}
