// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-todos.ts: the todos the factory adds by itself (work it found, the parts of a large item, lessons), and what it remembers of them. They
// are plain todos of the project: the user reads, changes, marks and deletes them like any other.
import { workItemKey } from '../../common/factory/work-item';
import type { FactoryJob } from '../../common/factory/types';
import { fieldsOf, isList } from '../../common/unknown-values';
import type { EngineCtx } from './engine-core';

const NOTE = 'found';
const MAX_KEPT = 200;

interface Found {
  /** The todo for the failing checks of the base branch, and which checks they were. */
  ci?: { key: string; names: string };
  /** The todo for a Dependabot alert, and the alerts that had one. */
  alert?: { key: string };
  alerts: number[];
  /** The todos that are parts of a larger item: they are not split again. */
  parts: string[];
}

function foundOf(ctx: EngineCtx, projectId: string): Found {
  const kept = fieldsOf(ctx.deps.store.note(projectId, NOTE)) as Partial<Found>;
  return { ...kept, alerts: isList(kept.alerts) ? kept.alerts : [], parts: isList(kept.parts) ? kept.parts : [] };
}

/** Keeps `patch` over what is known now. */
function keepFound(ctx: EngineCtx, projectId: string, patch: Partial<Found>): void {
  const next = { ...foundOf(ctx, projectId), ...patch };
  ctx.deps.store.saveNote(projectId, NOTE, { ...next, alerts: next.alerts.slice(-MAX_KEPT), parts: next.parts.slice(-MAX_KEPT) });
}

/** The checks of the base branch pass again: the next failure is a new one. */
function forgetChecks(ctx: EngineCtx, projectId: string): void {
  const next = foundOf(ctx, projectId);
  delete next.ci;
  ctx.deps.store.saveNote(projectId, NOTE, next);
}

/** Adds these todos, marked for the autopilot or not, and gives their keys. */
function addTodos(ctx: EngineCtx, projectId: string, texts: string[], marked: boolean): string[] {
  const { planOps, store, emit } = ctx.deps;
  const result = planOps(
    projectId,
    texts.map((text) => ({ op: 'add_todo', text })),
  );
  if ('error' in result) throw new Error(`The todos could not be added: ${result.error}`);
  const keys = result.created.map((id) => workItemKey('todo', id));
  if (marked) for (const key of keys) store.setMark(projectId, key, true);
  emit(projectId);
  return keys;
}

/** Whether the job repairs the failing checks of the base branch: it does not wait for them to pass. */
const repairsBase = (ctx: EngineCtx, job: FactoryJob): boolean => foundOf(ctx, job.projectId).ci?.key === job.item.key;

/** The key the weekly look at the last jobs is stopped by. */
const lessonsKey = (projectId: string): string => `${projectId}\0lessons`;

export { addTodos, forgetChecks, foundOf, keepFound, lessonsKey, repairsBase };
