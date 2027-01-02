// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the sidebar's project list (legacy projects-view.js, "Sidebar: the project list"):
// the sort time and the numbers of the second line, the star, the sections, one row and its status
// side, a session listed under its project in the search results. What a row shows (RowData) is
// worked out here and rendered by ProjectList.tsx; what they ask of the other scripts comes through
// the environment.
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';
import { projectSnoozed, projectWokeAt, snoozeWakeDescription } from '../../../../shared/src/snooze';
import { compareByRank } from '../../../../shared/src/pinned-order';
import { escapeAttr, escapeHtml, formatDate } from '../../ui/utils';
import { projectDrawerOpen, projectDrawerStats } from './drawers-model';
import { E, standIn } from './list-env';
import { listActions } from './list-actions';
import { createElement } from 'react';
import { batchListUpdates, liveRowId, renderDetached, updateListRow } from './list-model';
import { ProjectRowView, SearchSessionRow } from './ProjectList';
import type { PProject, PSession } from './types';
import { queryAllInPage } from '../sidebar/owner-document';
import { alertOnTarget } from '../../ui/overlay-target';

/** A project sorts by the latest event among its sessions; a project with none uses its own activity time. */
export function projectSortTime(project: PProject): number {
  let best = 0;
  for (const s of E.projectSessionsAll(project)) best = Math.max(best, E.sessionEventTime(s));
  // Coming back from a snooze is an event. Without this a woken project
  // returns to a spot buried under everything that moved while it was away,
  // leaving the violet dot to carry the whole signal. The wake time is a real
  // timestamp, so it decays like any other event, and opening the project
  // clears it back to its natural position along with the dot.
  const woke = projectWokeAt(project, Date.now());
  if (woke) best = Math.max(best, Date.parse(woke));
  if (best) return best;
  const t = new Date(project.lastActivity || project.modified || 0).getTime();
  return Number.isFinite(t) ? t : 0;
}

export interface RowStat {
  key: string;
  label: string;
  value: string;
}

/**
 * The numbers on a project row's second line, in order: plan phases done of
 * all, todos open of all, tracks, sessions. A long dash stands for none, so
 * there is still something to point at; "…" means the plan files are still
 * being read.
 */
export function projectRowStats(project: PProject): RowStat[] {
  const loaded = E.fileContent(project, 'plan-tracker.md') !== null && E.fileContent(project, 'todos.md') !== null;
  const counts = loaded ? projectDrawerStats(project) : null;
  const tracks = (project.tracks || []).length;
  const sessions = E.projectSessionsAll(project).length;
  const ratio = (part: number | undefined, whole: number | undefined): string => {
    if (!counts) return '…';
    return whole ? `${part}/${whole}` : '—';
  };
  return [
    { key: 'plan', label: 'Plan', value: ratio(counts?.planDone, counts?.planTotal) },
    { key: 'todos', label: 'Todos', value: ratio(counts?.todosOpen, counts?.todosTotal) },
    { key: 'tracks', label: 'Tracks', value: tracks ? String(tracks) : '—' },
    { key: 'sessions', label: 'Sessions', value: sessions ? String(sessions) : '—' },
  ];
}

/** What follows the numbers: needs input, a snooze, or the latest activity. */
export function projectSublineTail(project: PProject): string {
  const state = E.groupState(E.projectSessionsAll(project));
  if (state === 'attention') return 'needs input';
  if (projectSnoozed(project, Date.now())) return `wakes ${snoozeWakeDescription(String(project.snoozedUntil))}`;
  if (projectWokeAt(project, Date.now())) return `woke ${formatDate(new Date(String(project.snoozedUntil)))}`;
  if (projectSortTime(project)) return formatDate(new Date(projectSortTime(project)));
  return '';
}

/** The second line in words, for screen readers and tooltips. */
export function projectSubline(project: PProject): string {
  const parts = projectRowStats(project).map((stat) => `${stat.label} ${stat.value}`);
  const tail = standIn('projectSublineTail', projectSublineTail)(project);
  if (tail) parts.push(tail);
  return parts.join(' · ');
}

/**
 * The second line as shown: only the numbers, each widening to show its
 * word ("Plan 100/154") while the pointer is on it.
 */
export function projectSublineHtml(project: PProject): string {
  const parts = projectRowStats(project).map((stat) => `<span class="proj-stat" data-stat="${stat.key}"><span class="proj-stat-label">${stat.label}&nbsp;</span>${escapeHtml(stat.value)}</span>`);
  const tail = standIn('projectSublineTail', projectSublineTail)(project);
  if (tail) parts.push(`<span class="proj-stat-tail">${escapeHtml(tail)}</span>`);
  return parts.join('<span class="proj-stat-sep"> · </span>');
}

/** The second line of a project row as RowData holds it. */
function sublineData(project: PProject): Pick<RowData, 'stats' | 'tail' | 'subline'> {
  return { stats: projectRowStats(project), tail: standIn('projectSublineTail', projectSublineTail)(project), subline: projectSubline(project) };
}

/** Put the current second line on a row, leaving it alone when nothing changed. */
export function applyProjectSubline(row: Element, project: PProject): void {
  const id = liveRowId(row);
  if (id) {
    updateListRow(id, () => sublineData(project));
    return;
  }
  const subline = row.querySelector('.proj-sub');
  if (!subline) return;
  const html = projectSublineHtml(project);
  // eslint-disable-next-line no-unsanitized/property -- projectSublineHtml (above) escapes what it takes from the project; its keys and labels are its own words
  if (subline.innerHTML !== html) subline.innerHTML = html;
  subline.setAttribute('aria-label', projectSubline(project));
}

/** A separate badge for task processes, alongside the session status. */
export function updateProjectTaskIndicator(row: Element, project: PProject): void {
  const id = liveRowId(row);
  if (id) {
    batchListUpdates(() => {
      updateListRow(id, () => ({ taskCount: E.runningTasksFor(project) }));
      standIn('syncProjectSide', syncProjectSide)(row, project);
    });
    return;
  }
  const badge = row.querySelector<HTMLElement>('.proj-task-indicator');
  if (!badge) return;
  const count = E.runningTasksFor(project);
  badge.style.display = count ? '' : 'none';
  badge.title = `${count} task${count === 1 ? '' : 's'} running`;
  badge.setAttribute('aria-label', badge.title);
  present(badge.querySelector('.proj-task-running-count'), 'running count').textContent = count ? String(count) : '';
  standIn('syncProjectSide', syncProjectSide)(row, project);
}

/** Task events can affect several projects when they share an attached folder. */
export function updateProjectTaskIndicators(projectPath: string): void {
  queryAllInPage<HTMLElement>('.proj-row[data-project-id]').forEach((row) => {
    const project = E.findTreeProject(String(row.dataset.projectId));
    if (!project || (project.root !== projectPath && !(project.folders || []).some((f) => f.path === projectPath))) return;
    updateProjectTaskIndicator(row, project);
  });
}

/** A project row's star, after the name: dim until the row is under the pointer, gold when starred. */
export function projectStarHtml(project: PProject): string {
  const starred = !!project.starred;
  const label = starred ? 'Unstar project' : 'Star project';
  return `<button type="button" class="proj-star${starred ? ' starred' : ''}" title="${label}" aria-label="${starred ? 'Unstar' : 'Star'} ${escapeAttr(project.name)}" aria-pressed="${starred}">${E.starIconSvg(starred, 12)}</button>`;
}

export interface ProjectListGroups {
  starred: PProject[];
  active: PProject[];
  snoozed: PProject[];
  done: PProject[];
}

/**
 * The sections of the Projects tab. Starred holds the starred projects at
 * work, above Active, in the order they were dragged into (pinned-order.js;
 * one starred since comes after them, newest first); Active is newest first. A snoozed or finished project
 * stays on its shelf, starred ones first there: the shelf reads as "what
 * comes back first", Done newest first.
 */
export function projectListGroups(projects: PProject[], { isSnoozed, sortTime }: { isSnoozed: (project: PProject) => boolean; sortTime: (project: PProject) => number }): ProjectListGroups {
  const starred: PProject[] = [],
    active: PProject[] = [],
    snoozed: PProject[] = [],
    done: PProject[] = [];
  for (const p of projects) {
    if (p.status === 'done') done.push(p);
    else if (isSnoozed(p)) snoozed.push(p);
    else (p.starred ? starred : active).push(p);
  }
  const byEvent = (a: PProject, b: PProject): number => sortTime(b) - sortTime(a);
  const starFirst = (a: PProject, b: PProject): number => (b.starred ? 1 : 0) - (a.starred ? 1 : 0);
  starred.sort(compareByRank((p: PProject) => p.starRank, byEvent));
  active.sort(byEvent);
  done.sort((a, b) => starFirst(a, b) || byEvent(a, b));
  snoozed.sort((a, b) => starFirst(a, b) || Date.parse(String(a.snoozedUntil)) - Date.parse(String(b.snoozedUntil)));
  return { starred, active, snoozed, done };
}

/** Star a project, or take its star off: the row moves at once, then main keeps it. */
export async function toggleProjectStar(project: PProject): Promise<void> {
  const starred = !project.starred;
  project.starred = starred;
  standIn('renderProjectList', listActions.list.renderProjectList)();
  const result = await window.api.updateProject(project.id, { starred });
  if (result?.error) {
    project.starred = !starred;
    standIn('renderProjectList', listActions.list.renderProjectList)();
    alertOnTarget(result.error);
    return;
  }
  E.loadProjects();
}

// The dot states a project row shows; the others leave it out.
export const PROJECT_ROW_DOT_STATES = new Set(['running', 'subagent', 'awaiting', 'ready', 'attention', 'idle', 'woke']);

/** What a project row shows: worked out when the list renders, then changed by the updates above. */
export interface RowData {
  id: string;
  /** The project as rendered (the sidebar's tree). */
  project: PProject;
  /** The tree's copy the handlers act on (none: the row takes no click). */
  bound: PProject | null;
  title: string;
  name: string;
  done: boolean;
  snoozed: boolean;
  expanded: boolean;
  markHtml: string;
  starred: boolean;
  starSvg: string;
  stats: RowStat[];
  tail: string;
  subline: string;
  taskCount: number;
  dotHtml: string;
  runningCount: number;
  hasStatus: boolean;
  searching: boolean;
  /** Dragged among the Starred rows. */
  ordered: boolean;
}

export function projectRowData(project: PProject, { ordered = false }: { ordered?: boolean } = {}): RowData {
  const expanded = projectDrawerOpen(project);
  const sessions = E.projectSessionsAll(project);
  const state = E.projectDotState(project);
  const runningCount = sessions.filter((s) => E.isSessionRunning(s.sessionId)).length;
  const starred = !!project.starred;
  const data: RowData = {
    id: project.id,
    project,
    bound: E.findTreeProject(project.id) || null,
    // Both as main sent them, written out even where it sent none.
    title: String(maybe(project.root)),
    name: String(maybe(project.name)),
    done: project.status === 'done',
    snoozed: E.isProjectSnoozed(project),
    expanded,
    markHtml: E.markButtonHtml(project, 28),
    starred,
    starSvg: E.starIconSvg(starred, 12),
    ...sublineData(project),
    taskCount: E.runningTasksFor(project),
    dotHtml: E.stateDot(state),
    runningCount,
    hasStatus: false,
    searching: E.searchMatchIds !== null,
    ordered,
  };
  data.hasStatus = PROJECT_ROW_DOT_STATES.has(state) || runningCount > 0 || E.runningTasksFor(project) > 0;
  return data;
}

/** A project row on its own (the list renders its rows itself). */
export function buildProjectRow(project: PProject): HTMLElement {
  return renderDetached(createElement(ProjectRowView, { data: projectRowData(project), selected: project.id === E.projectsUi.selectedProjectId }));
}

/** Whether the row has a status under its +: then the + moves up to make room. */
export function syncProjectSide(row: Element, project: PProject, state: string = E.projectDotState(project)): void {
  const id = liveRowId(row);
  if (id) {
    // The list's row also takes its dot in this state (updateProjectStatusDots leaves React rows to this).
    updateListRow(id, (data) => ({ dotHtml: E.stateDot(state), hasStatus: PROJECT_ROW_DOT_STATES.has(state) || data.runningCount > 0 || E.runningTasksFor(project) > 0 }));
    return;
  }
  const side = row.querySelector('.proj-side');
  if (!side) return;
  const shown = PROJECT_ROW_DOT_STATES.has(state) || !!row.querySelector('.proj-count') || E.runningTasksFor(project) > 0;
  side.classList.toggle('has-status', shown);
}

/**
 * A session listed under its project in the search results: the pane's row,
 * with an X that leaves it out of this search in place of archive.
 */
export function buildSearchSessionRow(project: PProject, session: PSession): HTMLElement {
  return renderDetached(createElement(SearchSessionRow, { project, session }));
}

// Functions of this section as the page has them (another script may have wrapped them).
