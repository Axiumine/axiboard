// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be handed over in a project: its open todos and the open items of its plan. What the software factory has
// marked or has a job on, and what waits in the queue already, is shown and cannot be chosen.

import type { HandOverChoice, HandOverRequest } from '../../common/ipc/agents-unattended-api';
import { fieldsOf, isList } from '../../common/unknown-values';
import type { PlanSnapshot } from '../plan-store-view';
import type { NightItem } from './night-store';

export interface Taken {
  /** Keys as the factory writes them: `todo:<id>`, `plan:<id>`. */
  factory: ReadonlySet<string>;
  queued: ReadonlySet<string>;
}

const BY_FACTORY = 'The software factory has it.';
const QUEUED = 'Already handed over.';

function takenText({ factory, queued }: Taken, key: string, id: string): string {
  if (factory.has(key)) return BY_FACTORY;
  return queued.has(id) ? QUEUED : '';
}

export function handOverChoices({ phases, todos }: { phases: PlanSnapshot['plan']['phases']; todos: PlanSnapshot['todos'] }, taken: Taken): HandOverChoice[] {
  const open = todos.filter((todo) => !todo.done && !todo.archivedAt).map(({ id, text }): HandOverChoice => ({ kind: 'todo', id, text, phase: null, taken: takenText(taken, `todo:${id}`, id) }));
  const items = phases.filter((phase) => !phase.done && !phase.archivedAt).flatMap((phase) => phase.items.filter((item) => !item.done).map(({ id, text }): HandOverChoice => ({ kind: 'item', id, text, phase: phase.title, taken: takenText(taken, `plan:${id}`, id) })));
  return [...open, ...items];
}

/** The most that run at once. */
export const MOST_PARALLEL = 6;
export const MOST_ITEMS = 20;
/** The latest a window can end after now. */
export const FARTHEST_MS = 8 * 24 * 60 * 60 * 1000;

const whole = (value: unknown, least: number, most: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most;

/** The repository a request names, when it names one. */
const named = (repository: unknown): { repository?: string } => (typeof repository === 'string' && repository ? { repository } : {});

/** The request as a window sent it, checked; null when it cannot be one. */
export function readHandOver(value: unknown, now: number): HandOverRequest | null {
  const { projectId, repository, entryIds, profileId, startAt, until, parallel } = fieldsOf(value);
  if (typeof projectId !== 'string' || typeof profileId !== 'string' || !isList(entryIds)) return null;
  const ids = entryIds.filter((id) => typeof id === 'string');
  if (!ids.length || ids.length > MOST_ITEMS) return null;
  if (!whole(startAt, 0, now + FARTHEST_MS) || !whole(until, now + 1, now + FARTHEST_MS) || until <= startAt || !whole(parallel, 1, MOST_PARALLEL)) return null;
  return { projectId, entryIds: ids, profileId, startAt, until, parallel, ...named(repository) };
}

/** The rows of the queue for what was chosen. */
export function nightItems(request: HandOverRequest & { repository: string }, choices: readonly HandOverChoice[], newId: () => string): NightItem[] {
  const batchId = newId();
  const { projectId, repository, profileId, startAt, until, parallel } = request;
  return choices
    .filter((choice) => !choice.taken && request.entryIds.includes(choice.id))
    .map(({ kind, id, text }) => ({ id: newId(), batchId, projectId, repository, source: kind, text, entryId: id, profileId, startAt, until, parallel, status: 'queued', sessionId: null, branch: null, detail: '', startedAt: null, endedAt: null }));
}

/** The branch of an item: its words and the start of its id. */
export function nightBranch({ text, id }: Pick<NightItem, 'text' | 'id'>): string {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .split('-')
    .filter(Boolean)
    .join('-')
    .slice(0, 40);
  return `night/${words || 'task'}-${id.slice(0, 6)}`;
}

/** The first message of the session: the item, and what is left to the user. */
export function nightPrompt({ source, text }: Pick<NightItem, 'source' | 'text'>): string {
  const what = source === 'todo' ? 'todo' : 'item of the plan';
  return `This ${what} was handed to you to work on while the user is away:\n\n${text}\n\nYou are in a worktree and a branch of its own. Commit your work on this branch. Do not merge, do not push and do not open a pull request: the user reviews the branch. If you need a decision only the user can take, say so and stop.`;
}
