// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The data of the Plan and Todos tabs (legacy projects-view.js, "Plan and Todos tabs"): what
// get-project-plan answered per project, the links between items and the sessions that worked on
// them, the prompts a Start button hands a new session, and the signature that tells whether a
// refetch changed anything the tab draws.
import { own } from './tabs-calls';
import { lexical } from './tabs-page';
import type { PSession } from './tabs-page';
import type { ShellProject } from './shell-state';

export interface PlanItem { line: number; text: string; done: boolean }
export interface PlanPhase { line: number; title: string; done: boolean; ticked: number; items: PlanItem[] }
export interface PlanSummary { phases: PlanPhase[]; done: number; total: number; next: { line: number; title?: string } | null }
export interface PlanLink { file: string; itemText: string; sessionId: string; kind: string; at: number | string }

/** get-project-plan's answer when it worked. */
export interface PlanData {
  ok?: boolean;
  plan?: PlanSummary;
  todos?: PlanItem[];
  links?: PlanLink[];
  trackerPath: string;
  planPath: string;
  todosPath: string;
  hasPlan?: boolean;
}

/** What a project's Plan and Todos tabs keep between draws. */
export interface PlanTabState {
  data: PlanData | null;
  error: string | null;
  /** The phase lines the user unfolded. */
  expanded: Set<number>;
  showDone: boolean;
  /** The phase lines the user folded (the next phase opens by default); made when the first phase row is drawn. */
  collapsed?: Set<number>;
}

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
  let result: (PlanData & { error?: string }) | null | undefined;
  try { result = await window.api.getProjectPlan(project.id) as typeof result; } catch (err) { result = { error: (err as Error).message } as PlanData & { error?: string }; }
  state.data = result?.ok ? result : null;
  state.error = result?.ok ? null : (result?.error || 'Could not read the plan');
  return state;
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

export function phasePrompt(data: PlanData, phase: PlanPhase): string {
  const lines = [`Work on this phase of the plan. The tracker is ${data.trackerPath}` + (data.hasPlan ? ` and the plan itself is ${data.planPath}.` : '.'), '', `Phase: ${phase.title}`];
  const open = phase.items.filter(it => !it.done);
  if (open.length) { lines.push('', 'Open items:'); for (const it of open) lines.push(`- ${it.text}`); }
  lines.push('', 'When an item is finished, tick it in the tracker. Tick the phase heading once the whole phase is done.');
  return lines.join('\n');
}

export function todoPrompt(data: { todosPath: string }, item: { text: string }): string {
  return `Work on this todo from ${data.todosPath}:\n\n${item.text}\n\nWhen it is done, tick it in todos.md.`;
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
      ? (data.plan?.phases || []).map(p => [p.line, p.title, p.done, (p.items || []).map(i => [i.line, i.text, i.done])])
      : (data.todos || []).map(t => [t.line, t.text, t.done]),
    (data.links || []).filter(l => l.file === file).map(l => [l.itemText, l.sessionId, l.kind]),
  ]);
}
