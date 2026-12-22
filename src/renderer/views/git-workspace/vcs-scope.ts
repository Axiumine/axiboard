// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Mercurial tab draws the Git tab's views with the project scoped to Mercurial (shared/src/vcs-id.ts).
// These are what the views' page helpers answer through, so a view does not know which of the two it draws:
// to it its own tab is always 'git'.
import { hgProjectId, splitVcsId } from '../../../../shared/src/vcs-id';

interface Scoped {
  id?: string;
}

/** The project as the rest of the app knows it: with its own id. */
export function plainProject<P extends Scoped>(project: P): P {
  const { vcs, projectId } = splitVcsId(project.id);
  return vcs === 'hg' ? { ...project, id: projectId } : project;
}

/** The project as the views of `tab` take it: the Mercurial tab's carries the scoped id. */
export function projectForTab<P extends Scoped>(project: P, tab: string): P {
  if (tab !== 'hg' || project.id === undefined) return project;
  return { ...project, id: hgProjectId(project.id) };
}

/** The project on screen, as its views take it. */
export function projectOnScreen<P extends Scoped>(project: P | null | undefined, tabOf: (project: P) => string): P | null | undefined {
  if (!project) return project;
  const shown = projectForTab(project, tabOf(project));
  // What the stylesheet reads to leave out what Mercurial has no answer to (legacy/git-graph.css).
  document.documentElement.dataset['vcs'] = splitVcsId(shown.id).vcs;
  return shown;
}

/** The tab a view sees: 'git' while its own of the two is on screen. */
export function viewsTab<P extends Scoped>(project: P, tabOf: (project: P) => string): string {
  const tab = tabOf(plainProject(project));
  if (tab === splitVcsId(project.id).vcs) return 'git';
  return tab === 'git' || tab === 'hg' ? 'other' : tab;
}

/** The tab to open when a view asks for 'git': its own of the two. */
export function tabOfView(project: Scoped, tab: string): string {
  return tab === 'git' ? splitVcsId(project.id).vcs : tab;
}
