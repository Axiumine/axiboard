// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan files as rows, grouped and sorted by the shared model (plans-list-model).
import { groupPlans, planPlaceLabel, sortPlans, type Plan } from '@axiboard/shared/plans-list-model';
import { relativeTime } from '@axiboard/shared/session-rows';
import type { ListRow } from '../../ui/kit';

export type PlanFileRow = { readonly kind: 'group'; readonly key: string; readonly title: string } | { readonly kind: 'plan'; readonly key: string; readonly plan: Plan };

export const planKey = (plan: Plan): string => `${plan.dir ?? ''}/${plan.filename}`;

export function planRows(plans: readonly Plan[], now = Date.now()): PlanFileRow[] {
  return groupPlans(sortPlans(plans, 'modified'), 'project', 'modified', now).flatMap((group): PlanFileRow[] => [{ kind: 'group', key: `g:${group.key}`, title: `${group.title} (${group.plans.length})` }, ...group.plans.map((plan): PlanFileRow => ({ kind: 'plan', key: planKey(plan), plan }))]);
}

export function planListRow(row: PlanFileRow, now = Date.now()): ListRow {
  if (row.kind === 'group') return { title: row.title, tone: 'accent' };
  const { plan } = row;
  const detail = [planPlaceLabel(plan, 'project'), relativeTime(plan.modified, now)].filter(Boolean).join(' · ');
  return { title: plan.title || plan.filename, detail, indent: 2 };
}
