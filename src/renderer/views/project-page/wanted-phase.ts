// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phase the user asked to see from another place (a widget of the Overview): the Plan tab opens with it unfolded, and
// its row takes it into sight when it is drawn (PlanRows.tsx).
import { Wanted } from '../git-workspace/wanted';
import { keepShowsArchived, planState, showsArchived } from './plan-model';
import type { ShellProject } from './shell-state';

/** By project: the id of the phase to take into sight, once. */
const wanted = new Wanted<string>();

/** Whether the row of this phase is the one to take into sight; it is not any more after. */
export function takeWantedPhase(projectId: string, phaseId: string | undefined): boolean {
  if (phaseId === undefined || wanted.of(projectId, '') !== phaseId) return false;
  wanted.drop(projectId, '');
  return true;
}

/**
 * Looks for a phase that the Plan tab is to show. The answer says it to the tab, when this window is the one that shows it; one
 * in the archive shows the archive too. Null when the phase is not in the plan any more.
 */
export async function wantPhase(project: ShellProject, phaseId: string): Promise<(() => void) | null> {
  const answer = await window.api.getProjectPlan(project.id, { archive: true });
  // A plan that cannot be read says why in its tab.
  if (!answer?.ok) return () => undefined;
  const phase = answer.plan?.phases.find(({ id }) => id === phaseId);
  if (!phase) return null;
  return () => {
    if (phase.archivedAt && !showsArchived()) keepShowsArchived(true);
    const state = planState(project);
    state.expanded.add(phaseId);
    state.collapsed?.delete(phaseId);
    wanted.want(project.id, '', phaseId);
  };
}
