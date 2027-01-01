// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan files as rows: filtered, sorted and grouped by the shared model (plans-list-model), with the desktop's choices
// and words, and what of them is remembered.
import { isRecord } from '@axiboard/shared/is-record';
import { activePlanFilterCount, filterPlans, groupPlans, loadPlanListPrefs, planFilterChoices, planPlaceLabel, prunePlanFilters, savePlanListPrefs, sortPlans, type Plan, type PlanListPrefs } from '@axiboard/shared/plans-list-model';
import { relativeTime } from '@axiboard/shared/session-rows';
import type { ListRow } from '../../ui/kit';
import { plainText } from '../../ui/plain-text';
import { preference } from '../../ui/preferences';

export type PlanFileRow = { readonly kind: 'group'; readonly key: string; readonly title: string; readonly open: boolean } | { readonly kind: 'plan'; readonly key: string; readonly plan: Plan };

export interface PlanChoices extends PlanListPrefs {
  /** The search looks in the titles alone. */
  readonly titles: boolean;
}

function choicesFrom(stored: Readonly<Record<string, unknown>>): PlanChoices {
  const named = (key: string): string | null => {
    const value = stored[key];
    return typeof value === 'string' ? value : null;
  };
  return { ...loadPlanListPrefs({ getItem: named }), titles: stored['titles'] === true };
}

/** Kept under the names the desktop keeps them by. */
export function storedChoices({ titles, ...choices }: PlanChoices): Record<string, string | boolean> {
  const stored: Record<string, string | boolean> = { titles };
  savePlanListPrefs(
    {
      setItem: (key, value) => {
        stored[key] = value;
      },
    },
    choices,
  );
  return stored;
}

export const PLAN_LIST = preference<Record<string, string | boolean>>('plansList', {}, (stored) => (isRecord(stored) ? storedChoices(choicesFrom(stored)) : undefined));

/** The choices in use: a project or folder filter that names none of the plans any more is off. */
export function choicesOf(stored: Readonly<Record<string, unknown>>, plans: readonly Plan[]): PlanChoices {
  const read = choicesFrom(stored);
  return { ...prunePlanFilters(read, planFilterChoices(plans)).prefs, titles: read.titles };
}

/** As the search index and the desktop name a plan. */
export const planKey = (plan: Plan): string => (plan.dir ? `${plan.dir}/${plan.filename}` : plan.filename);

export interface PlanShown {
  readonly choices: PlanChoices;
  /** The groups closed by hand. */
  readonly closed: ReadonlySet<string>;
  /** What the search found, by planKey; null without one. */
  readonly found: ReadonlySet<string> | null;
  readonly now: number;
}

const rowOf = (plan: Plan): PlanFileRow => ({ kind: 'plan', key: planKey(plan), plan });

export function planRows(plans: readonly Plan[], { choices, closed, found, now }: PlanShown): PlanFileRow[] {
  const searched = found ? plans.filter((plan) => found.has(planKey(plan))) : plans;
  const shown = sortPlans(filterPlans(searched, choices, now), choices.sort);
  if (choices.group === 'none') return shown.map(rowOf);
  return groupPlans(shown, choices.group, choices.sort, now).flatMap((group): PlanFileRow[] => {
    const key = `g:${choices.group}:${group.key}`;
    const open = !closed.has(key);
    return [{ kind: 'group', key, title: `${group.title} (${group.plans.length})`, open }, ...(open ? group.plans.map(rowOf) : [])];
  });
}

/** When it was edited, or created when sorting by that. */
function whenText(plan: Plan, sort: string, now: number): string {
  if (sort === 'created' && plan.created) return `created ${relativeTime(plan.created, now)}`;
  return relativeTime(plan.modified, now);
}

export function planListRow(row: PlanFileRow, choices: PlanChoices, now: number): ListRow {
  if (row.kind === 'group') return { title: `${row.open ? '▾' : '▸'} ${plainText(row.title)}`, tone: 'accent' };
  const { plan } = row;
  const detail = [whenText(plan, choices.sort, now), planPlaceLabel(plan, choices.group)].filter(Boolean).join(' · ');
  return { title: plainText(plan.title || plan.filename), detail: plainText(detail), indent: choices.group === 'none' ? 0 : 2 };
}

export function emptyPlansText(plans: readonly Plan[], { choices, found }: Pick<PlanShown, 'choices' | 'found'>): string {
  if (!plans.length) return 'No plans found in ~/.claude/plans/';
  if (!activePlanFilterCount(choices)) return 'No plans match the search.';
  return found ? 'No plan matches the search and these filters.' : 'No plan matches these filters.';
}
