// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What sessions do with the plan of a project (projects.ts): their tools, the links from its entries to them, and a
// plan-mode plan of Claude Code taken into it.

import fs from 'fs';
import path from 'path';
import { entryNamed } from './plan-marks';
import { readPlanSteps } from './plan-migration-read';
import type { PlanOp } from './plan-store';
import { messageOf as errMessage } from '../common/unknown-values';
import { state } from './projects-state';
import { shown } from './projects-fs';
import { planInDb } from './projects-plan-state';

/** What a session's tools use of the plan (session-control.js read_plan, update_plan). */
export function planTools() {
  return {
    read(projectId: string) {
      const parts = planInDb(projectId);
      if ('error' in parts) return parts;
      const shot = parts.store.snapshot(parts.project.id);
      return { ok: true as const, phases: shot.plan.phases, todos: shot.todos };
    },
    applyOps(projectId: string, ops: PlanOp[], sessionId: string | null) {
      const parts = planInDb(projectId);
      if ('error' in parts) return { ok: false as const, error: parts.error };
      return parts.store.applyOps(parts.project.id, ops, sessionId);
    },
  };
}

// The lists besides the plan whose items are linked too: the todos, the issues, GitHub's pull requests, and GitLab's
// merge requests and issues.
const LINK_FILES: readonly unknown[] = ['todos', 'issues', 'gitlab-mrs', 'gitlab-issues', 'github-pulls'];
const isLinkFile = (kind: unknown): kind is string => LINK_FILES.includes(kind);

/** An item a session started or finished. */
export interface LinkedItem {
  kind: string | undefined;
  itemText: unknown;
  sessionId: string | null | undefined;
  linkKind: string;
}

/** Remember which session started or finished an item. */
export function recordPlanLink(projectId: string, { kind, itemText, sessionId, linkKind }: LinkedItem): boolean {
  if (!state.db.getProject(projectId) || !itemText || !sessionId) return false;
  const file = isLinkFile(kind) ? kind : 'plan';
  // The entry too: a new text does not lose the session.
  const text = shown(itemText);
  const entryId = state.planStore && entryNamed(state.planStore.snapshot(projectId), file, text);
  state.db.insertPlanLink({ projectId, file, itemText: text, sessionId, kind: linkKind, at: new Date().toISOString(), entryId });
  return true;
}

function phaseOps(phases: ReturnType<typeof readPlanSteps>): PlanOp[] {
  const ops: PlanOp[] = [];
  phases.forEach((phase, i) => {
    ops.push({ op: 'add_phase', text: phase.text, done: phase.done, ref: `adopted-${i}` });
    for (const item of phase.items) ops.push({ op: 'add_item', phase: `adopted-${i}`, text: item.text, done: item.done });
  });
  return ops;
}

/**
 * A plan-mode plan from ~/.claude/plans into the project: its steps become
 * phases with their items, added after the project's own (readPlanSteps).
 * Its other text stays in the plan file.
 */
export function adoptPlan(projectId: string, filename: unknown, { dir }: { dir?: string } = {}) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  // `dir`: the plans folder of another Claude account, one of the known ones.
  const source = path.join(state.claudePlanDirs().find((known) => known === dir) || state.plansDir, path.basename(shown(filename || '')));
  if (!fs.existsSync(source)) return { error: 'That plan file no longer exists' };
  let body: string;
  try {
    body = fs.readFileSync(source, 'utf8');
  } catch (err) {
    return { error: errMessage(err) };
  }
  const phases = readPlanSteps(body, path.basename(source, '.md'));
  if (!phases.length) return { error: 'This plan has no steps to make phases of: no list under a heading.' };
  // As the files were read at the move: a plan's steps may be many, and long.
  // The steps are texts of one line, and the refs are made here: the plan takes them all.
  parts.store.importOps(parts.project.id, phaseOps(phases), null);
  state.notifyRendererProjectsChanged();
  return { ok: true, phases: phases.length };
}
