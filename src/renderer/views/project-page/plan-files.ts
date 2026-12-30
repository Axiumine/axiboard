// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two files that held the plan, drawn from what main answers of it: below the plan's model (plan-model.ts), which
// asks main, and the project's files (project-files.ts), which read them.
import { active } from '../../../../shared/src/plan-entries';
import { renderTodos, renderTracker } from '../../../../shared/src/plan-serializer';
import { maybe } from '../../../common/maybe';
import { own } from './tabs-calls';
import { ui } from './shell-state';
import type { ShellProject } from './shell-state';
import type { PlanData } from './plan-model';

/** The plan's files that a row or a tab counts from. */
export const CHECKLISTS = ['plan-tracker.md', 'todos.md'];

/**
 * The active phases and todos of get-project-plan's answer as plan-tracker.md and todos.md held
 * them (archivedCounts has what the archive holds). Without an answer, a file never read becomes an
 * empty one, so the project rows stop waiting for it; one already read stays as it is.
 */
export function rememberPlanFiles(project: ShellProject, data: PlanData | null | undefined): void {
  const at = Date.now();
  if (!data) {
    for (const name of CHECKLISTS) {
      const key = own.fileKey(project, name);
      if (!ui().files.has(key)) ui().files.set(key, { content: '', at });
    }
    return;
  }
  const tracker = renderTracker(
    active(data.plan?.phases).map((phase) => ({
      id: phase.id ?? null,
      text: phase.title,
      done: phase.headingDone ?? null,
      items: (maybe(phase.items) ?? []).map((item) => ({ id: item.id ?? null, text: item.text, done: item.done })),
    })),
  );
  const todos = renderTodos(active(data.todos).map((todo) => ({ id: todo.id ?? null, text: todo.text, done: todo.done })));
  ui().files.set(own.fileKey(project, 'plan-tracker.md'), { content: tracker.text, at, ...(data.archive && { archive: data.archive }) });
  ui().files.set(own.fileKey(project, 'todos.md'), { content: todos.text, at });
}
