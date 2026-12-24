// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phase the user asked to see from another place (a widget of the Overview): the Plan tab opens with it unfolded, and
// its row takes it into sight when it is drawn (PlanRows.tsx).
import { keepShowsArchived, planState, showsArchived } from './plan-model';
import type { ShellProject } from './shell-state';

/** Ask the Plan tab of the project to show a phase. One in the archive shows the archive too. False when it is not in the plan any more. */
export async function wantPhase(project: ShellProject, phaseId: string): Promise<boolean> {
  const answer = await window.api.getProjectPlan(project.id, { archive: true });
  // A plan that cannot be read says why in its tab.
  if (!answer?.ok) return true;
  const phase = answer.plan?.phases.find(({ id }) => id === phaseId);
  if (!phase) return false;
  if (phase.archivedAt && !showsArchived()) keepShowsArchived(true);
  const state = planState(project);
  state.expanded.add(phaseId);
  state.collapsed?.delete(phaseId);
  state.wanted = phaseId;
  return true;
}
