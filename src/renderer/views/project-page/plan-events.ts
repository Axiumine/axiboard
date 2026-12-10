// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page does when main says a plan or a note changed (the two `window.api.on...` listeners
// legacy projects-view.js registered as it loaded).
import { call, state as pageState } from './shell-page';
import { own as shell } from './shell-calls';
import { projectViewerEl, ui } from './shell-state';
import { own } from './tabs-calls';
import { lexical, more } from './tabs-page';

/** A session ticked something, or a file changed on disk: refresh what shows it. */
export function onProjectPlanChanged(projectId: unknown): void {
  const id = projectId as string;
  const project = call.findTreeProject(id);
  if (!project) return;
  // The cached plan is kept: renderPlanTab refetches and only redraws when
  // what its tab shows actually moved, so the tab never blanks.
  own.loadProjectFiles(project, { force: true }).then(() => {
    // The row and the drawer count plan phases and todos for any project, selected or not.
    more.refreshProjectCounts(id);
    const activeTab = lexical.activeTab();
    if (call.selectedProject()?.id !== id || (activeTab !== 'projects' && activeTab !== 'sessions')) return;
    if (ui().working) { shell.renderPlanMeta(project); return; }
    const viewer = projectViewerEl();
    if (viewer && viewer.style.display !== 'none') {
      if (shell.editingInPage()) return;
      const tab = call.projectTab(project);
      if (pageState.planTabs().has(tab)) call.renderPlanTab(project, viewer.querySelector<HTMLElement>('#ws-body')!, tab);
      else shell.renderOverview();
    }
  });
}

/** A note was written or emptied: only the dot on the Note button moves. */
export function onProjectNoteChanged(projectId: unknown, hasNote: unknown): void {
  for (const tree of [lexical.cachedProjectTree(), lexical.cachedProjectTreeAll()]) {
    const project = (tree?.projects || []).find(p => p.id === projectId);
    if (project) project.hasNote = hasNote;
  }
  if (call.selectedProject()?.id !== projectId) return;
  const dot = projectViewerEl()?.querySelector<HTMLElement>('#ws-note .ws-note-dot');
  if (dot) dot.hidden = !hasNote;
}

