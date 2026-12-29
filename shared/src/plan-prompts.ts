// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first message of a session started on part of a plan, as the desktop words it (plan-model.ts). Since Axiboard 1.6
// the plan is in the computer's database (`store` 'db'), and sessions change it with the tools read_plan and update_plan:
// the files are gone. The phone app and Axiboard Server read it.

import type { Phase, PlanItem, ProjectPlan } from './remote/dto';

/** " (id …)" after an entry the computer keeps in its database, so the session can name it to update_plan. */
const idNote = (entry: { id?: string }): string => (entry.id ? ` (id ${entry.id})` : '');

function databasePhasePrompt(phase: Phase): string {
  const text = [`Work on this phase of the project's plan: "${phase.title}"${idNote(phase)}. Axiboard keeps the plan: read it with read_plan.`];
  const left = phase.items.filter((item) => !item.done);
  if (left.length) {
    text.push('', 'Open items:');
    for (const item of left) text.push(`- ${item.text}${idNote(item)}`);
  }
  text.push('', 'When an item is finished, tick it with update_plan (set_done). Tick the phase itself once the whole phase is done.');
  return text.join('\n');
}

function phasePrompt(plan: Pick<ProjectPlan, 'trackerPath' | 'planPath' | 'hasPlan' | 'store'>, phase: Phase): string {
  if (plan.store === 'db') return databasePhasePrompt(phase);
  const lines = [`Work on this phase of the plan. The tracker is ${plan.trackerPath}` + (plan.hasPlan ? ` and the plan itself is ${plan.planPath}.` : '.'), '', `Phase: ${phase.title}`];
  const open = phase.items.filter((item) => !item.done);
  if (open.length) {
    lines.push('', 'Open items:');
    for (const item of open) lines.push(`- ${item.text}`);
  }
  lines.push('', 'When an item is finished, tick it in the tracker. Tick the phase heading once the whole phase is done.');
  return lines.join('\n');
}

function phaseItemPrompt(plan: Pick<ProjectPlan, 'trackerPath' | 'store'>, phase: Phase, item: PlanItem): string {
  if (plan.store === 'db') return `Work on this item from phase "${phase.title}" of the project's plan${idNote(item)}. Axiboard keeps the plan: read it with read_plan.\n\n${item.text}\n\nWhen it is done, tick it with update_plan (set_done).`;
  return `Work on this item from phase "${phase.title}" of the plan. The tracker is ${plan.trackerPath}.\n\n${item.text}\n\nWhen it is done, tick it in the tracker.`;
}

function todoPrompt(plan: Pick<ProjectPlan, 'todosPath' | 'store'>, item: PlanItem): string {
  if (plan.store === 'db') return `Work on this todo of the project${idNote(item)}. Axiboard keeps the todos: read them with read_plan.\n\n${item.text}\n\nWhen it is done, tick it with update_plan (set_done).`;
  return `Work on this todo from ${plan.todosPath}:\n\n${item.text}\n\nWhen it is done, tick it in todos.md.`;
}

export { phasePrompt, phaseItemPrompt, todoPrompt };
