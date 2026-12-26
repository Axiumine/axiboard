// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of the plan's migration (plan-migration.ts) share: the names of the files, what one migration was given,
// and what a move answers.

import type { PlanDb } from './plan-types';
import type { PlanStore } from './plan-store';

export const BACKUP_DIR = '.axiboard-backup';
export const PLAN_FILES = ['plan.md', 'plan-tracker.md', 'todos.md'] as const;
export type PlanFile = typeof PLAN_FILES[number];

/** The user's notes pad of a project (projects.ts NOTE_FILE): where text that is not a phase, an item or a todo goes. */
export const NOTE_FILE = 'note.md';

/** What this module reads of a project row. */
export interface PlanProject {
  id: string;
  name: string;
  root: string;
  planStore?: string | null;
}

export interface PlanMigrationDeps {
  db: PlanDb & { getProject(id: string): PlanProject | null; listProjects(): PlanProject[] };
  store: PlanStore;
  now?: () => string;
  log?: { info?: (...args: unknown[]) => void; error?: (...args: unknown[]) => void };
  /** Told when a straggler was read: which file, and the session that most likely wrote it (null when none runs). */
  onStraggler?: (projectId: string, info: { file: PlanFile; sessionId: string | null }) => void;
}

/** The state of one migration, with what it was given (the defaults filled in). */
export interface MigrationContext extends Required<PlanMigrationDeps> {
  /** The error of the last try, by project, for the Plan tab's banner. */
  errors: Map<string, string>;
}

export type MigrationResult =
  | { ok: true; migrated: boolean; backupDir: string | null }
  | { ok: false; retry: true }
  | { ok: false; retry?: false; error: string };
