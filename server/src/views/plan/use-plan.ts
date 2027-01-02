// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan of a project, read again when it changes, and what the keys do to it.
import type { PlanChange, ProjectPlan } from '@axiboard/shared/remote/dto';
import { messageOf, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { ask as askComputer } from '../agents/data';
import { attempt } from '../attempt';
import { idOf, moveChange, startOf, textOf, doneOf, type PlanPart, type PlanRow } from './model';
import { deletedKey, notesOf, setDeleted } from './notes';
import { LABELS, sendText, type Lost, type PlanWriting } from './send-text';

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

/** Whether the change was made. */
export type Apply = (change: PlanChange) => Promise<boolean>;

/** One change to the plan; what the computer refuses is said, and the plan is read again either way. */
function useApply(projectId: string, plan: Loaded<ProjectPlan>): Apply {
  const { link, dialogs } = useShell();
  return async (change) => {
    let made = false;
    try {
      const answer = await link.request('apply-plan-ops', projectId, [change]);
      if (answer.error) dialogs.notice(answer.error, 'error');
      else made = true;
    } catch (error) {
      dialogs.notice(messageOf(error), 'error');
    }
    plan.reload();
    return made;
  };
}

/** Deletes an entry once the user says so; the tab can then undo it. */
function useRemove(projectId: string, part: PlanPart, apply: Apply) {
  const { link, dialogs } = useShell();
  return async (row: PlanRow, id: string): Promise<void> => {
    if (!(await dialogs.confirm({ title: 'Delete', text: `Delete "${plainText(textOf(row))}"?`, yes: 'Delete', danger: true }))) return;
    if (await apply({ op: 'delete', id })) setDeleted(notesOf(link), deletedKey(projectId, part), { id, text: textOf(row) });
  };
}

/** The plan as a dialog's text reaches it (send-text.ts); the plan is read again after each change. */
function useWriting(projectId: string, plan: Loaded<ProjectPlan>): PlanWriting {
  const { link, dialogs } = useShell();
  const send = async (changes: PlanChange[]): Promise<string | null> => {
    try {
      const answer = await link.request('apply-plan-ops', projectId, changes);
      return answer.error || null;
    } catch (error) {
      return messageOf(error);
    } finally {
      plan.reload();
    }
  };
  const read = async (): Promise<ProjectPlan | null> => {
    const data = await link.request('get-project-plan', projectId).catch(() => null);
    return data && !data.error ? data : null;
  };
  return { dialogs, send, read };
}

/** A text asked for: the dialog it is asked in, the change made of it, and what it was for, which may be deleted meanwhile. */
interface Asked {
  readonly title: string;
  readonly initial?: string;
  readonly change: (text: string) => PlanChange;
  readonly kind: Lost['kind'];
  /** The words for what the text goes to, when that is an entry there is. */
  readonly gone?: string;
}

/** Asks for a text and makes a change of it; nothing for an empty one. */
function askFor(writing: PlanWriting) {
  return async ({ title, initial = '', change, kind, gone = '' }: Asked): Promise<void> => {
    const asked = initial ? { label: 'Its new text', verb: 'save' as const } : { label: LABELS[kind], verb: 'add' as const };
    const text = (await writing.dialogs.prompt({ title, initial, ...asked }))?.trim();
    if (text && text !== initial) await sendText(writing, [change(text)], { kind, gone, text });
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
      const picked = await dialogs.pick({ title: `Start “${plainText(textOf(row))}” with`, choices: agents.map((agent) => ({ id: agent.id, title: agent.name, ...(agent.role ? { detail: agent.role } : {}) })) });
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

/** "a" adds beside the row the cursor is on, "e" rewrites it. */
function textsOf(part: PlanPart, writing: PlanWriting) {
  const ask = askFor(writing);
  const addPhase = (): void => void ask({ title: 'New phase', kind: 'phase', change: (text) => ({ op: 'add_phase', text }) });
  const add = (row: PlanRow | undefined): void => {
    const phase = row && row.kind !== 'todo' ? row.phase : undefined;
    if (part === 'todos') void ask({ title: 'New todo', kind: 'todo', change: (text) => ({ op: 'add_todo', text }) });
    else if (phase?.id) {
      const { id, title } = phase;
      void ask({ title: 'New item', kind: 'item', gone: `The phase “${title}”`, change: (text) => ({ op: 'add_item', phase: id, text }) });
    } else addPhase();
  };
  const edit = (row: PlanRow, id: string): Promise<void> => ask({ title: 'Edit', initial: textOf(row), kind: row.kind, gone: `The ${row.kind} “${textOf(row)}”`, change: (text) => ({ op: 'set_text', id, text }) });
  return { addPhase, add, edit };
}

function usePlanActions(projectId: string, part: PlanPart, plan: Loaded<ProjectPlan>, apply: Apply): PlanActions {
  const { dialogs } = useShell();
  const starting = useStart(projectId, plan);
  const lessonsOf = useLessons(projectId);
  const texts = textsOf(part, useWriting(projectId, plan));
  const remove = useRemove(projectId, part, apply);
  /** Runs `act` on a row the computer keeps an id for. */
  const byId = (row: PlanRow, act: (id: string) => unknown): void => {
    const id = idOf(row);
    if (id) act(id);
    else dialogs.notice('This plan is still in files: the computer could not move it to its database.', 'error');
  };
  return {
    addPhase: texts.addPhase,
    toggle: (row) => byId(row, (id) => apply({ op: 'set_done', id, done: !doneOf(row) })),
    edit: (row) => byId(row, (id) => texts.edit(row, id)),
    add: texts.add,
    remove: (row) => byId(row, (id) => remove(row, id)),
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

export function usePlan(projectId: string, part: PlanPart): { plan: Loaded<ProjectPlan & { error?: string }>; actions: PlanActions; apply: Apply } {
  const plan = useLoaded(`plan:${projectId}`, (link) => link.request('get-project-plan', projectId), ['project-plan-changed']);
  const apply = useApply(projectId, plan);
  return { plan, actions: usePlanActions(projectId, part, plan, apply), apply };
}
