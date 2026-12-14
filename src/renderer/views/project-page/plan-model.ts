// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The data of the Plan and Todos tabs (legacy projects-view.js, "Plan and Todos tabs"): what
// get-project-plan answered per project, the links between items and the sessions that worked on
// them, the prompts a Start button hands a new session, and the signature that tells whether a
// refetch changed anything the tab draws. Since 1.5 the plan is in Axiboard's database
// (src/main/plan-store.ts): every phase, item and todo has an id, and the tabs change them by id
// through apply-plan-ops.
import { own } from './tabs-calls';
import { lexical } from './tabs-page';
import type { PSession } from './tabs-page';
import type { ShellProject } from './shell-state';
import { rememberPlanFiles } from './project-files';

export interface PlanItem { id?: string; line: number; text: string; done: boolean; archivedAt?: string | null }
export interface PlanPhase { id?: string; line: number; title: string; headingDone?: boolean | null; done: boolean; ticked: number; items: PlanItem[]; archivedAt?: string | null }
export interface PlanSummary { phases: PlanPhase[]; done: number; total: number; next: { id?: string; line: number; title?: string } | null }
/** What the archive holds: counted apart, as the window has its phases and todos only while it shows them. */
export interface PlanArchive { phases: number; phasesDone: number; todos: number; todosDone: number }
export interface PlanLink { file: string; itemText: string; sessionId: string; kind: string; at: number | string }

/** A change to the phases, items and todos (plan-store.ts PlanOp): `after` is a sibling's id, null for the first place. */
export type PlanOp =
  | { op: 'add_phase'; text: string; after?: string | null }
  | { op: 'add_item'; phase: string; text: string; after?: string | null }
  | { op: 'add_todo'; text: string; after?: string | null }
  | { op: 'set_done'; id: string; done: boolean }
  | { op: 'set_text'; id: string; text: string }
  | { op: 'delete'; id: string }
  | { op: 'restore'; id: string }
  | { op: 'archive'; id: string }
  | { op: 'unarchive'; id: string }
  | { op: 'move'; id: string; after?: string | null };

/** get-project-plan's answer when it worked. */
export interface PlanData {
  ok?: boolean;
  plan?: PlanSummary;
  todos?: PlanItem[];
  links?: PlanLink[];
  /** Left out by a plan still in its files. `plan.done` and `plan.total` count the archive too. */
  archive?: PlanArchive;
  trackerPath: string;
  planPath: string;
  todosPath: string;
  /** The plan has phases. */
  hasPlan?: boolean;
  /** Where the plan is: 'db' (Axiboard's database), or 'files' when it could not be moved yet (read only). */
  store?: 'db' | 'files';
  /** Why the move into the database failed, for the banner with Retry. */
  migrationError?: string | null;
  backupDir?: string | null;
}

/** A session that still wrote one of the old files after the move (project-plan-straggler). */
export interface PlanWriter { file: string; sessionId: string | null }

/** What a project's Plan and Todos tabs keep between draws. */
export interface PlanTabState {
  data: PlanData | null;
  error: string | null;
  /** The phases the user unfolded, by id (by line for a plan without ids). */
  expanded: Set<number | string>;
  showDone: boolean;
  /** The Plan tab is the one drawn last: with the archived phases shown, its reads ask for them. */
  onPlanTab?: boolean;
  /** The phases the user folded (the next phase opens by default); made when the first phase row is drawn. */
  collapsed?: Set<number | string>;
  /** The last deletion, which Undo brings back, and the tab it was made on. */
  undo?: { id: string; text: string; tab: string } | null;
  /** The Add field that is open: a phase's id for an item, 'phase' for a new phase. */
  adding?: string | null;
  /** A short note for the user (an export), shown until dismissed. */
  notice?: string | null;
  writers?: PlanWriter[];
}

/** The phases and todos that are not in the archive. */
export const active = <T extends { archivedAt?: string | null }>(entries: T[] | undefined): T[] => (entries || []).filter(entry => !entry.archivedAt);

const SHOW_ARCHIVED_KEY = 'projects.showArchivedPhases';

/** Whether the Plan tab lists the archived phases: one choice for every project, kept across restarts. Yes until it is unticked. */
export function showsArchived(): boolean {
  try { return localStorage.getItem(SHOW_ARCHIVED_KEY) !== '0'; } catch { return true; }
}

export function keepShowsArchived(show: boolean): void {
  try { localStorage.setItem(SHOW_ARCHIVED_KEY, show ? '1' : '0'); } catch { /* storage may be unavailable */ }
}

/** The key a phase is folded and unfolded by. */
export const phaseKey = (phase: { id?: string; line: number }): number | string => phase.id ?? phase.line;

/** The plan could not be moved into the database: the tabs only read it. */
export const planReadOnly = (data: PlanData | null | undefined): boolean => data?.store === 'files';

export const planTabState = new Map<string, PlanTabState>(); // projectId → { data, error, expanded: Set<phase line>, showDone }

export function planState(project: ShellProject): PlanTabState {
  let state = planTabState.get(project.id);
  if (!state) {
    state = { data: null, error: null, expanded: new Set(), showDone: false };
    planTabState.set(project.id, state);
  }
  return state;
}

export async function loadProjectPlan(project: ShellProject): Promise<PlanTabState> {
  const state = own.planState(project);
  // The rows and the cards only count the archive: it is read for the tab that lists it.
  const archive = state.showDone || (!!state.onPlanTab && showsArchived());
  let result: (PlanData & { error?: string }) | null | undefined;
  try { result = await window.api.getProjectPlan(project.id, { archive }) as typeof result; } catch (err) { result = { error: (err as Error).message } as PlanData & { error?: string }; }
  state.data = result?.ok ? result : null;
  state.error = result?.ok ? null : (result?.error || 'Could not read the plan');
  // The side cards, the tab metas and the project rows count from the same answer.
  rememberPlanFiles(project, state.data);
  return state;
}

/** Change the phases, items and todos, all or none: null when done, else why not. */
export async function changePlan(project: ShellProject, ops: PlanOp[]): Promise<string | null> {
  let result: { ok?: boolean; error?: string } | null | undefined;
  try { result = await window.api.applyPlanOps(project.id, ops) as typeof result; } catch (err) { return (err as Error).message; }
  return result?.ok ? null : (result?.error || 'Could not change the plan');
}

export function linksFor(data: PlanData | null | undefined, kind: string, text: string): PlanLink[] {
  return (data?.links || []).filter(l => l.file === kind && l.itemText === text);
}

/** Sessions linked to an item that are still known, most recent first. */
export function linkedSessions(data: PlanData | null | undefined, kind: string, text: string): Array<{ session: PSession; link: PlanLink }> {
  const seen = new Set<string>();
  const out: Array<{ session: PSession; link: PlanLink }> = [];
  for (const link of own.linksFor(data, kind, text).slice().reverse()) {
    if (seen.has(link.sessionId)) continue;
    seen.add(link.sessionId);
    const session = lexical.sessionMap()!.get(link.sessionId);
    if (session) out.push({ session, link });
  }
  return out;
}

/** " (id …)" after an entry the database keeps, so the session can name it to update_plan. */
const idNote = (entry: { id?: string }): string => (entry.id ? ` (id ${entry.id})` : '');

/** The first prompt of a session started on a phase. */
export function phasePrompt(data: PlanData, phase: PlanPhase): string {
  if (planReadOnly(data)) {
    const lines = [`Work on this phase of the plan. The tracker is ${data.trackerPath}.`, '', `Phase: ${phase.title}`];
    const open = phase.items.filter(it => !it.done);
    if (open.length) { lines.push('', 'Open items:'); for (const it of open) lines.push(`- ${it.text}`); }
    lines.push('', 'When an item is finished, tick it in the tracker. Tick the phase heading once the whole phase is done.');
    return lines.join('\n');
  }
  const lines = [`Work on this phase of the project's plan: "${phase.title}"${idNote(phase)}. Axiboard keeps the plan: read it with read_plan.`];
  const open = phase.items.filter(it => !it.done);
  if (open.length) { lines.push('', 'Open items:'); for (const it of open) lines.push(`- ${it.text}${idNote(it)}`); }
  lines.push('', 'When an item is finished, tick it with update_plan (set_done). Tick the phase itself once the whole phase is done.');
  return lines.join('\n');
}

/** The first prompt of a session started on an item of a phase. */
export function itemPrompt(data: PlanData, phase: PlanPhase, item: PlanItem): string {
  if (planReadOnly(data)) return `Work on this item from phase "${phase.title}" of the plan. The tracker is ${data.trackerPath}.\n\n${item.text}\n\nWhen it is done, tick it in the tracker.`;
  return `Work on this item from phase "${phase.title}" of the project's plan${idNote(item)}. Axiboard keeps the plan: read it with read_plan.\n\n${item.text}\n\nWhen it is done, tick it with update_plan (set_done).`;
}

/** The first prompt of a session started on a todo. */
export function todoPrompt(data: Pick<PlanData, 'todosPath' | 'store'> | null | undefined, item: { id?: string; text: string }): string {
  if (data && planReadOnly(data as PlanData)) return `Work on this todo from ${data.todosPath}:\n\n${item.text}\n\nWhen it is done, tick it in todos.md.`;
  return `Work on this todo of the project${idNote(item)}. Axiboard keeps the todos: read them with read_plan.\n\n${item.text}\n\nWhen it is done, tick it with update_plan (set_done).`;
}

/**
 * What the Plan tab ('plan') or the Todos tab ('todos') draws from, so a
 * refetch that changed nothing there draws nothing.
 */
export function planSignature(state: { data: PlanData | null; error: string | null }, tab: string): string {
  const data = state.data;
  if (!data) return 'error:' + (state.error || '');
  const file = tab === 'todos' ? 'todos' : 'plan';
  return JSON.stringify([
    file === 'plan'
      ? (data.plan?.phases || []).map(p => [p.id, p.line, p.title, p.done, (p.items || []).map(i => [i.id, i.line, i.text, i.done])])
      : (data.todos || []).map(t => [t.id, t.line, t.text, t.done]),
    (data.links || []).filter(l => l.file === file).map(l => [l.itemText, l.sessionId, l.kind]),
    [data.store, data.migrationError, data.archive],
  ]);
}
