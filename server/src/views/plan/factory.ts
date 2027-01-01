// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The factory on a row of the plan or of the todos, as on the desktop: its mark or the stage of the job that works on it,
// and, while the factory is on, the keys that mark it and build it.
import { openJobOf, stageLabelOf } from '@axiboard/shared/factory-board-model';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { accepted, attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { send } from '../factory/send';
import { doneOf, idOf, textOf, type PlanRow } from './model';

/** The factory's key of a row; none for one of a plan still in its files. */
export function itemKeyOf(row: PlanRow): string | null {
  const id = idOf(row);
  if (!id) return null;
  return `${row.kind === 'todo' ? 'todo' : 'plan'}:${id}`;
}

export function factOf(state: FactoryStateDto | null, row: PlanRow): string {
  const key = itemKeyOf(row);
  if (!state?.enabled || !key) return '';
  const job = openJobOf(state.jobs, key);
  if (job) return `✦ ${stageLabelOf(job)}`;
  return state.marks?.includes(key) ? '✦ Marked for the factory' : '';
}

/** A row takes the factory's keys while it is to be done and no job works on it. */
function takenBy(state: FactoryStateDto | null, row: PlanRow | undefined): { row: PlanRow; key: string; marked: boolean } | null {
  if (!state?.enabled || !row || doneOf(row) || (row.kind === 'phase' && row.phase.archivedAt)) return null;
  const key = itemKeyOf(row);
  if (!key || openJobOf(state.jobs, key)) return null;
  return { row, key, marked: Boolean(state.marks?.includes(key)) };
}

interface FactoryRows {
  readonly factOf: (row: PlanRow) => string;
  readonly keysOf: (row: PlanRow | undefined) => KeyBinding[];
}

export function useFactoryRows(projectId: string): FactoryRows {
  const { link, dialogs } = useShell();
  const loaded = useLoaded(`plan-factory:${projectId}`, async (engine) => (projectId && engine.has('get-factory-state') ? accepted(await engine.request('get-factory-state', projectId)) : null), ['factory-changed']);
  const state = loaded.data ?? null;
  const build = async (row: PlanRow, key: string): Promise<void> => {
    if (!(await dialogs.confirm({ title: 'Build with the factory', text: plainText(textOf(row)), yes: 'Build with the factory', allows: true }))) return;
    await send(link, projectId, { op: 'enqueue', keys: [key] });
  };
  const keysOf = (current: PlanRow | undefined): KeyBinding[] => {
    const taken = takenBy(state, current);
    if (!taken) return [];
    const { row, key, marked } = taken;
    return [
      { key: 'm', label: marked ? 'unmark' : 'mark', run: () => void attempt(dialogs, () => send(link, projectId, { op: 'mark', key, on: !marked })) },
      { key: 'b', label: 'build with the factory', run: () => void attempt(dialogs, () => build(row, key)) },
    ];
  };
  return { factOf: (row) => factOf(state, row), keysOf };
}
