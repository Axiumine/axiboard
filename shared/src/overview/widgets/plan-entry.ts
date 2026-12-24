// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// plan-entry.ts — what the widgets of the Plan and Todos tabs have in common: an item or a todo as a row, a plan that is
// still in its files, and from when what was closed is counted.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { PlanItem } from '../../remote/dto';
import type { PlanSource } from '../sources-plan';
import type { Row } from '../types';

type PlanFile = 'plan' | 'todos';

const FILES: Readonly<Record<PlanFile, string>> = { plan: 'plan-tracker.md', todos: 'todos.md' };

/** The plan is still in its files: it can be read, and not changed from here. */
const isReadOnly = ({ store }: Pick<PlanSource, 'store'>): boolean => store === 'files';

const readOnlyNote = (file: PlanFile): string => `Read only: still in ${FILES[file]}`;
/** The files say what is done, and not since when. */
const undatedText = (file: PlanFile): string => `No dates while it is in ${FILES[file]}`;

/** An item or a todo to tick and to start, or as it is where it cannot be changed. */
function entryRow({ id, line, text, done }: PlanItem, { file, canChange }: { file: PlanFile; canChange: boolean }): Row {
  if (!canChange || id === undefined) return { key: id ?? `line:${line}`, icon: done ? 'check' : 'todo', ...(done && { tone: 'good', state: 'done' }), text };
  return {
    key: id, icon: 'todo', text,
    check: { done, action: { op: 'set-plan-item', id, done: !done } },
    ...(!done && { buttons: [{ label: 'Start', action: { op: 'start-plan-item', file, id } }] }),
  };
}

/** “1 phase”, “7 phases”. */
const countOf = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

/** Which of the weeks is the one `now` is in: the last that has begun. */
const weekAt = (weeks: PlanSource['weeks'], now: number): number => weeks.filter(({ at }) => at <= now).length - 1;

/** What is said while the first of the weeks told is not all counted. */
const countingNote = ({ since, weeks }: PlanSource): { note?: string } => (since && since.at > (weeks[0]?.at ?? Infinity) ? { note: `Counting since ${since.day}` } : {});

export { countingNote, countOf, entryRow, isReadOnly, readOnlyNote, undatedText, weekAt };
