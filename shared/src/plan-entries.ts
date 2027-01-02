// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// plan-entries.ts — which phases and todos of a project's plan are still in use: the computer sends the archive with them,
// each archived one with its `archivedAt`. And the change that moves one of them one place.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

interface Archivable {
  archivedAt?: string | null;
}
interface Entry extends Archivable {
  id?: string | undefined;
}

interface PlanEntries {
  plan?: { phases: readonly (Entry & { items: readonly Entry[] })[] };
  todos?: readonly Entry[];
}

/** The phases or todos that are not in the archive. */
const active = <T extends Archivable>(entries: readonly T[] | undefined): T[] => (entries ?? []).filter(({ archivedAt }) => !archivedAt);

/** The phases or todos in the archive, the last archived first; those of one moment, the last of the plan first. */
const archived = <T extends Archivable>(entries: readonly T[] | undefined): T[] =>
  (entries ?? [])
    .filter(({ archivedAt }) => archivedAt)
    .reverse()
    .sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));

/** Whether a phase, an item or a todo can still be ticked: it is there, and not in the archive, alone or with its phase. */
const hasActive = ({ plan, todos }: PlanEntries, id: string): boolean => [...active(todos), ...active(plan?.phases).flatMap((phase) => [phase, ...phase.items])].some((entry) => entry.id === id);

/** The change of apply-plan-ops that puts an entry after another: `after` null is the first place. */
interface MoveOp {
  op: 'move';
  id: string;
  after: string | null;
}

/** The change that moves list[index] one place up (-1) or down (1), or null at the end of the list. */
function moveOp(list: ReadonlyArray<{ id?: string | undefined }>, index: number, step: -1 | 1): MoveOp | null {
  const id = list[index]?.id;
  if (!id) return null;
  if (step < 0) return index > 0 ? { op: 'move', id, after: list[index - 2]?.id ?? null } : null;
  const next = list[index + 1]?.id;
  return next ? { op: 'move', id, after: next } : null;
}

export { active, archived, hasActive, moveOp };
