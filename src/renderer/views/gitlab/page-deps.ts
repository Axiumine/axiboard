// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the GitLab tab calls outside its own folder. Like the Issues view's it imports nothing: island.ts fills it
// when the page starts, because the repository list lives in modules that import the Git workspace.
import type { ReactElement } from 'react';

export interface GitlabProject {
  id: string;
  [field: string]: unknown;
}

export interface GitlabRepository {
  path: string;
  git?: boolean;
  label?: string;
  colorKey?: string;
  [field: string]: unknown;
}

export interface GitlabPageDeps {
  repoPaths: (project: GitlabProject) => string[];
  loadRepositories: (project: GitlabProject, holder: { repositories: GitlabRepository[] | null }) => Promise<void>;
  /** The sessions' badge and the Start menu come with the views that use them. */
  openHere: (url: string, title: string) => void;
  Badge: (props: Readonly<{ text: string }>) => ReactElement | null;
}

const absent = (): never => { throw new Error('The GitLab tab is not set up'); };

export const pageDeps: GitlabPageDeps = {
  repoPaths: absent,
  loadRepositories: absent,
  openHere: absent,
  Badge: () => null,
};
