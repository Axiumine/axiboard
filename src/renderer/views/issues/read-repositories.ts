// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories a Git view (the issues, GitLab's views) lists: read when it comes on screen, and again when the
// project's folders are not the ones that were read.

/** What a view calls to know the project's folders and to read its repositories (its page-deps). */
interface RepositorySource<Project, Repository> {
  repoPaths: (project: Project) => string[];
  loadRepositories: (project: Project, holder: { repositories: Repository[] | null }) => Promise<void>;
}

const sameSet = (a: string[], b: string[]): boolean => a.length === b.length && a.every((path) => b.includes(path));

/** Read the project's repositories into `state`, unless the ones already there are those of its folders. */
export async function readRepositories<Project, Repository extends { path: string }>(source: RepositorySource<Project, Repository>, project: Project, state: { repositories: Repository[] | null }): Promise<void> {
  const known = state.repositories;
  if (
    !known ||
    !sameSet(
      known.map((repo) => repo.path),
      source.repoPaths(project),
    )
  ) {
    await source.loadRepositories(project, state);
  }
}
