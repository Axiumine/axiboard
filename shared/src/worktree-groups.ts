// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which repositories the Worktrees tab shows. The Git tab remembers its selection as attached folder paths (the same
// for History, Pull Requests and Worktrees). A repository here is a group of worktrees, found through one or more
// attached folders, so its choice stands for those folders: ticking it ticks the first of them, and it counts as
// selected while any of them is.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { WorktreeRepository } from './remote/dto-git';
import { toggleRepoInSelection, type RepoSelection } from './repo-selection';
import { textOf } from './text-of';

type Group = Pick<WorktreeRepository, 'id' | 'mainPath' | 'nested' | 'attachedFolders'>;

/** The path a repository's choice is known by in the folder selection: its first attached folder, or its id when it was found inside one (nested). */
function groupKey(repo: Group): string {
  if (repo.nested) return repo.id;
  // A desktop that does not say which folders lead here: the repository's own folder.
  return repo.attachedFolders?.[0] ?? repo.mainPath;
}

/** Every path of the folder selection that stands for the repository. */
function groupPaths(repo: Group): string[] {
  return [...new Set([groupKey(repo), repo.id, ...(repo.attachedFolders ?? [])])];
}

/** Whether the selection (folder paths) shows the repository. */
function groupSelected(repo: Group, paths: readonly string[]): boolean {
  const own = groupPaths(repo);
  return paths.some((path) => own.includes(path));
}

/** The repositories the selection shows, in their order; when it names none of them, the first one. */
function selectedGroups<T extends Group>(repos: readonly T[], paths: readonly string[]): T[] {
  const shown = repos.filter((repo) => groupSelected(repo, paths));
  return shown.length ? shown : repos.slice(0, 1);
}

/** The selection as one key per shown repository, its primary among them (the first when the primary is not shown). */
function groupSelection<T extends Group>(repos: readonly T[], selection: RepoSelection): { shown: T[]; keys: RepoSelection } {
  const shown = selectedGroups(repos, selection.paths);
  const paths = shown.map(groupKey);
  const primary = shown.find((repo) => !!selection.primary && groupPaths(repo).includes(selection.primary));
  return { shown, keys: { primary: primary ? groupKey(primary) : (paths[0] ?? null), paths } };
}

/**
 * The selection with the repository added, or taken away (all the folders that stand for it); the last one shown
 * stays. `repos` is every repository, for the order.
 */
function toggleGroupSelection<T extends Group>(repos: readonly T[], selection: RepoSelection, repo: T): RepoSelection {
  const { shown, keys } = groupSelection(repos, selection);
  if (!shown.includes(repo)) return toggleRepoInSelection(keys, groupKey(repo), repos.map(groupKey));
  if (shown.length <= 1) return keys;
  const paths = keys.paths.filter((path) => path !== groupKey(repo));
  return { primary: keys.primary && paths.includes(keys.primary) ? keys.primary : textOf(paths[0]), paths };
}

export { groupKey, groupSelected, selectedGroups, groupSelection, toggleGroupSelection };
