// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan of a project, read and changed by voice. A phase, an item or a todo
// is named as the user said it, and looked for here. A change is asked about
// with all it does, made on the yes only if what it is about is still called
// so, and written in the log, from where "undo the last thing" takes it back.

import { quoted } from '../../manage/confirm-text';
import type { ChangeLog } from '../../manage/change-log';
import { changePlan, type PlanEntry } from '../../manage/plan-undo';
import { refuse } from '../../session-control-messages';
import type { PlanTools } from '../../session-control-tools';
import { CHANGES, READS, schema, text, yesOrNo, type Tool } from '../../tool-schema';
import { OwnWords } from '../answers';
import type { VoiceConversation } from '../conversation';
import { VOICE_ID } from '../voice-id';
import { cut, LINE } from './for-model';
import type { Prepared, VoiceTool } from './kit';
import type { Named, NamedThing } from './named';
import { CHANGE, OPS, ready, type Change, type Ready } from './plan-change';
import { entryNamed, planOf } from './plan-entries';
import { projectArgument, reading } from './reads';

export interface PlanToolsDeps {
  named: Named;
  plans: PlanTools | undefined;
  changes: () => Pick<ChangeLog, 'record'>;
}

const READ_PLAN: Tool = {
  name: 'read_plan',
  description: 'Read the plan of a project: its open phases, each with how many items are open, and its open todos. With "phase", the items of that phase.',
  inputSchema: schema({ project: projectArgument(), phase: text('Only this phase, with its items: its name as the user said it, or its reference.', { minLength: 1, maxLength: 200 }), done: yesOrNo('true for what is done, in place of what is open.', false) }),
  annotations: READS,
};
const MOST_CHANGES = 20;
const WRONG = `"changes" must be a list of 1 to ${MOST_CHANGES} changes, each an object with "op" (${OPS.join(', ')}) and only what that op takes: entry, phase, text, done, after.`;
const UPDATE_PLAN: Tool = {
  name: 'update_plan',
  description:
    'Change the phases, items and todos of the plan of a project. The user is asked first. Each change has "op" and what that op takes: add_phase (text), add_item (phase, text), add_todo (text), set_done (entry, done), set_text (entry, text), delete (entry), archive (entry: a phase), move (entry, after). Call it at once: names need no search first.',
  inputSchema: schema({ project: projectArgument(), changes: { type: 'array', description: 'In this order.', items: CHANGE, minItems: 1, maxItems: MOST_CHANGES } }, ['changes']),
  annotations: CHANGES,
};

/** How many of each list the model gets. */
const SHOWN = 25;

const isShown =
  (isDone: boolean) =>
  (entry: PlanEntry): boolean =>
    (entry.isDone || entry.isArchived) === isDone;

function readPlan(entries: readonly PlanEntry[], isDone: boolean, conversation: VoiceConversation) {
  const rows = (kind: PlanEntry['kind']) => entries.filter((entry) => entry.kind === kind && isShown(isDone)(entry));
  const [phases, todos] = [rows('phase'), rows('todo')];
  return {
    phases: phases.slice(0, SHOWN).map(({ id, text: title }) => ({
      ref: conversation.refOf({ kind: 'phase', id }),
      title: cut(title, LINE),
      openItems: entries.filter((entry) => entry.phase === id && !entry.isDone).length,
    })),
    todos: todos.slice(0, SHOWN).map(({ id, text: said }) => ({ ref: conversation.refOf({ kind: 'todo', id }), text: cut(said, LINE) })),
    howMany: { phases: phases.length, todos: todos.length },
  };
}

function readPhase(entries: readonly PlanEntry[], phase: PlanEntry, conversation: VoiceConversation) {
  const items = entries.filter((entry) => entry.phase === phase.id);
  return {
    phase: cut(phase.text, LINE),
    howMany: items.length,
    items: items.slice(0, SHOWN).map(({ id, text: said, isDone }) => ({ ref: conversation.refOf({ kind: 'item', id }), text: cut(said, LINE), done: isDone })),
  };
}

const CHANGED = 'The plan changed after the user was asked, so it was left as it is.';

export function planTools({ named, plans, changes }: PlanToolsDeps): VoiceTool[] {
  const project = (args: { project?: string }, conversation: VoiceConversation): Promise<NamedThing> => named.project({ given: args.project, conversation, withChosen: (ref) => ({ ...args, project: ref }) });

  /** On the user's yes, while what they read is still so. */
  function make(projectId: string, all: readonly Ready[]): void {
    const now = new Map(planOf(plans, projectId).map((entry) => [entry.id, entry.text]));
    if (!plans || all.some(({ about }) => about.some(({ id, text: was }) => now.get(id) !== was))) return refuse(CHANGED);
    const made = changePlan(plans, { projectId, ops: all.map(({ op }) => op), by: VOICE_ID });
    if (made && 'error' in made) refuse(made.error);
    if (made) {
      changes().record({ sessionId: VOICE_ID, projectId: null, tool: 'update_plan', op: 'change_plan', targetType: 'project', targetId: projectId, targetProjectId: projectId, ...made, confirmed: true });
    }
  }

  async function update(args: { project?: string; changes: Change[] }, conversation: VoiceConversation): Promise<Prepared> {
    const { id, name } = await project(args, conversation);
    const entries = planOf(plans, id);
    const all = args.changes.map((one, index) => ready(one, { entries, conversation }, (key, ref) => ({ ...args, changes: args.changes.map((other, at) => (at === index ? { ...other, [key]: ref } : other)) })));
    return {
      action: 'update_plan',
      shown: { action: 'Change the plan of', name },
      asking: { title: 'Change the plan', projectId: id, details: [{ label: 'Project', value: quoted(name) }, ...all.map(({ label, value }) => ({ label, value }))] },
      act: () => {
        make(id, all);
        return Promise.resolve({ answer: OwnWords.of({ plan: 'changed' }), outcome: 'The plan was changed.' });
      },
    };
  }

  return [
    {
      tool: READ_PLAN,
      prepare: async (args: { project?: string; phase?: string; done: boolean }, conversation) => {
        const { id, name } = await project(args, conversation);
        const entries = planOf(plans, id);
        const phase = args.phase === undefined ? null : entryNamed(args.phase, ['phase'], { entries, conversation, withChosen: (ref) => ({ ...args, phase: ref }) });
        return reading({ action: 'Read the plan of', name }, () => (phase ? readPhase(entries, phase, conversation) : readPlan(entries, args.done, conversation)));
      },
    },
    { tool: UPDATE_PLAN, prepare: update, whenWrong: WRONG },
  ];
}
