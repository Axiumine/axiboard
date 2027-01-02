// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text asked for in a dialog, sent to a plan that may have changed under the dialog, as when an agent deletes a phase:
// when what the text was for is gone, it comes back in the dialog, with somewhere else to put it.
import { active } from '@axiboard/shared/plan-entries';
import type { PlanChange, ProjectPlan } from '@axiboard/shared/remote/dto';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';

export interface PlanWriting {
  readonly dialogs: Dialogs;
  /** Makes the changes; what the computer refuses, in its words, or null. */
  readonly send: (changes: PlanChange[]) => Promise<string | null>;
  /** The plan as it is now; null when it cannot be read. */
  readonly read: () => Promise<ProjectPlan | null>;
}

/** A refused text: what it can be made again, the words for what was deleted, and the text. */
export interface Lost {
  readonly kind: 'phase' | 'item' | 'todo';
  readonly gone: string;
  readonly text: string;
}

type Changes = [PlanChange, ...PlanChange[]];

const TITLES = { phase: 'New phase', item: 'New item', todo: 'New todo' } as const;
/** What is asked of each of the three. */
export const LABELS = { phase: 'The step, such as: Move the data', item: 'What to do in this step', todo: 'What is left to do?' } as const;
/** The choice of a phase that is not there yet; an id of the plan is never empty. */
const NEW_PHASE = '';

const has = ({ plan, todos }: ProjectPlan, id: string): boolean => todos.some((todo) => todo.id === id) || plan.phases.some((phase) => phase.id === id || phase.items.some((item) => item.id === id));

/** The plan as it is now, when what the one change goes to is not in it; null for any other refusal. */
async function withoutTarget({ read }: PlanWriting, [only, ...more]: Changes): Promise<ProjectPlan | null> {
  const target = only.id ?? only.phase;
  if (more.length || !target) return null;
  const data = await read();
  return data && !has(data, target) ? data : null;
}

export async function sendText(writing: PlanWriting, changes: Changes, lost: Lost): Promise<void> {
  const refused = await writing.send(changes);
  if (refused === null) return;
  const data = await withoutTarget(writing, changes);
  if (data) await offerAgain(writing, data, lost);
  else writing.dialogs.notice(refused, 'error');
}

/** The changes that put the text in a phase chosen now, and the words for that phase; null when the user lets it go. */
async function inPhase(dialogs: Dialogs, data: ProjectPlan, text: string): Promise<{ changes: Changes; gone: string } | null> {
  // Every phase of a plan that takes changes has an id.
  const phases = active(data.plan.phases).map(({ id, title }) => ({ id: String(id), title: plainText(title) }));
  for (;;) {
    const picked = await dialogs.pick({ title: 'Add it to which phase?', choices: [...phases, { id: NEW_PHASE, title: 'A new phase…' }] });
    if (picked === null) return null;
    const phase = phases.find((one) => one.id === picked);
    if (phase) return { changes: [{ op: 'add_item', phase: phase.id, text }], gone: `The phase “${phase.title}”` };
    const title = (await dialogs.prompt({ title: TITLES.phase, label: LABELS.phase, verb: 'add' }))?.trim();
    // Left, it is back to the choice: the text is not gone yet.
    if (title)
      return {
        changes: [
          { op: 'add_phase', text: title, ref: 'new' },
          { op: 'add_item', phase: 'new', text },
        ],
        gone: `The phase “${title}”`,
      };
  }
}

async function offerAgain(writing: PlanWriting, data: ProjectPlan, { kind, gone, text }: Lost): Promise<void> {
  const label = `${plainText(gone)} was deleted meanwhile. Your text is here.`;
  const next = (await writing.dialogs.prompt({ title: TITLES[kind], label, verb: 'add', initial: text }))?.trim();
  if (!next) return;
  if (kind !== 'item') {
    await sendText(writing, [{ op: kind === 'todo' ? 'add_todo' : 'add_phase', text: next }], { kind, gone, text: next });
    return;
  }
  const chosen = await inPhase(writing.dialogs, data, next);
  if (chosen) await sendText(writing, chosen.changes, { kind, gone: chosen.gone, text: next });
}
