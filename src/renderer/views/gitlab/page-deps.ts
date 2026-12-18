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

/** A session that started on an item of the tab, as get-project-plan lists it. */
export interface PlanLink {
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at: string;
}

export interface GitlabPageDeps {
  repoPaths: (project: GitlabProject) => string[];
  loadRepositories: (project: GitlabProject, holder: { repositories: GitlabRepository[] | null }) => Promise<void>;
  /** The Start menu of an item: one row per CLI and per track, the session filed under `kind` and the item's text. */
  startMenu: (project: GitlabProject, kind: string, item: { itemText: string; prompt: string }, anchor: Element) => void;
  openHere: (url: string, title: string) => void;
  /** The "N sessions" badge of an item. */
  Badge: (props: Readonly<{ links: PlanLink[]; kind: string; itemText: string }>) => ReactElement | null;
}

const absent = (): never => { throw new Error('The GitLab tab is not set up'); };

export const pageDeps: GitlabPageDeps = {
  repoPaths: absent,
  loadRepositories: absent,
  startMenu: absent,
  openHere: absent,
  Badge: () => null,
};
