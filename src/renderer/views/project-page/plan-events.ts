// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page does when main says a plan or a note changed (the two `window.api.on...` listeners
// legacy projects-view.js registered as it loaded), and when a session still wrote one of the
// plan's old files after the plan moved into the database.
import { call, state as pageState } from './shell-page';
import { own as shell } from './shell-calls';
import { projectViewerEl, ui } from './shell-state';
import { own } from './tabs-calls';
import { lexical, more } from './tabs-page';
import { present } from '../../../common/present';

/** A session ticked something, or a file changed on disk: refresh what shows it. */
export function onProjectPlanChanged(projectId: unknown): void {
  const id = String(projectId);
  const project = call.findTreeProject(id);
  if (!project) return;
  // The cached plan is kept: renderPlanTab refetches and only redraws when
  // what its tab shows actually moved, so the tab never blanks.
  void own.loadProjectFiles(project, { force: true }).then(() => {
    // The row and the drawer count plan phases and todos for any project, selected or not.
    more.refreshProjectCounts(id);
    const activeTab = lexical.activeTab();
    if (call.selectedProject()?.id !== id || (activeTab !== 'projects' && activeTab !== 'sessions')) return;
    if (ui().working) {
      shell.renderPlanMeta(project);
      return;
    }
    const viewer = projectViewerEl();
    if (viewer && viewer.style.display !== 'none') {
      if (shell.editingInPage()) return;
      const tab = call.projectTab(project);
      if (pageState.planTabs().has(tab)) call.renderPlanTab(project, present(viewer.querySelector<HTMLElement>('#ws-body'), 'page body'), tab);
      else shell.renderOverview();
    }
  });
}

/**
 * A session wrote plan-tracker.md or todos.md after the move (main read it into the plan):
 * the Plan and Todos tabs say which session, so the user can restart it with the new rules.
 */
export function onProjectPlanStraggler(projectId: unknown, info: unknown): void {
  const id = String(projectId);
  const project = call.findTreeProject(id);
  if (!project) return;
  const { file, sessionId } = (info || {}) as { file?: unknown; sessionId?: unknown };
  const state = own.planState(project);
  const writers = state.writers || (state.writers = []);
  const name = typeof file === 'string' ? file : 'a plan file';
  const session = typeof sessionId === 'string' ? sessionId : null;
  if (!writers.some((w) => w.file === name && w.sessionId === session)) writers.push({ file: name, sessionId: session });
  onProjectPlanChanged(id);
}

/** A note was written or emptied: only the dot on the Note button moves. */
export function onProjectNoteChanged(projectId: unknown, hasNote: unknown): void {
  for (const tree of [lexical.cachedProjectTree(), lexical.cachedProjectTreeAll()]) {
    const project = (tree?.projects || []).find((p) => p.id === projectId);
    if (project) project.hasNote = hasNote;
  }
  if (call.selectedProject()?.id !== projectId) return;
  const dot = projectViewerEl()?.querySelector<HTMLElement>('#ws-note .ws-note-dot');
  if (dot) dot.hidden = !hasNote;
}
