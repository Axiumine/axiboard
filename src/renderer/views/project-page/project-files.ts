// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's own files the page reads (CLAUDE.md, and the plan as plan-tracker.md and todos.md)
// and the todo the Todos tab adds through main (legacy projects-view.js, "Files"). Since 1.5 the
// plan is in Axiboard's database, and it is only phases, items and todos: the two plan files are no
// longer read from the folder but drawn from get-project-plan, as the Markdown they used to hold
// (shared plan-serializer, the inverse of plan-parser), so the tab metas and the project rows count
// it as before. parsePlan and parseTodos (plan-parser.js) are shared with main.
import { renderTodos, renderTracker } from '../../../../shared/src/plan-serializer';
import { own } from './tabs-calls';
import { more } from './tabs-page';
import { ui } from './shell-state';
import type { ShellProject } from './shell-state';
import { alertOnTarget } from '../../ui/overlay-target';
import { active, changePlan } from './plan-model';
import type { PlanArchive, PlanData } from './plan-model';

/** The files that hold the plan in a 1.4 project folder, drawn from the database now. */
const PLAN_FILES = ['plan-tracker.md', 'todos.md'];
const CHECKLISTS = ['plan-tracker.md', 'todos.md'];

export function fileKey(project: { id: string }, name: string): string {
  return `${project.id}:${name}`;
}

export function fileContent(project: ShellProject, name: string): string | null {
  return ui().files.get(own.fileKey(project, name))?.content ?? null;
}

export async function loadProjectFiles(project: ShellProject, { force = false, names = ['CLAUDE.md', 'plan-tracker.md', 'todos.md'] }: { force?: boolean; names?: string[] } = {}): Promise<void> {
  const fresh = (name: string): boolean => {
    const cached = ui().files.get(own.fileKey(project, name));
    return !force && !!cached && Date.now() - cached.at < 5000;
  };
  const wanted = names.filter((name) => !fresh(name));
  await Promise.all([
    ...wanted
      .filter((name) => !PLAN_FILES.includes(name))
      .map(async (name) => {
        let content: unknown = '';
        try {
          content = await window.api.readMemory(project.root + '/' + name);
        } catch {
          /* an unreadable file is an empty one */
        }
        ui().files.set(own.fileKey(project, name), { content: typeof content === 'string' ? content : '', at: Date.now() });
      }),
    // The phases and the todos: one get-project-plan, which rememberPlanFiles draws as their files.
    wanted.some((name) => CHECKLISTS.includes(name)) ? own.loadProjectPlan(project) : null,
  ]);
}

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
      items: (phase.items || []).map((item) => ({ id: item.id ?? null, text: item.text, done: item.done })),
    })),
  );
  const todos = renderTodos(active(data.todos).map((todo) => ({ id: todo.id ?? null, text: todo.text, done: todo.done })));
  ui().files.set(own.fileKey(project, 'plan-tracker.md'), { content: tracker.text, at, ...(data.archive && { archive: data.archive }) });
  ui().files.set(own.fileKey(project, 'todos.md'), { content: todos.text, at });
}

/** What the archive of the project's plan holds, to add to what is counted from the two files. */
export function archivedCounts(project: { id: string }): PlanArchive {
  const entry = ui().files.get(own.fileKey(project, 'plan-tracker.md'));
  return entry?.archive ?? { phases: 0, phasesDone: 0, todos: 0, todosDone: 0 };
}

/** Add an open todo at the end of the list. */
export async function appendTodo(project: ShellProject, text: string): Promise<boolean> {
  const error = await changePlan(project, [{ op: 'add_todo', text }]);
  if (error) {
    alertOnTarget(error);
    return false;
  }
  await own.loadProjectFiles(project, { force: true, names: CHECKLISTS });
  return true;
}

/** Make one of the project's own files the one the Files tab shows; `name` is its path in `root`, the project's folder or an attached one. */
export function selectProjectFile(project: ShellProject, name: string, root = project.root): void {
  more.filesUi(project).root = root;
  const state = more.filesState(project, root);
  state.selected = name;
  // A nested file only has a row in the tree once its folders are open.
  const sep = name.includes('/') ? '/' : '\\';
  const parts = name.split(sep);
  for (let i = 1; i < parts.length; i++) state.expanded.add(parts.slice(0, i).join(sep));
}

/** The Files tab shows this folder of the project from now on. */
export function selectFilesFolder(project: ShellProject, root: string): void {
  more.filesUi(project).root = root;
}
