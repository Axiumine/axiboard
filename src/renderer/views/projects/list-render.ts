// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's project list: renderProjectList works out what it shows (the toolbar, the Starred,
// Active, Snoozed and Done sections, the No project row, the matches of a search) and renders it as
// one live React tree in the list's container (ProjectList.tsx), synchronously: the callers read
// the rows right after. The tree is keyed by the elements' ids, so a render keeps the live rows, a
// focused button and an open drawer; the drawers are refreshed after it (drawers-render.ts).
import { present } from '../../../common/present';
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { RawColors } from '../../theme/react';
import { projectDrawerOpen, otherSessionsOpen, sessionsWithoutProject } from './drawers-model';
import { loadProjectCounts, refreshProjectDrawers } from './drawers-render';
import { E } from './list-env';
import { projectListGroups, projectRowData, projectSortTime } from './list-rows';
import type { RowData } from './list-rows';
import { resetOrderRowMarks } from './order-row';
import { ProjectList, SearchSessionRow } from './ProjectList';
import type { ListEntry, ListModel } from './ProjectList';
import type { PProject, PSession } from './types';

const models = new WeakMap<Element, ListModel>();

/** The model of the list in `container` (the list's container by default), if it was rendered. */
export function listModel(container: Element | null = E.projectsContent): ListModel | undefined {
  return container ? models.get(container) : undefined;
}

/** Renders `model` in `container` before returning. */
export function commitList(container: Element, model: ListModel): void {
  models.set(container, model);
  mountIsland(container, createElement(ProjectList, { model: { ...model } }), { sync: true });
}

/** Renders the model of the list again (after a change of its rows or drawers). */
export function commitListModel(): void {
  const container = E.projectsContent;
  const model = listModel(container);
  if (container && model) commitList(container, model);
}

let batchDepth = 0;
let batchDirty = false;

/** Runs `fn`, rendering the list once at the end for all the row updates it made (updateListRow). */
export function batchListUpdates<T>(fn: () => T): T {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (!batchDepth && batchDirty) {
      batchDirty = false;
      commitListModel();
    }
  }
}

/** Changes what one row of the rendered list shows; false when the list has no such row. */
export function updateListRow(projectId: string, change: (data: RowData) => Partial<RowData>): boolean {
  const model = listModel();
  const data = model?.rows.get(projectId);
  if (!model || !data) return false;
  model.rows.set(projectId, { ...data, ...change(data) });
  if (batchDepth) batchDirty = true;
  else commitListModel();
  return true;
}

/** The project id of `row` when it is a row of the rendered list (not one built on its own). */
export function liveRowId(row: Element | null | undefined): string | null {
  const container = E.projectsContent;
  const id = row?.getAttribute('data-project-id');
  if (!row || !id || !container || !container.contains(row) || row.id !== 'proj-' + id) return null;
  return listModel(container)?.rows.has(id) ? id : null;
}

/**
 * An element rendered on its own, outside the list (the builders other scripts call). With
 * `rawColors`, in the app's own colours: what AppTheme.paint() paints before it goes on the page.
 */
export function renderDetached(element: ReactElement, { rawColors = false }: { rawColors?: boolean } = {}): HTMLElement {
  const host = document.createElement('div');
  mountIsland(host, rawColors ? createElement(RawColors, null, element) : element, { sync: true });
  const node = present(host.querySelector<HTMLElement>(':scope > *'), 'rendered element');
  unmountIsland(host, { sync: true });
  return node;
}

/** While searching: the projects found, each with the sessions listed under it; else null. */
function searchFound(projects: PProject[]): Map<string, PSession[]> | null {
  // A chevron click only overrides the search's own choice while it runs.
  if (E.searchMatchIds === null) E.projectsUi.searchDrawerOverride.clear();
  if (E.searchMatchIds === null) return null;
  const results = E.projectSearchResults(projects, {
    query: E.searchInput.value || '',
    matchIds: E.searchMatchIds,
    excludedProjects: E.searchExcluded.projects,
    excludedSessions: E.searchExcluded.sessions,
    sessionsOf: E.projectSessionsAll,
    isRunning: E.isSessionRunning,
  });
  return new Map(results.map((r): [string, PSession[]] => [r.project.id, r.sessions]));
}

/** The list as it is being worked out: its model, the search's matches and the sessions it shows. */
interface Draft {
  readonly model: ListModel;
  readonly found: Map<string, PSession[]> | null;
  /** What the search shows, for the bar's count and Stop: only rendered rows. */
  readonly shown: PSession[];
}

// A row, then its drawer when open, then (while searching) the sessions found in it. The drawer
// keeps the content of its last refresh until refreshProjectDrawers fills it.
function appendProject({ model, found, shown }: Draft, project: PProject, { ordered = false } = {}): void {
  const { entries } = model;
  // The Starred section is ordered by dragging its rows, outside a search (which shows only some).
  model.rows.set(project.id, projectRowData(project, { ordered: ordered && !found }));
  entries.push({ kind: 'row', id: project.id });
  if (projectDrawerOpen(project)) entries.push({ kind: 'drawer', id: project.id });
  if (!found) return;
  for (const session of present(found.get(project.id), 'matches')) {
    const key = `proj-search-${project.id}-${session.sessionId}`;
    model.searchRows.set(key, createElement(SearchSessionRow, { key, project, session }));
    entries.push({ kind: 'search', key });
    shown.push(session);
  }
}

/** A section that always shows its projects (nothing when it has none). */
function appendOpenSection(draft: Draft, { id, text, ordered = false }: { id: string; text: string; ordered?: boolean }, projects: PProject[]): void {
  if (!projects.length) return;
  draft.model.entries.push({ kind: 'section', id, className: 'proj-section', text, toggle: false });
  for (const project of projects) appendProject(draft, project, { ordered });
}

/** A section that folds: its heading counts the projects, shown when it is open. */
function appendFoldingSection(draft: Draft, { id, label, open }: { id: string; label: string; open: boolean }, projects: PProject[]): void {
  if (!projects.length) return;
  draft.model.entries.push({ kind: 'section', id, className: 'proj-section proj-section--toggle' + (open ? ' open' : ''), text: `${label} · ${projects.length}`, toggle: true });
  if (open) for (const project of projects) appendProject(draft, project);
}

/** The Starred and Active sections, then the Snoozed and Done ones, which fold. */
function appendSections(draft: Draft, projects: PProject[]): void {
  const { starred, active, snoozed, done } = projectListGroups(projects, { isSnoozed: E.isProjectSnoozed, sortTime: projectSortTime });

  if (!projects.length) {
    draft.model.entries.push({ kind: 'empty', text: E.searchMatchIds !== null ? 'No project matches.' : 'No projects yet. A project is a folder that holds a brief, a plan, and the sessions that work on it.' });
  }

  appendOpenSection(draft, { id: 'proj-sec-starred', text: 'Starred', ordered: true }, starred);
  appendOpenSection(draft, { id: 'proj-sec-active', text: 'Active' }, active);
  appendFoldingSection(draft, { id: 'proj-sec-snoozed', label: 'Snoozed', open: E.projectsUi.snoozedOpen }, snoozed);
  appendFoldingSection(draft, { id: 'proj-sec-done', label: 'Done', open: E.projectsUi.doneOpen }, done);
}

/** Sessions no project claims, under one row at the foot, by folder. */
function appendOtherSessions({ model, found, shown }: Draft): void {
  const { entries } = model;
  const otherGroups = sessionsWithoutProject();
  const otherCount = otherGroups.reduce((n, group) => n + group.sessions.length, 0);
  if (!otherCount) return;
  const open = otherSessionsOpen();
  entries.push({ kind: 'section', id: 'proj-sec-other', className: 'proj-section proj-section--toggle proj-section--other' + (open ? ' open' : ''), text: `No project · ${otherCount}`, toggle: true, other: true, open });
  if (!open) return;
  entries.push({ kind: 'other-drawer' });
  // A search lists every match under it, so they count as shown too.
  if (found) for (const group of otherGroups) shown.push(...group.sessions);
}

/** A closed drawer's content goes: it is drawn afresh when it opens again. */
function dropClosedDrawers({ entries, drawers }: ListModel): void {
  const open = new Set(entries.flatMap((entry: ListEntry) => (entry.kind === 'drawer' ? [entry.id] : entry.kind === 'other-drawer' ? ['other'] : [])));
  for (const key of [...drawers.keys()]) if (!open.has(key)) drawers.delete(key);
}

export function renderProjectList(): void {
  const projectsContent = E.projectsContent;
  if (!projectsContent) return;
  const tree = E.currentProjectTree();
  let projects: PProject[] = tree?.projects || [];

  const found = searchFound(projects);
  if (found) projects = projects.filter((p) => found.has(p.id));
  const before = models.get(projectsContent);
  const model: ListModel = { entries: [], rows: new Map(), drawers: before?.drawers ?? new Map(), searchRows: new Map() };
  const draft: Draft = { model, found, shown: [] };
  model.entries.push({ kind: 'toolbar' });
  appendSections(draft, projects);
  appendOtherSessions(draft);

  E.projectsUi.searchShown = draft.shown;
  dropClosedDrawers(model);
  resetOrderRowMarks((group) => group === 'starred');
  commitList(projectsContent, model);
  refreshProjectDrawers();
  // Every row shows plan and todo counts: read those two files once per project.
  for (const project of projects) loadProjectCounts(project);
  // Every project, not the search's subset: a wake outside the filter still changes the shelf count.
  const all = tree?.projects || [];
  E.projectsUi.snoozedKey = E.projectSnoozedKey(all);
  E.armProjectWakeTimer(all);
}

/** The rows are bound as they render (React handlers): nothing is left to bind. */
export function bindProjectList(): void {}
