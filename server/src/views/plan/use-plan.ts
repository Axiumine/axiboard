// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan of a project, read again when it changes, and what the keys do to it.
import type { PlanChange, ProjectPlan } from '@axiboard/shared/remote/dto';
import { messageOf, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { ask as askComputer } from '../agents/data';
import { attempt } from '../attempt';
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
  /** "Start with…" an agent; null where the computer has none. */
  readonly startWith: ((row: PlanRow) => void) | null;
  /** "Try with two agents…"; null where the computer cannot. */
  readonly duel: ((row: PlanRow) => void) | null;
  /** "Hand over tonight", with the row ticked; null where the computer has no night. */
  readonly handOver: ((row: PlanRow) => void) | null;
  /** "Draw the lessons…" of a phase that is done or archived; null for any other row, or where no model can be asked. */
  readonly lessonsOf: (row: PlanRow) => (() => void) | null;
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

/** Opens New session on the row, with the agent given or the place's default one. */
function useStart(projectId: string, plan: Loaded<ProjectPlan>) {
  const { link, dialogs, navigation } = useShell();
  const start = (row: PlanRow, agent?: string): void => {
    const { data } = plan;
    if (data) {
      const { prompt, file, itemText } = startOf(data, row);
      navigation.open('sessions.new', { projectId, focusOn: { prompt, planFile: file, planText: itemText, ...(agent ? { agent } : {}) } });
    }
  };
  const pick = async (row: PlanRow): Promise<void> => {
    await attempt(dialogs, async () => {
      const agents = (await askComputer(link, 'get-agent-profiles')).filter((agent) => agent.status === 'active' && agent.approved);
      if (!agents.length) {
        dialogs.notice('No agent can start a session yet: make one in Agents.');
        return;
      }
      const picked = await dialogs.pick({ title: `Start “${textOf(row)}” with`, choices: agents.map((agent) => ({ id: agent.id, title: agent.name, ...(agent.role ? { detail: agent.role } : {}) })) });
      if (picked !== null) start(row, picked);
    });
  };
  const both = (row: PlanRow): void => {
    const { data } = plan;
    if (data) {
      const { prompt, itemText } = startOf(data, row);
      navigation.open('agents.duel-start', { projectId, focusOn: { title: itemText, prompt } });
    }
  };
  const handOver = (row: PlanRow): void => navigation.open('away.hand-over', { projectId, focusOn: { text: textOf(row) } });
  return { start, startWith: link.has('get-agents') ? (row: PlanRow): void => void pick(row) : null, duel: link.has('start-agent-duel') ? both : null, handOver: link.has('hand-over-tonight') ? handOver : null };
}

function useLessons(projectId: string): PlanActions['lessonsOf'] {
  const { link, navigation } = useShell();
  return (row) => {
    if (row.kind !== 'phase' || !link.has('prepare-agent-learn')) return null;
    const { id, title, done, archivedAt } = row.phase;
    if (!id || !(done || archivedAt)) return null;
    return () => navigation.open('agents.learn', { focusOn: { mode: 'lessons', projectId, phaseId: id, phaseTitle: title } });
  };
}

function usePlanActions(projectId: string, part: PlanPart, plan: Loaded<ProjectPlan>): PlanActions {
  const { dialogs } = useShell();
  const starting = useStart(projectId, plan);
  const lessonsOf = useLessons(projectId);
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
    start: (row) => starting.start(row),
    startWith: starting.startWith,
    duel: starting.duel,
    handOver: starting.handOver,
    lessonsOf,
  };
}

export function usePlan(projectId: string, part: PlanPart): { plan: Loaded<ProjectPlan & { error?: string }>; actions: PlanActions } {
  const plan = useLoaded(`plan:${projectId}`, (link) => link.request('get-project-plan', projectId), ['project-plan-changed']);
  return { plan, actions: usePlanActions(projectId, part, plan) };
}
