// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The way back from changes to a plan that were asked by voice (voice/tools/plan.ts):
// what undoes each one, written in the log of changes as they are made, and a
// seal of the entries they left, as only what is still as they left it is undone.

import { createHash } from 'node:crypto';
import { isList, isRecord } from '../../common/unknown-values';
import type { PlanEntryView, PlanTools } from '../session-control-tools';
import type { Values } from './change-log';

type Plan = { phases: PlanEntryView[]; todos: PlanEntryView[] };
type Op = Record<string, unknown>;

/** An entry of a plan, wherever it is in it. */
export interface PlanEntry {
  kind: 'phase' | 'item' | 'todo';
  id: string;
  text: string;
  isDone: boolean;
  isArchived: boolean;
  /** The phase of an item. */
  phase: string | null;
  /** The one before it in its list, null for the first. */
  after: string | null;
}

function listed(kind: PlanEntry['kind'], entries: readonly PlanEntryView[], phase: string | null = null): PlanEntry[] {
  return entries.map(({ id, title, text, done, archivedAt }, index) => ({
    kind,
    id,
    text: title ?? text ?? '',
    isDone: done,
    isArchived: Boolean(archivedAt),
    phase,
    after: entries[index - 1]?.id ?? null,
  }));
}

/** The phases, each with its items after it, then the todos. */
export function entriesOf({ phases, todos }: Plan): PlanEntry[] {
  const ofPhases = listed('phase', phases).flatMap((phase, index) => [phase, ...listed('item', phases[index]?.items ?? [], phase.id)]);
  return [...ofPhases, ...listed('todo', todos)];
}

const BACK = new Map<unknown, (entry: PlanEntry) => Op>(
  Object.entries({
    set_done: ({ id, isDone }) => ({ op: 'set_done', id, done: isDone }),
    set_text: ({ id, text }) => ({ op: 'set_text', id, text }),
    delete: ({ id }) => ({ op: 'restore', id }),
    archive: ({ id, isArchived }) => ({ op: isArchived ? 'archive' : 'unarchive', id }),
    move: ({ id, after, phase }) => ({ op: 'move', id, after, ...(phase !== null && { phase }) }),
  } satisfies Record<string, (entry: PlanEntry) => Op>),
);

/** What takes back each change, the last one first. */
function opposites(before: readonly PlanEntry[], ops: readonly Op[], created: readonly string[]): Op[] {
  const known = new Map(before.map((entry) => [entry.id, entry]));
  const back = ops.flatMap((op) => {
    const entry = known.get(String(op.id));
    const undone = entry && BACK.get(op.op)?.(entry);
    return undone ? [undone] : [];
  });
  return [...created.map((id) => ({ op: 'delete', id })), ...back].reverse();
}

function sealOf(plan: Plan, ids: readonly string[]): string {
  const now = new Map(entriesOf(plan).map(({ id, text, isDone, phase }) => [id, [text, isDone, phase]]));
  return createHash('sha256')
    .update(JSON.stringify(ids.map((id) => now.get(id) ?? null)))
    .digest('hex');
}

/** Makes the changes, and says what the log needs to take them back; null when they changed nothing. */
export function changePlan(plans: PlanTools, { projectId, ops, by }: { projectId: string; ops: Op[]; by: string }): { error: string } | { before: Values; after: Values } | null {
  const before = plans.read(projectId);
  if ('error' in before) return before;
  const made = plans.applyOps(projectId, ops, by);
  if (!made.ok) return { error: made.error };
  const after = plans.read(projectId);
  if (!made.changed || 'error' in after) return null;
  const ids = [...made.created, ...ops.flatMap(({ id }) => (typeof id === 'string' ? [id] : []))];
  return { before: { ops: opposites(entriesOf(before), ops, made.created) }, after: { ids, seal: sealOf(after, ids) } };
}

const CHANGED = 'It was changed since, so it is left as it is.';

/** Takes back what changePlan wrote in the log. */
export function undoPlan(plans: PlanTools | undefined, { projectId, before, after, by }: { projectId: string; before: Values; after: Values; by: string }): { error: string } | null {
  const plan = plans?.read(projectId);
  if (!plans || !plan) return { error: 'The plan cannot be read now.' };
  if ('error' in plan) return plan;
  const ids = isList(after.ids) ? after.ids.map(String) : [];
  if (sealOf(plan, ids) !== after.seal) return { error: CHANGED };
  const result = plans.applyOps(projectId, isList(before.ops) ? before.ops.filter(isRecord) : [], by);
  return result.ok ? null : { error: result.error };
}
