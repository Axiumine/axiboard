// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Group, Filter and Sort of the plan files, as the desktop's controls over its list: one choice, then its values.
import { activePlanFilterCount, PLAN_DATE_FILTERS, PLAN_GROUPS, PLAN_SESSION_FILTERS, PLAN_SORTS, planFilterChoices, type Plan, type PlanChoice, type PlanFilterChoice, type PlanListKind } from '@axiboard/shared/plans-list-model';
import type { Choice, Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import type { PlanChoices } from './plans-model';

interface Menu {
  readonly kind: PlanListKind;
  readonly title: string;
  readonly values: readonly Choice[];
}

const fixed = (list: readonly PlanChoice[]): Choice[] => list.map(([id, title]) => ({ id, title }));

// A project or a folder is named by what a plan file says: others' text.
const listed = (all: string, list: readonly PlanFilterChoice[]): Choice[] => [{ id: 'all', title: all }, ...list.map(({ value, label, count }) => ({ id: value, title: plainText(label), detail: String(count) }))];

function menusOf(plans: readonly Plan[]): Menu[] {
  const { projects, folders } = planFilterChoices(plans);
  return [
    { kind: 'group', title: 'Group', values: fixed(PLAN_GROUPS) },
    { kind: 'sort', title: 'Sort', values: fixed(PLAN_SORTS) },
    { kind: 'project', title: 'Project', values: listed('All projects', projects) },
    { kind: 'folder', title: 'Folder', values: listed('All folders', folders) },
    { kind: 'date', title: 'Date', values: fixed(PLAN_DATE_FILTERS) },
    { kind: 'session', title: 'Session', values: fixed(PLAN_SESSION_FILTERS) },
  ];
}

const named = ({ values }: Menu, value: string): string => values.find((one) => one.id === value)?.title ?? value;

/** A filter that is on, in words: a project and a folder are said to be one. */
function filterText(menu: Menu, value: string): string {
  const shown = named(menu, value);
  return menu.kind === 'project' || menu.kind === 'folder' ? `${menu.title}: ${shown}` : shown;
}

/** What the filters that hide plans show, for the line over the list; nothing with none. */
export function filterSummary(plans: readonly Plan[], choices: PlanChoices): string {
  const count = activePlanFilterCount(choices);
  if (!count) return '';
  const on = menusOf(plans).filter(({ kind }) => kind !== 'group' && kind !== 'sort' && choices[kind] !== 'all');
  const words = on.map((menu) => filterText(menu, choices[menu.kind])).join(' · ');
  return `Filters · ${count}: ${words}`;
}

export const clearedFilters = (choices: PlanChoices): PlanChoices => ({ ...choices, project: 'all', folder: 'all', date: 'all', session: 'all' });

/** The new choices; null when it is left. */
export async function askPlanChoices(dialogs: Dialogs, plans: readonly Plan[], choices: PlanChoices): Promise<PlanChoices | null> {
  const menus = menusOf(plans);
  const rows = menus.map((menu) => ({ id: menu.kind, title: menu.title, detail: named(menu, choices[menu.kind]) }));
  const clear = { id: 'clear', title: 'Clear filters', disabled: !activePlanFilterCount(choices) };
  const picked = await dialogs.pick({ title: 'Group, filter and sort', choices: [...rows, clear] });
  if (picked === 'clear') return clearedFilters(choices);
  const menu = menus.find((one) => one.kind === picked);
  if (!menu) return null;
  const value = await dialogs.pick({ title: menu.title, choices: menu.values, initial: choices[menu.kind] });
  return value === null ? null : { ...choices, [menu.kind]: value };
}
