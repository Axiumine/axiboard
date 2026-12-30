// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main answers about a project's plan (src/main/plan-store.ts), as the Plan and Todos tabs read it
// (views/project-page/plan-model.ts).

export interface PlanItem {
  id?: string | undefined;
  line: number;
  text: string;
  done: boolean;
  archivedAt?: string | null;
}
export interface PlanPhase {
  id?: string;
  line: number;
  title: string;
  headingDone?: boolean | null;
  done: boolean;
  ticked: number;
  items: PlanItem[];
  archivedAt?: string | null;
}
export interface PlanSummary {
  phases: PlanPhase[];
  done: number;
  total: number;
  next: { id?: string; line: number; title?: string } | null;
}
/** What the archive holds: counted apart, as the window has its phases and todos only while it shows them. */
export interface PlanArchive {
  phases: number;
  phasesDone: number;
  todos: number;
  todosDone: number;
}
export interface PlanLink {
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at: string;
}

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
