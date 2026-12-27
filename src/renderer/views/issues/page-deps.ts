// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Issues view calls outside its own folder. Unlike the other Git views' page-deps it imports
// nothing: island.ts fills it when the page starts. The repository list, the Start menu and the sessions'
// badge live in modules that import the Git workspace, which imports this view: an import from here
// would close a cycle.
import type { ReactElement } from 'react';

export interface IssuesProject {
  id: string;
  [field: string]: unknown;
}

export interface IssuesRepository {
  path: string;
  git?: boolean;
  label?: string;
  colorKey?: string;
  [field: string]: unknown;
}

/** A session that started on an issue, as get-project-plan lists it. */
export interface IssueLink {
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at: string;
}

export interface IssuesPageDeps {
  repoPaths: (project: IssuesProject) => string[];
  loadRepositories: (project: IssuesProject, holder: { repositories: IssuesRepository[] | null }) => Promise<void>;
  savedRemote: (projectId: string, path: string) => string | null;
  saveRemote: (projectId: string, path: string, remote: string) => void;
  /** The todos' Start menu: one row per CLI and per track, the session filed under `item`. */
  startMenu: (project: IssuesProject, item: { itemText: string; prompt: string }, anchor: Element) => void;
  openHere: (url: string, title: string) => void;
  Badge: (props: Readonly<{ links: IssueLink[]; itemText: string }>) => ReactElement | null;
}

const absent = (): never => {
  throw new Error('The Issues view is not set up');
};

export const pageDeps: IssuesPageDeps = {
  repoPaths: absent,
  loadRepositories: absent,
  savedRemote: absent,
  saveRemote: absent,
  startMenu: absent,
  openHere: absent,
  Badge: () => null,
};
