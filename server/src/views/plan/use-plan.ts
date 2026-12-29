// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan of a project, read again when it changes, and what the keys do to it.
import type { PlanChange, ProjectPlan } from '@axiboard/shared/remote/dto';
import { messageOf, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { idOf, moveChange, startOf, textOf, doneOf, type PlanPart, type PlanRow } from './model';

export interface PlanActions {
  readonly toggle: (row: PlanRow) => void;
  readonly edit: (row: PlanRow) => void;
  readonly add: (row: PlanRow | undefined) => void;
  readonly addPhase: () => void;
  readonly remove: (row: PlanRow) => void;
  readonly archive: (row: Extract<PlanRow, { kind: 'phase' }>) => void;
  readonly move: (row: PlanRow, step: 1 | -1) => void;
  readonly start: (row: PlanRow) => void;
}

type Apply = (change: PlanChange) => Promise<void>;

/** One change to the plan; what the computer refuses is said, and the plan is read again either way. */
function useApply(projectId: string, plan: Loaded<ProjectPlan>): Apply {
  const { link, dialogs } = useShell();
  return async (change) => {
    try {
      const answer = await link.request('apply-plan-ops', projectId, [change]);
      if (answer.error) dialogs.notice(answer.error, 'error');
    } catch (error) {
      dialogs.notice(messageOf(error), 'error');
    }
    plan.reload();
  };
}

/** Asks for a text and makes a change of it; nothing for an empty one. */
function useAsk(apply: Apply) {
  const { dialogs } = useShell();
  return async (title: string, initial: string, change: (text: string) => PlanChange): Promise<void> => {
    const text = (await dialogs.prompt({ title, initial }))?.trim();
    if (text && text !== initial) await apply(change(text));
  };
}

function usePlanActions(projectId: string, part: PlanPart, plan: Loaded<ProjectPlan>): PlanActions {
  const { dialogs, navigation } = useShell();
  const apply = useApply(projectId, plan);
  const ask = useAsk(apply);
  /** Runs `act` on a row the computer keeps an id for. */
  const byId = (row: PlanRow, act: (id: string) => unknown): void => {
    const id = idOf(row);
    if (id) act(id);
    else dialogs.notice('This plan is still in files: the computer could not move it to its database.', 'error');
  };
  const addPhase = (): void => void ask('New phase', '', (text) => ({ op: 'add_phase', text }));
  return {
    addPhase,
    toggle: (row) => byId(row, (id) => apply({ op: 'set_done', id, done: !doneOf(row) })),
    edit: (row) => byId(row, (id) => ask('Edit', textOf(row), (text) => ({ op: 'set_text', id, text }))),
    add: (row) => {
      const phase = row && row.kind !== 'todo' ? row.phase.id : undefined;
      if (part === 'todos') void ask('New todo', '', (text) => ({ op: 'add_todo', text }));
      else if (phase) void ask('New item', '', (text) => ({ op: 'add_item', phase, text }));
      else addPhase();
    },
    remove: (row) =>
      byId(row, async (id) => {
        if (await dialogs.confirm({ title: 'Delete', text: `Delete "${textOf(row)}"?`, yes: 'Delete', danger: true })) await apply({ op: 'delete', id });
      }),
    archive: (row) => byId(row, (id) => apply({ op: row.phase.archivedAt ? 'unarchive' : 'archive', id })),
    move: (row, step) => {
      const change = plan.data && moveChange(plan.data, row, step);
      if (change) void apply(change);
    },
    start: (row) => {
      const { data } = plan;
      if (data) {
        const { prompt, file, itemText } = startOf(data, row);
        navigation.open('sessions.new', { projectId, focusOn: { prompt, planFile: file, planText: itemText } });
      }
    },
  };
}

export function usePlan(projectId: string, part: PlanPart): { plan: Loaded<ProjectPlan & { error?: string }>; actions: PlanActions } {
  const plan = useLoaded(`plan:${projectId}`, (link) => link.request('get-project-plan', projectId), ['project-plan-changed']);
  return { plan, actions: usePlanActions(projectId, part, plan) };
}
