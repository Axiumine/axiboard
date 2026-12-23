// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// plan.ts — the widgets of the Plan tab.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { active } from '../../plan-entries';
import type { Phase, PlanItem, ProjectPlan } from '../../remote/dto';
import { CATALOG } from '../catalog';
import type { Row, WidgetView } from '../types';
import { fromSources } from '../view-state';
import type { WidgetDef } from '../widget';

/** The plan is still in its files: it can be read, and not changed from here. */
const isReadOnly = ({ store }: ProjectPlan): boolean => store === 'files';

/** An item to tick and to start, or as it is where it cannot be changed. */
function itemRow({ id, line, text, done }: PlanItem, canChange: boolean): Row {
  if (!canChange || id === undefined) return { key: id ?? `line:${line}`, icon: done ? 'check' : 'todo', ...(done && { tone: 'good', state: 'done' }), text };
  return {
    key: id, icon: 'todo', text,
    check: { done, action: { op: 'set-plan-item', id, done: !done } },
    ...(!done && { buttons: [{ label: 'Start', action: { op: 'start-plan-item', file: 'plan', id } }] }),
  };
}

/** A phase with nothing left to tick is not done until someone says so. */
function closingRow({ id, items }: Phase): Row | undefined {
  if (id === undefined || items.some(({ done }) => !done)) return undefined;
  const text = items.length ? 'Mark the phase as done' : 'No items yet: mark the phase as done';
  return { key: `close:${id}`, icon: 'phase', text, check: { done: false, action: { op: 'set-plan-item', id, done: true } } };
}

function phaseView(plan: ProjectPlan): WidgetView {
  const { phases } = plan.plan;
  const current = active(phases).find(({ done }) => !done);
  if (!current) return { state: 'empty', text: phases.length ? 'Every phase is done' : 'No plan yet' };
  const canChange = !isReadOnly(plan);
  const closing = canChange ? closingRow(current) : undefined;
  const rows = [...current.items.map(item => itemRow(item, canChange)), ...(closing ? [closing] : [])];
  const count = current.items.length;
  return {
    state: 'ready',
    body: { kind: 'rows', heading: current.title, rows },
    ...(count > 0 && { count: `${current.ticked} of ${count} ${count === 1 ? 'item' : 'items'}` }),
    total: rows.length,
    ...(!canChange && { note: 'Read only: the plan is still in its files' }),
  };
}

const phase: WidgetDef = {
  ...CATALOG.phase,
  sources: ['plan'],
  shape: 'rows',
  view: input => fromSources(input, ['plan'], ({ plan }) => phaseView(plan)),
};

export { phase };
