// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { PLAN_DATE_FILTERS, PLAN_GROUPS, PLAN_SESSION_FILTERS, PLAN_SORTS, type PlanFilterChoices, type PlanListKind, type PlanListPrefs } from '@axiboard/shared/plans-list-model';

// The chips over the plans, and what each one offers: how they are grouped and sorted, and the desktop's four filters.

export type PlanOption = { value: string; label: string; hint?: string };

export const PLAN_MENUS: readonly (readonly [PlanListKind, title: string])[] = [
  ['group', 'Group'],
  ['sort', 'Sort'],
  ['project', 'Project'],
  ['folder', 'Folder'],
  ['date', 'Last edited'],
  ['session', 'Session'],
];

/** What a chip offers; of the projects and the folders, those of the plans there are, each with how many. */
export function planOptions(kind: PlanListKind, { projects, folders }: PlanFilterChoices): PlanOption[] {
  if (kind === 'project' || kind === 'folder') {
    const listed = kind === 'project' ? projects : folders;
    return [{ value: 'all', label: `All ${kind}s` }, ...listed.map(({ value, label, count }) => ({ value, label, hint: String(count) }))];
  }
  const fixed = { group: PLAN_GROUPS, sort: PLAN_SORTS, date: PLAN_DATE_FILTERS, session: PLAN_SESSION_FILTERS }[kind];
  return fixed.map(([value, label]) => ({ value, label }));
}

/** What a chip says: its choice, which hides some plans or not. */
export function planChip(kind: PlanListKind, prefs: PlanListPrefs, choices: PlanFilterChoices): { text: string; hides: boolean } {
  const options = planOptions(kind, choices);
  const chosen = options.find(({ value }) => value === prefs[kind]) ?? options[0];
  return { text: chosen.label, hides: kind !== 'group' && kind !== 'sort' && chosen.value !== 'all' };
}

/** Why no plan shows. */
export function noPlans(isFiltered: boolean, isSearched: boolean): string {
  if (isFiltered) return isSearched ? 'No plan matches the search and these filters.' : 'No plan matches these filters.';
  return isSearched ? 'No plans match.' : 'No plans yet. The plans Claude Code writes on the computer show here.';
}
