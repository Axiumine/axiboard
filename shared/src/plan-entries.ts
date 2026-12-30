// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// plan-entries.ts — which phases and todos of a project's plan are still in use: the computer sends the archive with them,
// each archived one with its `archivedAt`.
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

export { active, archived, hasActive };
