// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's plan as the Plan and Todos tabs show it: what is active, and the
// archive (the phases that are done, or archived by hand, and the ticked todos).
// The computer sends all of it, each archived one with its `archivedAt`; the
// lines a tick names count the archive too, so nothing is renumbered here.

import { loadPrefs, savePrefs } from '@/store/prefs';
import { active } from '@axiboard/shared/plan-entries';
import type { Phase, PlanItem, ProjectPlan } from '@axiboard/shared/remote/dto';

/** Whether the computer keeps an archive of its plans (Axiboard 1.8). */
export const hasArchive = (data: Pick<ProjectPlan, 'archive'>): boolean => !!data.archive;

/** What a phase is known by from one answer to the next. */
export const phaseKey = (phase: Phase): string => phase.id ?? String(phase.line);

export function shelvesOf(data: Pick<ProjectPlan, 'plan' | 'todos'>): { phases: Phase[]; archived: Phase[]; todos: PlanItem[]; doneTodos: PlanItem[] } {
  const { phases } = data.plan;
  return {
    phases: active(phases),
    // The last archived first; those of one moment, the last of the plan first.
    archived: phases.filter((phase) => phase.archivedAt).reverse().sort((a, b) => b.archivedAt!.localeCompare(a.archivedAt!)),
    todos: data.todos.filter((todo) => !todo.done),
    doneTodos: data.todos.filter((todo) => todo.done),
  };
}

/** Whether the Plan tab lists the archived phases: one choice for every project, kept on this device. Yes until it is turned off. */
export const showsArchived = (): boolean => loadPrefs().planShowArchived !== false;

export const keepShowsArchived = (show: boolean): void => savePrefs({ planShowArchived: show });
