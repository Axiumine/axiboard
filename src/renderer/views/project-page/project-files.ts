// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's own files the page reads (CLAUDE.md, plan.md, plan-tracker.md, todos.md) and the
// writes the Plan and Todos tabs and the side cards make through main (legacy projects-view.js,
// "Side cards" and "Files"): one line at a time through set-plan-item / append-plan-item, and a
// refetch after each. parsePlan and parseTodos (plan-parser.js) are shared with main so the page,
// the file watcher and the tests read a tracker the same way.
import { own } from './tabs-calls';
import { more } from './tabs-page';
import { ui } from './shell-state';
import type { ShellProject } from './shell-state';
import { own as shell } from './shell-calls';
import { alertOnTarget } from '../../ui/overlay-target';

interface FileEntry { content: string; at: number }

export function fileKey(project: ShellProject, name: string): string { return `${project.id}:${name}`; }

export function fileContent(project: ShellProject, name: string): string | null {
  return (ui().files.get(own.fileKey(project, name)) as FileEntry | undefined)?.content ?? null;
}

export async function loadProjectFiles(project: ShellProject, { force = false, names = ['CLAUDE.md', 'plan.md', 'plan-tracker.md', 'todos.md'] }: { force?: boolean; names?: string[] } = {}): Promise<void> {
  await Promise.all(names.map(async name => {
    const key = own.fileKey(project, name);
    const cached = ui().files.get(key) as FileEntry | undefined;
    if (!force && cached && Date.now() - cached.at < 5000) return;
    let content: unknown = '';
    try { content = await window.api.readMemory(project.root + '/' + name); } catch { /* an unreadable file is an empty one */ }
    ui().files.set(key, { content: typeof content === 'string' ? content : '', at: Date.now() });
  }));
}

export function planKindFor(name: string): 'todos' | 'plan' {
  return name === 'todos.md' ? 'todos' : 'plan';
}

export async function toggleFileLine(project: ShellProject, name: string, lineNo: number, done: boolean): Promise<boolean> {
  const result = await window.api.setPlanItem(project.id, own.planKindFor(name), lineNo, done) as { error?: string } | undefined;
  if (result?.error) { alertOnTarget(result.error); return false; }
  await own.loadProjectFiles(project, { force: true });
  return true;
}

export async function appendTodo(project: ShellProject, text: string): Promise<boolean> {
  const result = await window.api.appendPlanItem(project.id, 'todos', text) as { error?: string } | undefined;
  if (result?.error) { alertOnTarget(result.error); return false; }
  await own.loadProjectFiles(project, { force: true });
  return true;
}

/** Open one of the project's own files on the Files tab, in the page's editor. */
export function openProjectFileInEditor(project: ShellProject, name: string): void {
  more.filesUi(project).root = project.root;
  const state = more.filesState(project, project.root);
  state.selected = name;
  // A nested file only has a row in the tree once its folders are open.
  const sep = name.includes('/') ? '/' : '\\';
  const parts = name.split(sep);
  for (let i = 1; i < parts.length; i++) state.expanded.add(parts.slice(0, i).join(sep));
  shell.showProjectTab(project, 'files');
}

/** True when plan.md holds more than its heading and the template comment. */
export function hasPlanText(content: string | null | undefined): boolean {
  if (!content) return false;
  const stripped = content.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)
    .filter(line => line.trim() && !/^#\s/.test(line.trim()));
  return stripped.length > 0;
}

