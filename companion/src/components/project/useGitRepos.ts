// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo } from 'react';

import { useGitInfo } from '@/git/info-query';
import { chooseRepos, historyRepos, type RepoRef, type RepoSelection } from '@/git/repo-choice';
import { vcsOf } from '@/git/vcs';
import type { Project } from '@/projects/model';
import { useProjectUi } from '@/projects/ui-store';

/**
 * The repositories of a project's Git tab (what the desktop answered, or the project's folders until it comes) and the
 * ones the project remembers as shown: one selection for every view, as on the desktop. `selection.paths` keeps its
 * identity while the same repositories are shown, so queries and effects keyed on it stay put.
 *
 * The Mercurial tab's (a project id scoped to Mercurial) has only what the desktop answered: an attached folder may
 * not be a Mercurial repository. `loading`: that answer is on its way.
 */
export function useGitRepos(project: Project) {
  const [gitRepo, patchUi] = useProjectUi(project.id, (ui) => ui.gitRepo);
  const [gitRepos] = useProjectUi(project.id, (ui) => ui.gitRepos);
  // Every view of the tab reads them: use what is cached.
  const info = useGitInfo(project.id, false);
  const known = info.data?.repositories;
  const hg = vcsOf(project.id) === 'hg';
  const repositories = useMemo(() => historyRepos(known ?? (hg ? [] : project.folders.map((folder): RepoRef => ({ path: folder.path })))), [known, hg, project.folders]);
  const fresh = chooseRepos(repositories, gitRepos, gitRepo);
  const key = `${fresh.primary ?? ''}\n${fresh.paths.join('\n')}`;
  // The same repositories in the same order are the same selection, whatever array they came in.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const selection: RepoSelection = useMemo(() => fresh, [key]);
  const ui = useMemo(() => ({ gitRepo, gitRepos }), [gitRepo, gitRepos]);
  return { repositories, selection, ui, patchUi, loading: info.isLoading };
}
