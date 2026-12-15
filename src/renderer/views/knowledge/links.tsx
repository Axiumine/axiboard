// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab reached from the rest of the project page (legacy
// project-knowledge-links.js): a Code graph card on the Overview, the symbols of a
// file from the Files tab, and the impact of uncommitted work or of the commits since
// one from the Git tab (Changes, History) and the Worktrees view. Each entry is
// offered only for an attached folder, the unit of the tab.
import type { SubmitEvent } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import { isMounted, mountIsland, unmountIsland } from '../../app/mount';
import { pathBasename } from '../worktrees/worktrees-list';
import { KN_ICONS } from './icons';
import { KnIcon } from './components';
import { pageDeps } from './page-deps';
import { knCall, knFolder, knImpactState, knNumber, knRedraw, knSearchState, knState } from './state';
import type { KnProject, KnSearchData, KnStatus } from './state';

export function knIsAttached(project: KnProject | null | undefined, folderPath: string | null | undefined): boolean {
  return !!folderPath && (project?.folders || []).some(f => f.path === folderPath);
}

export function knProjectById(projectId: string): KnProject | null {
  return (pageDeps.findTreeProject(projectId) as KnProject | null | undefined) ?? null;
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

/** The Search view with a query typed on the Overview's card. */
export function knOpenSearch(project: KnProject, folder: string, query: string): void {
  const s = knState(project);
  const d: KnSearchData = knSearchState(s, folder);
  Object.assign(d, { kind: 'symbols', query, filePattern: '', namePattern: '', results: null, symbol: null, autorun: !!query.trim() });
  s.folder = folder;
  s.view = 'search';
  pageDeps.showProjectTab(project, 'knowledge');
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

// --- The Overview's card ---

interface SideCacheEntry {
  at: number;
  status: KnStatus | null;
}

export const knSideCache = new Map<string, SideCacheEntry>(); // projectId → { at, status }
export const KN_SIDE_TTL_MS = 30_000;

function SideCard({ project, status }: { project: KnProject; status: KnStatus | null }) {
  const rows = status?.folders || [];
  const onSubmit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const folder = knFolder(project, knState(project));
    if (folder) knOpenSearch(project, folder, e.currentTarget.querySelector('input')?.value ?? '');
  };
  return (
    <>
      <div className="ws-card-h">
        <span className="ws-card-title">Code graph</span><span className="ws-flex" />
        <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="open" onClick={() => { pageDeps.showProjectTab(project, 'knowledge'); }}>Open</button>
      </div>
      {rows.length ? rows.map(f => {
        const busy = f.job && KnowledgeModel.jobActive(f.job);
        const sum = f.indexed && f.index ? KnowledgeModel.indexSummary(f.index) : null;
        const meta = busy ? KnowledgeModel.jobText(f.job) : sum ? `${knNumber(sum.nodes)} nodes · ${KnowledgeModel.ago(sum.indexedAt)}` : 'not indexed';
        return (
          <div className="ws-frow" title={f.path} key={f.path}>
            <span className="ws-frow-icon"><KnIcon name="folder" size={13} /></span><span className="ws-frow-name">{pathBasename(f.path)}</span><span className="ws-card-meta ws-frow-detail">{meta}</span>
          </div>
        );
      }) : <div className="ws-card-text muted">No folders attached.</div>}
      {status
        ? <form className="kn-side-search" data-kn-form="" onSubmit={onSubmit}><input type="search" className="ws-input" placeholder="Find a function, a class, a route…" aria-label="Search the code graph" /></form>
        : <div className="ws-card-text muted">codebase-memory-mcp is not available.</div>}
    </>
  );
}

/**
 * The Code graph card on the project's Overview, for projects with the graph
 * on: each folder's graph and a search box. Nothing for the others, and
 * nothing that starts CBM until the setting says the graph is on.
 */
export async function knRenderSideCard(project: KnProject, el: HTMLElement | null | undefined): Promise<void> {
  if (!el || !window.api?.getKnowledgeSettings) return;
  const settings = await knCall<{ settings?: { enabled?: boolean } }>('getKnowledgeSettings', project.id);
  if (!settings?.settings?.enabled) {
    if (isMounted(el)) unmountIsland(el, { sync: true });
    el.hidden = true;
    el.replaceChildren();
    return;
  }
  let cached = knSideCache.get(project.id);
  if (!cached || Date.now() - cached.at > KN_SIDE_TTL_MS) {
    const status = await knCall<KnStatus>('getKnowledgeStatus', project.id);
    cached = { at: Date.now(), status: status?.error ? null : status };
    knSideCache.set(project.id, cached);
  }
  if (!el.isConnected) return;
  el.hidden = false;
  mountIsland(el, <SideCard project={project} status={cached.status} />, { sync: true });
}
