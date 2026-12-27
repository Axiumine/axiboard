// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entries the tests of the Plan and Todos rows draw, and how they read what was drawn.
import { act } from '@testing-library/react';
import type { PlanData, PlanItem, PlanPhase } from './plan-model';

export const item = (id: string | undefined, text: string, more: Partial<PlanItem> = {}): PlanItem => ({ ...(id === undefined ? {} : { id }), line: 3, text, done: false, ...more });
export const phase = (id: string | undefined, title: string, items: PlanItem[] = [], more: Partial<PlanPhase> = {}): PlanPhase => ({ ...(id === undefined ? {} : { id }), line: 1, title, headingDone: null, done: false, ticked: 0, items, archivedAt: null, ...more });

/** The answer without one of its parts, as main leaves it out of a plan or a list it has not got. */
export function without(data: PlanData, part: 'plan' | 'todos'): PlanData {
  const copy: PlanData = { ...data };
  Reflect.deleteProperty(copy, part);
  return copy;
}

/** The value of a lookup that must have found one. */
export function must<T>(value: T | null | undefined): T {
  if (value === undefined || value === null) throw new Error('Missing value');
  return value;
}

export const answerOf = (phases: PlanPhase[], more: Partial<PlanData> = {}): PlanData => ({
  ok: true,
  trackerPath: '/t',
  planPath: '/p',
  todosPath: '/d',
  store: 'db',
  links: [],
  plan: { phases, done: 0, total: 0, next: phases[0] ?? null },
  todos: [],
  ...more,
});

export const GO = item('i1', 'go');
export const DONE = item('i2', 'went', { done: true });
export const NOW = phase('now', 'Now', [GO, DONE], { ticked: 1 });

export const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

export function pick(root: ParentNode, selector: string, nth = 0): Element {
  const found = Array.from(root.querySelectorAll(selector)).at(nth);
  if (!found) throw new Error(`Nothing matches ${selector}`);
  return found;
}

export function box(root: ParentNode, selector: string, nth = 0): HTMLInputElement {
  const found = pick(root, selector, nth);
  if (!(found instanceof HTMLInputElement)) throw new Error(`${selector} is not an input`);
  return found;
}
