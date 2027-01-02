// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { SheetOption } from '@/components/Sheet';
import type { Phase, PlanItem, ProjectPlan } from '@/projects/model';
import { hasArchive, shelvesOf } from '@/projects/plan';
import { moveOp } from '@axiboard/shared/plan-entries';
import type { PlanWrites } from './usePlanWrites';

// The menu of a phase, of an item and of a todo, as the desktop's "…" has it: what can be done to the entry where it is now.

/** What a menu was opened on. An item has its phase; a phase is there alone. */
export type Entry = { file: 'plan'; phase: Phase; item?: undefined } | { file: 'plan'; phase: Phase; item: PlanItem } | { file: 'todos'; item: PlanItem };

type Asked = {
  data: ProjectPlan;
  entry: Entry;
  writes: PlanWrites;
  onStart: () => void;
  onEdit: () => void;
  /** Asks for the text of a new item of the phase. */
  onAddItem: (phase: Phase) => void;
  /** Rows of a phase that is done (Draw the lessons…). */
  lessons: SheetOption[];
};

export const textOf = (entry: Entry): string => (entry.item ? entry.item.text : entry.phase.title);
const idOf = (entry: Entry): string | undefined => (entry.item ?? entry.phase).id;

/** The entries it is among, in the order they are shown. An archived phase has no place. */
function siblingsOf(data: ProjectPlan, entry: Entry): readonly { id?: string }[] {
  const shelves = shelvesOf(data);
  if (entry.file === 'todos') return entry.item.done ? shelves.doneTodos : shelves.todos;
  if (!entry.item) return shelves.phases;
  return data.plan.phases.find(({ id }) => id === entry.phase.id)?.items ?? [];
}

/** The menu stays open on a move: an entry often goes more than one place. */
function moveRows({ data, entry, writes }: Asked, id: string): SheetOption[] {
  if (!entry.item && entry.phase.archivedAt) return [];
  const list = siblingsOf(data, entry);
  const at = list.findIndex((one) => one.id === id);
  const row = (label: string, step: -1 | 1): SheetOption => {
    const change = moveOp(list, at, step);
    return { label, stay: true, disabled: !change, onPress: () => void (change && writes.apply(change)) };
  };
  return [row('Move up', -1), row('Move down', 1)];
}

/** By its id: an archive is kept by a computer that has the plan in its database. */
function archiveRows({ data, entry, writes }: Asked, id: string): SheetOption[] {
  if (entry.item || !hasArchive(data)) return [];
  const isArchived = !!entry.phase.archivedAt;
  return [{ label: isArchived ? 'Unarchive' : 'Archive', onPress: () => void writes.apply({ op: isArchived ? 'unarchive' : 'archive', id }) }];
}

export function entryOptions(asked: Asked): SheetOption[] {
  const { entry, writes, lessons, onStart, onEdit, onAddItem } = asked;
  const phase = entry.item ? null : entry.phase;
  const id = idOf(entry);
  const canArrange = writes.canArrange && !!id;
  const start = { label: phase ? 'Start a session on this phase' : 'Start a session on this', onPress: onStart };
  if (writes.isReadOnly) return [start];
  return [
    start,
    ...(phase && canArrange && !phase.archivedAt ? [{ label: 'Add an item…', onPress: () => onAddItem(phase) }] : []),
    // The heading of a phase with items is renamed by its id only.
    ...(!phase || phase.single || canArrange ? [{ label: phase ? 'Rename…' : 'Edit…', onPress: onEdit }] : []),
    ...(canArrange ? moveRows(asked, id) : []),
    ...(id ? archiveRows(asked, id) : []),
    ...lessons,
    ...(canArrange ? [{ label: phase ? 'Delete the phase' : 'Delete', destructive: true, onPress: () => void writes.remove({ id, text: textOf(entry) }) }] : []),
  ];
}
