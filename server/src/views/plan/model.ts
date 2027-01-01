// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's plan and todos as rows of a list: what shows, how a row reads, and the change a key asks of one.
import { active, archived } from '@axiboard/shared/plan-entries';
import { phaseItemPrompt, phasePrompt, todoPrompt } from '@axiboard/shared/plan-prompts';
import type { Phase, PlanChange, PlanItem, ProjectPlan } from '@axiboard/shared/remote/dto';
import type { ListRow } from '../../ui/kit';
import { plainText } from '../../ui/plain-text';

export type PlanPart = 'plan' | 'todos';

export type PlanRow = { readonly kind: 'phase'; readonly phase: Phase; readonly open: boolean } | { readonly kind: 'item'; readonly phase: Phase; readonly item: PlanItem } | { readonly kind: 'todo'; readonly item: PlanItem };

export interface PlanChoices {
  /** The phases the user opened or closed, by their key. */
  readonly toggled: ReadonlyMap<string, boolean>;
  /** The archive too: the archived phases, the done todos. */
  readonly showDone: boolean;
}

export const phaseKey = (phase: Phase): string => phase.id ?? String(phase.line);

export function rowKey(row: PlanRow): string {
  return row.kind === 'phase' ? `phase:${phaseKey(row.phase)}` : `${row.kind}:${row.item.id ?? row.item.line}`;
}

/** The id the computer keeps for what the row is, to change it by. */
export const idOf = (row: PlanRow): string | undefined => (row.kind === 'phase' ? row.phase.id : row.item.id);
export const textOf = (row: PlanRow): string => (row.kind === 'phase' ? row.phase.title : row.item.text);
export const doneOf = (row: PlanRow): boolean => (row.kind === 'phase' ? row.phase.done : row.item.done);

/** A phase is open as long as it is the next one to work on, until the user says otherwise. */
function isOpen(data: ProjectPlan, phase: Phase, toggled: PlanChoices['toggled']): boolean {
  return toggled.get(phaseKey(phase)) ?? (!phase.archivedAt && phase.line === data.plan.next?.line);
}

function phaseRows(data: ProjectPlan, { toggled, showDone }: PlanChoices): PlanRow[] {
  const { phases } = data.plan;
  const shown = [...active(phases), ...(showDone ? archived(phases) : [])];
  return shown.flatMap((phase): PlanRow[] => {
    const open = !phase.single && isOpen(data, phase, toggled);
    return [{ kind: 'phase', phase, open }, ...(open ? phase.items.map((item): PlanRow => ({ kind: 'item', phase, item })) : [])];
  });
}

function todoRows(data: ProjectPlan, { showDone }: PlanChoices): PlanRow[] {
  return data.todos.filter((todo) => showDone || !todo.done).map((item) => ({ kind: 'todo', item }));
}

export const planRows = (data: ProjectPlan, part: PlanPart, choices: PlanChoices): PlanRow[] => (part === 'plan' ? phaseRows(data, choices) : todoRows(data, choices));

function arrowOf(phase: Phase, open: boolean): string {
  if (phase.single) return ' ';
  return open ? '▾' : '▸';
}

/** What else a row says: the factory's mark on it, and how many sessions worked on it. */
interface RowFacts {
  readonly factory: string;
  readonly sessions: number;
}

const NO_FACTS: RowFacts = { factory: '', sessions: 0 };

const sessionsText = (count: number): string => `${count} session${count === 1 ? '' : 's'}`;

const saidOf = ({ factory, sessions }: RowFacts): string[] => [factory, sessions ? sessionsText(sessions) : ''].filter(Boolean);

export function listRow(row: PlanRow, facts: RowFacts = NO_FACTS): ListRow {
  const done = doneOf(row);
  const mark = done ? '[x]' : '[ ]';
  const said = saidOf(facts);
  if (row.kind !== 'phase') return { title: plainText(row.item.text), mark, indent: row.kind === 'item' ? 4 : 0, tone: done ? 'muted' : 'text', ...(said.length ? { detail: said.join(' · ') } : {}) };
  const { phase, open } = row;
  const arrow = arrowOf(phase, open);
  const counted = phase.single ? [] : [`${phase.ticked}/${phase.items.length}`];
  return { title: `${arrow} ${plainText(phase.title)}`, mark, detail: [...counted, ...(phase.archivedAt ? ['archived'] : []), ...said].join(' · '), tone: done ? 'muted' : 'accent' };
}

/** The line over the list. */
export function partTitle(data: ProjectPlan, part: PlanPart): string {
  if (part === 'plan') return data.plan.total ? `Plan · ${data.plan.done} of ${data.plan.total} done` : 'Plan';
  return data.todos.length ? `Todos · ${data.todos.filter((todo) => !todo.done).length} open` : 'Todos';
}

export function emptyText(data: ProjectPlan, part: PlanPart): string {
  if (part === 'todos') return data.todos.length ? 'Everything is done.' : 'Nothing open. Any session can add a todo, or add one here.';
  return data.plan.phases.length ? 'No active phase: what is done is in the archive.' : 'No plan yet. Ask a session for one, or add the first phase.';
}

/** How many the key that shows the done ones would add. */
export function hiddenCount(data: ProjectPlan, part: PlanPart): number {
  return part === 'plan' ? archived(data.plan.phases).length : data.todos.filter((todo) => todo.done).length;
}

/** The ids of the entries the row can trade places with, in their order, its own among them. */
function siblings(data: ProjectPlan, row: PlanRow): string[] {
  const ids = (entries: readonly { id?: string }[]): string[] => entries.flatMap((entry) => (entry.id ? [entry.id] : []));
  if (row.kind === 'item') return ids(row.phase.items);
  if (row.kind === 'todo') return ids(data.todos.filter((todo) => todo.done === row.item.done));
  return ids(row.phase.archivedAt ? archived(data.plan.phases) : active(data.plan.phases));
}

/** The change that moves the row one place up or down; null at the end of its list. */
export function moveChange(data: ProjectPlan, row: PlanRow, step: 1 | -1): PlanChange | null {
  const id = idOf(row);
  const ids = siblings(data, row);
  const at = id ? ids.indexOf(id) : -1;
  const to = at + step;
  if (!id || at < 0 || to < 0 || to >= ids.length) return null;
  // `after` is the entry it goes behind: null is the first place.
  const after = step === 1 ? ids[to] : ids[to - 1];
  return { op: 'move', id, after: after ?? null };
}

export interface PlanStart {
  readonly prompt: string;
  /** What the computer links the session to. */
  readonly file: PlanPart;
  readonly itemText: string;
}

/** The session the row starts: its first message and what it is about. */
export function startOf(data: ProjectPlan, row: PlanRow): PlanStart {
  const itemText = textOf(row);
  if (row.kind === 'todo') return { prompt: todoPrompt(data, row.item), file: 'todos', itemText };
  if (row.kind === 'phase') return { prompt: phasePrompt(data, row.phase), file: 'plan', itemText };
  return { prompt: phaseItemPrompt(data, row.phase, row.item), file: 'plan', itemText };
}
