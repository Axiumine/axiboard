// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The row of repositories on top of the Git tab, for the view on screen. The tab has one selection, remembered by the
// project: History, Pull Requests and Worktrees show several repositories, so theirs has checks; the other views show
// the primary. Worktrees lists the repositories its own way: one for all the folders of a repository, and those found
// inside a folder. Pure: no screen, no call.
import type { GitView } from '@/projects/tabs';
import { groupKey, groupSelection, toggleGroupSelection, type WorktreeRepository } from '@/worktrees/model';
import { chooseRepos, toggleRepoInSelection, type RepoRef, type RepoSelection, type RepoUi } from './repo-choice';

type Group = Pick<WorktreeRepository, 'id' | 'mainPath' | 'nested' | 'attachedFolders' | 'name'>;

export type RepoRow = {
  repos: readonly { path: string; label?: string }[];
  selection: RepoSelection;
  /** The selection after a tap on a repository's check; null for a view that shows one repository. */
  toggled: ((path: string) => RepoSelection) | null;
};

const SEVERAL: readonly GitView[] = ['history', 'worktrees', 'pulls'];

/** The worktrees' repositories where the other views have them; the ones the project does not list (inside a folder) last. */
function inProjectOrder<T extends Group>(groups: readonly T[], available: readonly string[]): T[] {
  const place = (group: T) => {
    const at = available.indexOf(groupKey(group));
    return at < 0 ? available.length : at;
  };
  return [...groups].sort((a, b) => place(a) - place(b));
}

function worktreesRow(groups: readonly Group[], available: readonly string[], { gitRepo, gitRepos }: RepoUi): RepoRow {
  const ordered = inProjectOrder(groups, available);
  const kept = { primary: gitRepo ?? null, paths: gitRepos ?? (gitRepo ? [gitRepo] : []) };
  const { keys } = groupSelection(ordered, kept);
  return {
    repos: ordered.map((group) => ({ path: groupKey(group), label: group.name })),
    selection: keys,
    toggled: (path) => {
      const group = ordered.find((item) => groupKey(item) === path);
      return group ? toggleGroupSelection(ordered, kept, group) : keys;
    },
  };
}

/**
 * The row of `view`. `groups` are the worktrees' repositories once they are read: until then their view has the row of
 * the others. Pull Requests shows, of the repositories chosen, those `onGithub`.
 */
export function repoRow({ view, repositories, groups, ui, onGithub }: { view: GitView; repositories: readonly RepoRef[]; groups: readonly Group[] | undefined; ui: RepoUi; onGithub: (path: string) => boolean }): RepoRow {
  const available = repositories.map((repo) => repo.path);
  if (view === 'worktrees' && groups) return worktreesRow(groups, available, ui);
  const chosen = chooseRepos(repositories, ui.gitRepos, ui.gitRepo);
  const selection = view === 'pulls' ? { ...chosen, paths: chosen.paths.filter((path) => path === chosen.primary || onGithub(path)) } : chosen;
  return { repos: repositories, selection, toggled: SEVERAL.includes(view) ? (path) => toggleRepoInSelection(selection, path, available) : null };
}
