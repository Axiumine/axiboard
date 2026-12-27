// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan of a project as its readers have it (plan-store.ts): the entries as a tree, the snapshot the Plan tab, a phone
// and the sessions' tools read, and the Markdown the files of 1.5 had.

import * as serializer from '../../shared/src/plan-serializer';
import { marksOf, phaseDone, type PlanMarks } from './plan-marks';
import type { PlanEntryRow } from './plan-types';

export interface PlanItemView extends PlanMarks {
  id: string;
  line: number;
  text: string;
  done: boolean;
  /** A todo's: when it was added, and when it went into the archive. An item has no archive of its own, it goes with its phase. */
  createdAt?: string;
  archivedAt?: string | null;
}
export interface PhaseView extends PlanMarks {
  id: string;
  title: string;
  line: number;
  headingDone: boolean | null;
  items: PlanItemView[];
  ticked: number;
  done: boolean;
  /** When it went into the archive, null while it is active. */
  archivedAt: string | null;
}
/** How much is in the archive: what a reader that leaves it out still counts. */
export interface PlanArchiveCounts {
  phases: number;
  phasesDone: number;
  todos: number;
  todosDone: number;
}
export interface PlanView {
  phases: PhaseView[];
  done: number;
  total: number;
  next: PhaseView | null;
}

/** The plan as the page and a phone read it, besides the paths and the flags projects.ts adds. */
export interface PlanSnapshot {
  plan: PlanView;
  todos: PlanItemView[];
  archive: PlanArchiveCounts;
  /** ids[line] of the tracker's and the todos' Markdown: the entry on that line. */
  trackerIds: (string | null)[];
  todoIds: (string | null)[];
}

export const byPlace = (a: PlanEntryRow, b: PlanEntryRow): number => a.position - b.position || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** The live entries of a project, in order: the phases with their items, and the todos. */
interface Tree {
  all: Map<string, PlanEntryRow>;
  phases: { row: PlanEntryRow; items: PlanEntryRow[] }[];
  todos: PlanEntryRow[];
}

export function treeOf(rows: PlanEntryRow[]): Tree {
  const all = new Map(rows.map((row) => [row.id, row]));
  const live = rows.filter((row) => !row.deletedAt);
  const phases = live
    .filter((row) => row.kind === 'phase')
    .sort(byPlace)
    .map((row) => ({ row, items: Array.of<PlanEntryRow>() }));
  const items = new Map(phases.map((phase) => [phase.row.id, phase.items]));
  for (const row of live) {
    if (row.kind === 'item' && row.phaseId) items.get(row.phaseId)?.push(row);
  }
  for (const list of items.values()) list.sort(byPlace);
  const todos = live.filter((row) => row.kind === 'todo').sort(byPlace);
  return { all, phases, todos };
}

/** Where each entry is in the Markdown: the line of its id. */
const linesOf = (ids: (string | null)[]) => new Map(ids.flatMap((id, line): [string, number][] => (id ? [[id, line]] : [])));

/** A phase of the tree as the serializer takes it, with what its view keeps of the row. */
function phaseEntry({ row: phase, items }: Tree['phases'][number]) {
  return {
    id: phase.id,
    text: phase.text,
    done: phase.done === null ? null : !!phase.done,
    isDone: phaseDone(phase, items),
    kept: { archivedAt: phase.archivedAt, ...marksOf(phase, phaseDone(phase, items)) },
    items: items.map((item) => ({ id: item.id, text: item.text, done: !!item.done, ...marksOf(item, !!item.done) })),
  };
}

const todoEntry = (todo: PlanEntryRow) => ({ id: todo.id, text: todo.text, done: !!todo.done, createdAt: todo.createdAt, archivedAt: todo.archivedAt, ...marksOf(todo, !!todo.done) });

function phaseView(phase: ReturnType<typeof phaseEntry>, lines: Map<string, number>): PhaseView {
  const items = phase.items.map((item) => ({ ...item, line: Number(lines.get(item.id)) }));
  const ticked = items.filter((item) => item.done).length;
  return { id: phase.id, title: phase.text, line: Number(lines.get(phase.id)), headingDone: phase.done, items, ticked, done: phase.isDone, ...phase.kept };
}

function archiveCounts(phases: PhaseView[], todos: { done: boolean; archivedAt: string | null }[]): PlanArchiveCounts {
  const archivedPhases = phases.filter((phase) => phase.archivedAt);
  const archivedTodos = todos.filter((todo) => todo.archivedAt);
  return {
    phases: archivedPhases.length,
    phasesDone: archivedPhases.filter((phase) => phase.done).length,
    todos: archivedTodos.length,
    todosDone: archivedTodos.filter((todo) => todo.done).length,
  };
}

export function snapshotOf(rows: PlanEntryRow[]): PlanSnapshot {
  const tree = treeOf(rows);
  const phases = tree.phases.map(phaseEntry);
  const todos = tree.todos.map(todoEntry);
  const tracker = serializer.renderTracker(phases);
  const todoText = serializer.renderTodos(todos);
  const trackerLines = linesOf(tracker.ids);
  const todoLines = linesOf(todoText.ids);
  const phaseViews = phases.map((phase) => phaseView(phase, trackerLines));
  return {
    plan: {
      phases: phaseViews,
      done: phaseViews.filter((phase) => phase.done).length,
      total: phaseViews.length,
      next: phaseViews.find((phase) => !phase.done && !phase.archivedAt) || null,
    },
    todos: todos.map((todo) => ({ ...todo, line: Number(todoLines.get(todo.id)) })),
    archive: archiveCounts(phaseViews, todos),
    trackerIds: tracker.ids,
    todoIds: todoText.ids,
  };
}

/** The id of the entry on a line of the tracker ('plan') or the todos ('todos'), as the snapshot numbers them. */
export function entryAt(shot: PlanSnapshot, kind: string, line: number): string | null {
  const ids = kind === 'todos' ? shot.todoIds : (kind === 'plan' && shot.trackerIds) || [];
  return Number.isInteger(line) ? (ids[line] ?? null) : null;
}

/** The Markdown of the tracker and the todos, as the files were before the plan moved into the database. */
export function markdownOf(shot: PlanSnapshot, projectName: string): Record<'plan-tracker.md' | 'todos.md', string> {
  const phases = shot.plan.phases.map((phase) => ({ text: phase.title, done: phase.headingDone, items: phase.items }));
  return {
    'plan-tracker.md': serializer.renderTracker(phases, `${projectName} plan tracker`).text,
    'todos.md': serializer.renderTodos(shot.todos, `${projectName} todos`).text,
  };
}
