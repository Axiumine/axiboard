// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's project list: renderProjectList works out what it shows (the toolbar, the Starred,
// Active, Snoozed and Done sections, the No project row, the matches of a search) and renders it as
// one live React tree in the list's container (ProjectList.tsx), synchronously: the callers read
// the rows right after. The tree is keyed by the elements' ids, so a render keeps the live rows, a
// focused button and an open drawer; the drawers are refreshed after it (drawers-render.ts).
import { present } from '../../../common/present';
import { createElement } from 'react';
import { EMPTY_HEADING, emptyLast } from '../../../../shared/src/one-list';
import { emptyProjects, listState, shownView } from '../sidebar/list-view';
import type { ReactElement } from 'react';
import { projectDrawerOpen, otherSessionsOpen, sessionsWithoutProject } from './drawers-model';
import { loadProjectCounts, refreshProjectDrawers } from './drawers-render';
import { E } from './list-env';
import { commitList, listModel } from './list-model';
import { projectListGroups, projectRowData, projectSortTime } from './list-rows';
import { resetOrderRowMarks } from './order-row';
import { SearchSessionRow } from './ProjectList';
import type { ListEntry, ListModel } from './ProjectList';
import type { PProject, PSession } from './types';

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

  // A search shows all it found, whatever the choice says.
  const showsEmpty = draft.found !== null || listState.get().showsEmpty;
  const inOrder = (part: PProject[]): PProject[] => emptyLast(part, hasSessions, showsEmpty);
  // Starred keeps the order the user gave it.
  appendOpenSection(draft, { id: 'proj-sec-starred', text: 'Starred', ordered: true }, showsEmpty ? starred : starred.filter(hasSessions));
  appendOpenSection(draft, { id: 'proj-sec-active', text: 'Active' }, inOrder(active));
  appendFoldingSection(draft, { id: 'proj-sec-snoozed', label: 'Snoozed', open: E.projectsUi.snoozedOpen }, inOrder(snoozed));
  appendFoldingSection(draft, { id: 'proj-sec-done', label: 'Done', open: E.projectsUi.doneOpen }, inOrder(done));
}

const hasSessions = (project: PProject): boolean => E.projectSessionsAll(project).some((session) => !session.archived);

/** Under all the sessions, the projects that have none: those of Starred and Active. */
function appendEmptyProjects(draft: Draft, projects: PProject[]): void {
  if (draft.found || !listState.get().showsEmpty) return;
  const { starred, active } = projectListGroups(projects, { isSnoozed: E.isProjectSnoozed, sortTime: projectSortTime });
  const empty = [...starred, ...active].filter((project) => !hasSessions(project));
  appendOpenSection(draft, { id: 'proj-sec-empty', text: EMPTY_HEADING }, empty);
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

/** The key of the drawer an entry is, if it is one. */
function drawerKeys(entry: ListEntry): string[] {
  if (entry.kind === 'drawer') return [entry.id];
  return entry.kind === 'other-drawer' ? ['other'] : [];
}

/** A closed drawer's content goes: it is drawn afresh when it opens again. */
function dropClosedDrawers({ entries, drawers }: ListModel): void {
  const open = new Set(entries.flatMap(drawerKeys));
  for (const key of [...drawers.keys()]) if (!open.has(key)) drawers.delete(key);
}

/** The entries of the view shown, and the count of the projects that have no session. */
function appendList(draft: Draft, all: PProject[], projects: PProject[]): void {
  if (shownView() === 'sessions') appendEmptyProjects(draft, projects);
  else {
    draft.model.entries.push({ kind: 'toolbar' });
    appendSections(draft, projects);
    appendOtherSessions(draft);
  }
  emptyProjects.set(all.filter((project) => !hasSessions(project)).length);
}

export function renderProjectList(): void {
  const projectsContent = E.projectsContent;
  if (!projectsContent) return;
  // Every project, not only a search's: the count of the empty ones and a wake outside the filter change too.
  const all: PProject[] = E.currentProjectTree()?.projects || [];
  let projects = all;

  const found = searchFound(projects);
  if (found) projects = projects.filter((p) => found.has(p.id));
  const before = listModel(projectsContent);
  const model: ListModel = { entries: [], rows: new Map(), drawers: before?.drawers ?? new Map<string, ReactElement>(), searchRows: new Map() };
  const draft: Draft = { model, found, shown: [] };
  appendList(draft, all, projects);

  E.projectsUi.searchShown = draft.shown;
  dropClosedDrawers(model);
  resetOrderRowMarks((group) => group === 'starred');
  commitList(projectsContent, model);
  refreshProjectDrawers();
  // Every row shows plan and todo counts: read those two files once per project.
  for (const project of projects) loadProjectCounts(project);
  E.projectsUi.snoozedKey = E.projectSnoozedKey(all);
  E.armProjectWakeTimer(all);
}

/** The rows are bound as they render (React handlers): nothing is left to bind. */
export function bindProjectList(): void {}
