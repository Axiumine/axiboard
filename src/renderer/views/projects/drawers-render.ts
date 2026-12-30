// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's drawers: a project's sessions under its row, and the "No project" list (legacy
// projects-view.js, "Sidebar: a project's sessions drawer", "Sidebar: sessions that belong to no
// project" and "Session lists"). A drawer's content is a React element (ProjectList.tsx) its refresh
// puts in the list's model, rendered in the list's tree: React keeps the rows that did not change.
// Also the rows the keyboard shortcut walks, the grouping combo, and selecting a project.
import { present } from '../../../common/present';
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { projectWokeAt } from '../../../../shared/src/snooze';
import { GROUP_MODES, groupSessions, otherSessionsOpen, paneGroupMode, projectDrawerOpen } from './drawers-model';
import { E, standIn } from './list-env';
import { listActions } from './list-actions';
import { commitListModel, listModel, renderDetached } from './list-model';
import { applyProjectSubline } from './list-rows';
import { resetOrderRowMarks } from './order-row';
import { OtherSessionsList, SessionPaneList } from './ProjectList';
import type { PProject } from './types';
import { afterOverview } from '../overview/edit/leave';
import { byIdInPage, queryAllInPage } from '../sidebar/owner-document';

/** Open or close the sessions drawer under a project row. */
export function toggleProjectDrawer(projectId: string): void {
  const project = E.findTreeProject(projectId);
  const open = project ? projectDrawerOpen(project) : !!E.projectsUi.expandedProjects[projectId];
  if (open) Reflect.deleteProperty(E.projectsUi.expandedProjects, projectId);
  else E.projectsUi.expandedProjects[projectId] = true;
  if (E.searchMatchIds !== null) E.projectsUi.searchDrawerOverride.set(projectId, !open);
  E.saveProjectsUi();
  standIn('renderProjectList', listActions.list.renderProjectList)();
}

/**
 * The drawer under a project row: the project's sessions, grouped the way
 * the combo beside the search field says. The plan and todo counts are on
 * the row itself, and so is the + for a new session in the project. In the
 * Track view every heading keeps its own +, for a session in that track.
 */
export function buildProjectDrawer(project: PProject, { rawColors = false }: { rawColors?: boolean } = {}): HTMLElement {
  return renderDetached(createElement('div', null, projectDrawerContent(project)), { rawColors });
}

/** What a project's drawer shows now (a new element: the drawer renders it afresh). */
function projectDrawerContent(project: PProject): ReactElement {
  return createElement(SessionPaneList, { project });
}

/** Puts `content` in the rendered list's drawer `key` (a project id or 'other'); false when the list has no such drawer. */
function setDrawerContent(el: Element, key: string, content: () => ReactElement): boolean {
  const model = listModel();
  const container = E.projectsContent;
  if (!model || !container || !container.contains(el)) return false;
  const open = model.entries.some((entry) => (key === 'other' ? entry.kind === 'other-drawer' : entry.kind === 'drawer' && entry.id === key));
  if (!open) return false;
  model.drawers.set(key, content());
  // Its rows are drawn again: they lose the marks of a drag, as the replaced ones did.
  resetOrderRowMarks((group) => group === `pinned:${key}`);
  return true;
}

/**
 * Put freshly built content in a drawer. Skipped when nothing visible
 * changed: a running session refreshes the list every few seconds and the
 * rows must not flicker under the pointer.
 */
export function replaceDrawerContent(el: Element, next: HTMLElement): boolean {
  // The rows on screen carry the app theme's colours: the new ones, drawn in the app's own
  // (renderDetached rawColors), get them before the two are compared.
  const theme = E.AppTheme;
  if (theme) theme.paint(next);
  if (el.innerHTML === next.innerHTML) return false;
  el.replaceChildren(...next.childNodes);
  return true;
}

const projectCountsLoading = new Set<string>();

/**
 * Plan and todo counts come from the plan in Axiboard's database, which the page
 * reads as plan-tracker.md and todos.md (project-page/project-files.ts) once, then
 * shows on the row and in its drawer. Later changes
 * arrive through onProjectPlanChanged.
 */
export function loadProjectCounts(project: PProject): void {
  const unread = E.fileContent(project, 'plan-tracker.md') === null || E.fileContent(project, 'todos.md') === null;
  if (!unread || projectCountsLoading.has(project.id)) return;
  projectCountsLoading.add(project.id);
  void E.loadProjectFiles(project, { names: ['plan-tracker.md', 'todos.md'] })
    .finally(() => projectCountsLoading.delete(project.id))
    .then(() => refreshProjectCounts(project.id));
}

/** Show a project's plan and todo counts again on its row (and redraw its drawer). */
export function refreshProjectCounts(projectId: string): void {
  const project = E.findTreeProject(projectId);
  const row = project && byIdInPage('proj-' + projectId);
  if (row) applyProjectSubline(row, project);
  standIn('refreshProjectDrawer', refreshProjectDrawer)(projectId);
}

export function renderProjectDrawer(project: PProject, el: Element): void {
  loadProjectCounts(project);
  if (setDrawerContent(el, project.id, () => projectDrawerContent(project))) commitListModel();
  else replaceDrawerContent(el, buildProjectDrawer(project, { rawColors: true }));
}

/** Redraw one project's drawer, if it is open. */
export function refreshProjectDrawer(projectId: string): void {
  if (!E.projectsContent || !projectId) return;
  const el = byIdInPage('proj-drawer-' + projectId);
  const project = E.findTreeProject(projectId);
  if (el && project) renderProjectDrawer(project, el);
}

/** Redraw every open drawer, the "No project" one included. */
export function refreshProjectDrawers(): void {
  const projectsContent = E.projectsContent;
  if (!projectsContent) return;
  // One render for all of them.
  let changed = false;
  projectsContent.querySelectorAll<HTMLElement>('.proj-drawer[data-project-id]').forEach((el) => {
    const project = E.findTreeProject(String(el.dataset.projectId));
    if (!project) return;
    loadProjectCounts(project);
    if (setDrawerContent(el, project.id, () => projectDrawerContent(project))) changed = true;
    else replaceDrawerContent(el, buildProjectDrawer(project, { rawColors: true }));
  });
  const other = byIdInPage('proj-drawer-other');
  if (other) {
    if (setDrawerContent(other, 'other', () => createElement(OtherSessionsList))) changed = true;
    else replaceDrawerContent(other, buildOtherSessionsDrawer({ rawColors: true }));
  }
  if (changed) commitListModel();
}

export function toggleOtherSessions(): void {
  const open = otherSessionsOpen();
  E.projectsUi.otherOpen = !open;
  if (E.searchMatchIds !== null) E.projectsUi.searchDrawerOverride.set('other', !open);
  E.saveProjectsUi();
  standIn('renderProjectList', listActions.list.renderProjectList)();
}

export function buildOtherSessionsDrawer({ rawColors = false }: { rawColors?: boolean } = {}): HTMLElement {
  return renderDetached(createElement('div', null, createElement(OtherSessionsList)), { rawColors });
}

/**
 * Cmd+Shift+[ / ] in the Projects tab: the rows the user sees around the
 * session on screen. With a session open, its project's drawer (or the same
 * grouping when the drawer is closed); for a session outside every project,
 * the "No project" list; otherwise the page's track cards.
 */
export function projectsTabNavRows(): Array<Element | { dataset: { sessionId: string } }> {
  if (E.projectsUi.working) return standIn('workingSessionNavRows', workingSessionNavRows)();
  const active = E.activeSessionId ? E.sessionMap.get(E.activeSessionId) : null;
  const viewer = present(E.projectViewer, '#project-viewer');
  if (active && !E.projectForSession(active) && viewer.style.display === 'none') {
    const other = byIdInPage('proj-drawer-other');
    return other ? [...other.querySelectorAll('.pane-session[data-session-id]')] : [];
  }
  return [...viewer.querySelectorAll('.pane-session[data-session-id], .tcard-session[data-session-id]')];
}

export function workingSessionNavRows(): Array<Element | { dataset: { sessionId: string } }> {
  const project = E.selectedProject();
  if (!project) return [];
  const drawer = byIdInPage('proj-drawer-' + project.id);
  if (drawer) return [...drawer.querySelectorAll('.pane-session[data-session-id]')];
  return standIn('groupSessions', groupSessions)(project, standIn('paneGroupMode', paneGroupMode)(project))
    .flatMap((group) => group.sessions)
    .map((session) => ({ dataset: { sessionId: session.sessionId } }));
}

export function selectProject(id: string, { tab }: { tab?: string } = {}): void {
  afterOverview(
    () => {
      selectProjectNow(id, tab);
    },
    { projectId: id, tab },
  );
}

/**
 * Moving to another project drops the session that was open: it belongs to
 * the project you left, so it must not stay focused in the one you opened.
 */
function dropForeignSession(id: string): void {
  const active = E.activeSessionId ? E.sessionMap.get(E.activeSessionId) : null;
  if (!active || E.projectForSession(active)?.project.id === id) return;
  E.setActiveSession(null);
  document.querySelectorAll('.terminal-container.visible').forEach((el) => el.classList.remove('visible'));
  queryAllInPage('.session-item.active, .pane-session.here').forEach((el) => el.classList.remove('active', 'here'));
  if (E.terminalHeader !== undefined) E.terminalHeader.style.display = 'none';
}

/**
 * Opening a project that woke ends the snooze for good: the "woke" note
 * goes and the columns clear. Until then the note marks what came back.
 */
function endSnooze(id: string): void {
  const opened = E.findTreeProject(id);
  if (!opened || !projectWokeAt(opened, Date.now())) return;
  opened.snoozedUntil = null;
  opened.snoozedAt = null;
  Promise.resolve(window.api.updateProject(id, { snoozedUntil: null })).catch(() => {});
  E.updateProjectStatusDots(); // the violet dot goes as soon as the project is opened
}

function selectProjectNow(id: string, tab: string | undefined): void {
  dropForeignSession(id);
  E.projectsUi.selectedProjectId = id;
  endSnooze(id);
  if (tab) {
    E.setProjectTab(id, tab);
    E.rememberProjectOverview(id);
  }
  E.saveProjectsUi();
  // The rows show the selected project as they render (a page without the list throws, as the bare read did).
  if (!E.projectsContent) throw new TypeError("Cannot read properties of null (reading 'querySelectorAll')");
  commitListModel();
  E.showRememberedProjectView();
  E.noteScreen?.(); // the mouse's back button (nav-back.js)
}

/** Change the grouping of every drawer, from the combo beside the search field. */
export function setSessionGroupMode(mode: string): void {
  if (!GROUP_MODES.some(([m]) => m === mode)) return;
  E.projectsUi.groupMode = mode;
  E.saveProjectsUi();
  const select = byIdInPage('projects-group-select');
  if (select && select.value !== mode) select.value = mode;
  standIn('refreshProjectDrawers', refreshProjectDrawers)();
}

/** The grouping combo beside the search field (index.html), shown on the Projects tab. */
export function wireGroupSelect(): void {
  const select = byIdInPage('projects-group-select');
  if (select) {
    select.value = paneGroupMode(null);
    select.onchange = () => setSessionGroupMode(select.value);
  }
}

/**
 * A project's sessions as one list, grouped by time, track or state. The
 * sidebar search lists its matches under the project row instead, so a
 * drawer keeps the whole list during a search too.
 */
export function buildSessionPaneList(project: PProject): HTMLElement {
  return renderDetached(createElement(SessionPaneList, { project }));
}
