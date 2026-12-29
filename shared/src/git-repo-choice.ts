// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which repository of a project the Git screens show, and how each is named.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { carryRepoSelection, normalizeRepoSelection, selectOnlyRepo, type RepoSelection } from './repo-selection';

/**
 * What the choice needs of a repository: its folder, whether it is a git repository (unknown: undefined), the label
 * the desktop gives it ("project" for the project folder, a repository of its own), and why the desktop could not
 * read it, when it could not.
 */
type RepoRef = { path: string; git?: boolean; label?: string; error?: string };

/** The folder's name, or the whole path when it has none. */
function folderName(path: string): string {
  return (path || '').split(/[\\/]/).filter(Boolean).pop() || path;
}

/** The repository's label, as on the desktop: the one the desktop gives it among `repos`, else the folder's name. */
function repoLabel(path: string, repos?: readonly RepoRef[] | null): string {
  return repos?.find((repo) => repo.path === path)?.label || folderName(path);
}

/**
 * The repositories History offers: the desktop leaves out those that are not git repositories, unless that would leave
 * none. Changes offers all of them.
 */
function historyRepos<T extends RepoRef>(repos: readonly T[]): T[] {
  const gits = repos.filter((repo) => repo.git !== false);
  return gits.length ? gits : [...repos];
}

/**
 * The repository to show: the one remembered if it is still among `repos`, else the first git repository the desktop
 * could read, else the first git one, else the first one (the desktop's Changes rule). Null when there is none.
 */
function chooseRepo<T extends RepoRef>(repos: readonly T[], saved: string | undefined): T | null {
  return repos.find((repo) => repo.path === saved) ?? repos.find((repo) => repo.git && !repo.error) ?? repos.find((repo) => repo.git) ?? repos.at(0) ?? null;
}

/**
 * The repositories History, Pull Requests and Worktrees show: the remembered selection made valid for `repos`
 * (unknown paths dropped, the project's order kept, the primary among them). Nothing remembered that is still there:
 * the one `chooseRepo` would show, alone.
 */
function chooseRepos(repos: readonly RepoRef[], gitRepos: readonly string[] | undefined, gitRepo: string | undefined): RepoSelection {
  const available = repos.map((repo) => repo.path);
  if (![...(gitRepos ?? []), gitRepo].some((path) => !!path && available.includes(path))) {
    const first = chooseRepo(repos, undefined);
    return first ? selectOnlyRepo(first.path) : { primary: null, paths: [] };
  }
  return normalizeRepoSelection(available, { primary: gitRepo ?? null, paths: gitRepos ? [...gitRepos] : [] });
}

/** What is remembered of the selection. */
type RepoUi = { gitRepo?: string; gitRepos?: string[] };

/** The state to remember for a selection: its primary is `gitRepo`, all of it `gitRepos`. */
function selectionPatch(selection: RepoSelection): RepoUi {
  return selection.primary ? { gitRepo: selection.primary, gitRepos: [...selection.paths] } : { gitRepos: [...selection.paths] };
}

/**
 * The state to remember when a view that works on one repository (Changes, Actions) takes `path`, or History opens it
 * from Changes: the multi selection stays when it already shows `path` (with it as primary), else `path` alone.
 */
function carryRepoPatch(ui: RepoUi, path: string): Required<RepoUi> {
  const carried = carryRepoSelection({ primary: ui.gitRepo ?? null, paths: ui.gitRepos ?? [] }, path);
  return { gitRepo: carried.primary ?? path, gitRepos: carried.paths };
}

/** The choice is only worth showing with something to choose (the desktop hides its picker for one repository). */
function showRepoChips(repos: readonly unknown[]): boolean {
  return repos.length > 1;
}

export type { RepoRef, RepoUi };

export { repoLabel, historyRepos, chooseRepo, chooseRepos, selectionPatch, carryRepoPatch, showRepoChips };
