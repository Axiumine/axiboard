// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What GitLab's views call outside its own folder. Like the Issues view's it imports nothing: island.ts fills it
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
export interface GitlabLink {
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at: string;
}

export interface GitlabPageDeps {
  repoPaths: (project: GitlabProject) => string[];
  loadRepositories: (project: GitlabProject, holder: { repositories: GitlabRepository[] | null }) => Promise<void>;
  /** The sessions' badge and the Start menu come with the views that use them. */
  openHere: (url: string, title: string) => void;
  Badge: (props: Readonly<{ text: string }>) => ReactElement | null;
  /** The todos' Start menu: one row per CLI and per track, the session filed under `item` in the plan file `kind`. */
  startMenu: (project: GitlabProject, kind: string, item: { itemText: string; prompt: string }, anchor: Element) => void;
  /** The "N sessions" badge of the item `text` filed under `kind`. */
  SessionBadge: (props: Readonly<{ links: GitlabLink[]; kind: string; text: string }>) => ReactElement | null;
  /** The lines of a diff as HTML, the code in the editors' colours (the Git workspace's, which imports this tab's page). */
  gitDiffLines: (diff: string, options: { filename: string }) => string;
}

const absent = (): never => {
  throw new Error('The GitLab views are not set up');
};

/** A diff as it is, safe to put in a page: what shows until the page has set up its own. */
const plainDiff = (diff: string): string => diff.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export const pageDeps: GitlabPageDeps = {
  repoPaths: absent,
  loadRepositories: absent,
  openHere: absent,
  Badge: () => null,
  startMenu: absent,
  SessionBadge: () => null,
  gitDiffLines: plainDiff,
};
