// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The working rules of the managed block that Axiboard writes in a project's
// CLAUDE.md and AGENTS.md. Every word costs every session: keep them short.
import path from 'path';

function briefRules(root: string, noteFile: string) {
  const memory = path.join(root, 'memory.md');
  const note = path.join(root, noteFile);
  return `## Working rules
- This folder is the project. Keep notes and drafts here, not in the attached folders.
- The project's plan (its phases with their items) and its todos are kept in Axiboard,
  not in files. Use Axiboard's tools: read_plan reads them, first as an index of the
  active phases with their ids, then, when you ask for them, the items of a phase, the
  open todos or the archive; update_plan adds, ticks, edits, moves and deletes them,
  several at once.
- When the user asks for a plan, write it with update_plan as phases: one phase per step
  of the work, each with its items. The plan has no free text: say what each step does
  in its items. Tick an item when it is finished, and a phase when the whole phase is
  done. Axiboard shows this progress, and puts a finished phase and a ticked todo in the
  archive: do not delete them.
- Keep follow-ups and ideas as todos (update_plan, add_todo). When asked to add a todo,
  add it there. Tick a todo when it is done. Work that is already a phase or an item of
  the plan does not belong in the todos as well.
- The project's Workboard, a canvas you both see, is read with read_workboard and changed
  with update_workboard.
- Never create or edit plan.md, plan-tracker.md or todos.md, and do not write the plan in
  any other file: Axiboard no longer reads them. Without Axiboard's tools (a session
  started outside Axiboard, or Axiboard is closed), tell the user the change you would make.
- Anything you want to remember across sessions goes in ${memory}. It may not exist yet:
  create it when you first need it. Date every entry and name its source (session or commit).
  When a decision changes, mark the old entry as superseded instead of leaving both.
- Before you rely on an earlier decision, search memory.md for it; read it whole only when
  it is short.
- Environment variables for the sessions go in ${path.join(root, 'local.sh')}, or in an attached
  folder's local.sh: their shell loads it when they start. It can hold secrets: do not read
  or print it. To add one, append its VAR=value on a line of its own.
- ${note} is the user's own notes pad. Do not write in it unless the user asks
  you to.
- Read the plan or the todos only when the user brings up the plan or the todos. Not at
  the start of a session, and not again before each task. What you have already read
  stays current until you change it.
`;
}

export { briefRules };
