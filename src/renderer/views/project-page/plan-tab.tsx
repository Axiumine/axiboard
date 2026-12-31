// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan and Todos tabs' own functions (legacy renderPlanTab and what it draws with): the first
// look, the refetch that redraws only when what the tab shows moved, and the redraw after a tick.
// The tabs are React roots on the page body, drawn again in place (draw.tsx).
import { mountIsland } from '../../app/mount';
import { DrawContext } from './draw';
import { PhasesView, PlanLoading, TodosView } from './PlanTab';
import { call, state as pageState } from './shell-page';
import { own as shell } from './shell-calls';
import { projectViewerEl } from './shell-state';
import type { ShellProject } from './shell-state';
import { own } from './tabs-calls';
import type { PlanTabState } from './plan-model';
import { present } from '../../../common/present';

/** The draws of the tabs, for what starts afresh at each (draw.tsx). */
let draws = 0;

/** The Plan tab ('plan', the phases) or the Todos tab ('todos'). */
export function renderPlanTab(project: ShellProject, body: HTMLElement, tab: string): void {
  const state = own.planState(project);
  state.onPlanTab = tab === 'plan';
  // Only the first look at a project has nothing to show. A refresh keeps what
  // is on screen — a running session writes constantly, and blanking the tab
  // each time made the todos flicker away and took any open field with them.
  if (state.data || state.error) own.renderPlanBody(project, body, state, tab);
  else {
    draws += 1;
    mountIsland(
      body,
      <DrawContext.Provider value={draws}>
        <PlanLoading tab={tab} />
      </DrawContext.Provider>,
      { sync: true },
    );
  }
  const before = own.planSignature(state, tab);
  void own.loadProjectPlan(project).then(() => {
    if (call.selectedProject()?.id !== project.id || call.projectTab(project) !== tab) return;
    if (!present(projectViewerEl(), 'project page').contains(body)) return;
    // Redraw only when what the tab shows actually moved, so a field being
    // typed into survives a refresh that changed nothing. A field that is open
    // holds the redraw off entirely; the next refresh picks it up.
    if (shell.editingInPage()) return;
    if (own.planSignature(state, tab) !== before || (!state.data && !state.error)) own.renderPlanBody(project, body, state, tab);
    shell.renderPlanMeta(project);
  });
}

export function renderPlanBody(project: ShellProject, body: HTMLElement, state: PlanTabState, tab: string): void {
  if (tab === 'todos') own.renderTodosBody(project, body, state);
  else renderPhasesBody(project, body, state);
}

/** The Plan tab: the phases of the plan, with its text a click away. */
export function renderPhasesBody(project: ShellProject, body: HTMLElement, state: PlanTabState): void {
  draws += 1;
  mountIsland(
    body,
    <DrawContext.Provider value={draws}>
      <PhasesView project={project} state={state} redraw={() => renderPhasesBody(project, body, state)} />
    </DrawContext.Provider>,
    { sync: true },
  );
}

/** The Todos tab: the todos, open first, the done ones on request. */
export function renderTodosBody(project: ShellProject, body: HTMLElement, state: PlanTabState): void {
  draws += 1;
  mountIsland(
    body,
    <DrawContext.Provider value={draws}>
      <TodosView project={project} state={state} redraw={() => own.renderTodosBody(project, body, state)} />
    </DrawContext.Provider>,
    { sync: true },
  );
}

/** Read the plan again (the metas count from the same answer) and draw the tab that shows it. */
export async function reloadPlanAndRender(project: ShellProject, state: PlanTabState): Promise<void> {
  await own.loadProjectPlan(project);
  const body = projectViewerEl()?.querySelector<HTMLElement>('#ws-body');
  const tab = call.projectTab(project);
  if (!body || call.selectedProject()?.id !== project.id || !pageState.planTabs().has(tab)) return;
  own.renderPlanBody(project, body, state, tab);
  shell.renderPlanMeta(project);
}
