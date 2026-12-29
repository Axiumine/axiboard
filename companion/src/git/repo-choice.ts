// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which repository the Git tab's Changes and History views show (shared/src/git-repo-choice.ts), and its colour.

import { paint } from '@/app-theme/active';
import { repoColorMap } from '@axiboard/shared/repo-colors';

export { carryRepoPatch, chooseRepo, chooseRepos, historyRepos, repoLabel, selectionPatch, showRepoChips, type RepoRef, type RepoUi } from '@axiboard/shared/git-repo-choice';
export { carryRepoSelection, isMultiRepo, normalizeRepoSelection, selectOnlyRepo, toggleRepoInSelection, type RepoSelection } from '@axiboard/shared/repo-selection';

/**
 * The color of each repository of a project, in the app theme's terms, from the desktop's: repoColorMap over
 * the attached folders in their order, then the project folder and any `extra`
 * path (a repository found inside a folder), so a color never depends on what
 * is shown and matches the desktop's.
 */
export function repoColors(project: { root?: string; folders?: readonly { path: string }[] }, extra: readonly string[] = []): Record<string, string> {
  const paths: string[] = [];
  for (const path of [...(project.folders ?? []).map((folder) => folder.path), project.root ?? '', ...extra]) {
    if (path && !paths.includes(path)) paths.push(path);
  }
  return Object.fromEntries(Object.entries(repoColorMap(paths)).map(([path, color]) => [path, paint(color)]));
}
