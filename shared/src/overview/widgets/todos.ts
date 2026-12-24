// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// todos.ts — the widgets of the Todos tab.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { PlanItem, ProjectPlan } from '../../remote/dto';
import { CATALOG } from '../catalog';
import type { PlanSource, PlanWeek } from '../sources-plan';
import type { Bar, WidgetView } from '../types';
import { fromSources } from '../view-state';
import type { WidgetDef } from '../widget';
import { countingNote, entryRow, isReadOnly, readOnlyNote, undatedText, weekAt } from './plan-entry';

const isOpen = ({ done }: PlanItem): boolean => !done;

function todosView(plan: ProjectPlan): WidgetView {
  const canChange = !isReadOnly(plan);
  const open = plan.todos.filter(isOpen);
  const done = plan.todos.length - open.length;
  const none = 'No open todos';
  if (!open.length && !canChange) return { state: 'empty', text: none };
  const count = [open.length ? `${open.length} open` : '', done ? `${done} done` : ''].filter(Boolean).join(' · ');
  return {
    state: 'ready',
    body: { kind: 'rows', rows: open.map(todo => entryRow(todo, { file: 'todos', canChange })), none, ...(canChange && { addTodo: true }) },
    ...(count && { count }),
    total: open.length,
    ...(!canChange && { note: readOnlyNote('todos') }),
  };
}

function quickView(plan: ProjectPlan): WidgetView {
  return {
    state: 'ready',
    body: isReadOnly(plan) ? { kind: 'text', lines: [{ text: readOnlyNote('todos') }] } : { kind: 'own' },
    count: `${plan.todos.filter(isOpen).length} open`,
  };
}

/** How many weeks a chart shows, with this one. */
const SHOWN = 8;

interface Counted { week: PlanWeek; opened: number; closed: number }

/**
 * What was opened and closed in each of the weeks there is all of, or at least a part. A todo that was closed before the
 * dates were kept is in none: it cannot be said when.
 */
function countWeeks({ todos, weeks, since }: PlanSource, now: number): Counted[] {
  const start = since?.at ?? Infinity;
  const times = todos.filter(({ done, doneAt }) => !done || doneAt).map(({ createdAt, doneAt }) => ({ opened: Date.parse(createdAt ?? ''), closed: Date.parse(doneAt ?? '') }));
  const ended = weeks.slice(0, weekAt(weeks, now) + 1).map((week, index) => ({ week, end: weeks[index + 1]?.at ?? Infinity }));
  return ended.filter(({ end }) => end > start).slice(-SHOWN).map(({ week, end }) => {
    // Those read from the files when the counting began were there before.
    const isIn = (at: number): boolean => at > start && at >= week.at && at < end;
    return { week, opened: times.filter(({ opened }) => isIn(opened)).length, closed: times.filter(({ closed }) => isIn(closed)).length };
  });
}

/** “17 Nov”, “24”, “1 Dec”: the month where it changes. Two in a row would not fit: the first week leaves it to the next. */
function labelOf({ day, month }: PlanWeek, before: PlanWeek | undefined, next: PlanWeek | undefined): string {
  const isSaid = before ? before.month === month : next !== undefined && next.month !== month;
  return isSaid ? String(day) : `${day} ${month}`;
}

/** All that a week's columns say. */
function titleOf({ week, opened, closed }: Counted, isLast: boolean): string {
  const name = isLast ? 'This week' : `Week of ${week.day} ${week.month}`;
  return `${name}: ${opened} opened, ${closed} closed`;
}

function trendView(plan: PlanSource, now: number): WidgetView {
  if (isReadOnly(plan)) return { state: 'empty', text: undatedText('todos') };
  const weeks = countWeeks(plan, now);
  const most = Math.max(0, ...weeks.flatMap(({ opened, closed }) => [opened, closed]));
  const counting = countingNote(plan);
  if (!most) return { state: 'empty', text: counting.note ? 'Nothing to count yet' : `Nothing opened or closed for ${SHOWN} weeks` };
  const bars = weeks.map((counted, index): Bar => ({
    key: String(counted.week.at),
    label: labelOf(counted.week, weeks[index - 1]?.week, weeks[index + 1]?.week),
    share: counted.opened / most, text: String(counted.opened),
    second: { share: counted.closed / most, text: String(counted.closed) },
    title: titleOf(counted, index === weeks.length - 1),
  }));
  return {
    state: 'ready',
    body: { kind: 'bars', as: 'columns', series: ['Opened', 'Closed'], bars },
    count: `${plan.todos.filter(isOpen).length} open`,
    ...counting,
  };
}

const todos: WidgetDef = {
  ...CATALOG.todos,
  sources: ['plan'],
  shape: 'rows',
  view: input => fromSources(input, ['plan'], ({ plan }) => todosView(plan)),
};

const quicktodo: WidgetDef = {
  ...CATALOG.quicktodo,
  sources: ['plan'],
  shape: 'own',
  view: input => fromSources(input, ['plan'], ({ plan }) => quickView(plan)),
};

const todotrend: WidgetDef = {
  ...CATALOG.todotrend,
  sources: ['plan'],
  shape: 'bars',
  view: input => fromSources(input, ['plan'], ({ plan }) => trendView(plan, input.now)),
};

export { quicktodo, todos, todotrend };
