// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab reached from the rest of the project page (legacy
// project-knowledge-links.js): the symbols of a file from the Files tab, and the
// impact of uncommitted work or of the commits since one from the Git tab (Changes,
// History) and the Worktrees view. Each entry is offered only for an attached folder,
// the unit of the tab.
import { KN_ICONS } from './icons';
import { pageDeps } from './page-deps';
import { knImpactState, knRedraw, knSearchState, knState } from './state';
import type { KnProject } from './state';

export function knIsAttached(project: KnProject | null | undefined, folderPath: string | null | undefined): boolean {
  return !!folderPath && (project?.folders || []).some(f => f.path === folderPath);
}

export function knProjectById(projectId: string): KnProject | null {
  return pageDeps.findTreeProject(projectId) ?? null;
}

function showKnowledgeTab(project: KnProject): void {
  if (pageDeps.projectTab(project) !== 'knowledge') pageDeps.showProjectTab(project, 'knowledge');
  else knRedraw(project);
}

/** The Impact view on a folder, run right away: uncommitted work, a branch against its base, or since a ref. */
export function knOpenImpact(project: KnProject, folder: string, against = 'uncommitted', ref = ''): void {
  if (!knIsAttached(project, folder)) return;
  const s = knState(project);
  const d = knImpactState(s, folder);
  Object.assign(d, { against, ref: ref || '', scope: 'impact', result: null, error: null, autorun: true });
  s.folder = folder;
  s.view = 'impact';
  showKnowledgeTab(project);
}

/** The symbols a file defines, in the Search view. */
export function knOpenFileSymbols(project: KnProject, folder: string, rel: string): void {
  if (!knIsAttached(project, folder) || !rel) return;
  const s = knState(project);
  const d = knSearchState(s, folder);
  Object.assign(d, { kind: 'symbols', query: '', label: '', meaning: false, namePattern: '', filePattern: rel, results: null, symbol: null, autorun: true });
  s.folder = folder;
  s.view = 'search';
  showKnowledgeTab(project);
}

/** The Git tab's Impact button, as markup. */
export function knImpactButtonHtml(): string {
  // Not a .git-view-btn: the Changes view gives every one of those the list/tree toggle.
  return `<button type="button" class="kn-git-impact" data-kn-act="git-impact" title="What these changes touch and what depends on them (Node Knowledge)">${KN_ICONS.search(11)}<span>Impact</span></button>`;
}

interface KnMenuContext {
  projectId: string;
  folderPath: string;
}

export interface KnMenuItem {
  id: string;
  label: string;
  onClick: () => void;
}

/** Items for the History's menus: the impact of the uncommitted changes, or of the commits since one. */
export function knGitMenuItems(ctx: KnMenuContext, kind: string, commit?: { hash?: string } | null): KnMenuItem[] {
  const project = knProjectById(ctx.projectId);
  if (!project || !knIsAttached(project, ctx.folderPath)) return [];
  if (kind === 'uncommitted') return [{ id: 'knowledgeImpact', label: 'Impact of the uncommitted changes', onClick: () => knOpenImpact(project, ctx.folderPath, 'uncommitted') }];
  if (kind === 'commit' && commit?.hash) return [{ id: 'knowledgeImpact', label: 'Impact of the changes since this Commit', onClick: () => knOpenImpact(project, ctx.folderPath, 'since', commit.hash) }];
  return [];
}
