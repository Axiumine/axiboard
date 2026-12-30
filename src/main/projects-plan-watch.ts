// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The watcher of each project folder (projects.ts): one fs.watch per folder, for the plan files a session with the old
// rules still writes (their ticks are credited to the most recently started running session of the project,
// plan-migration.ts), and to tell the page whether the note has text.

import fs from 'fs';
import type { PlanFile } from './plan-migration';
import { NOTE_FILE } from './project-note';
import { state } from './projects-state';
import { isDirectory } from './projects-fs';
import { hasNote } from './projects-files';
import { isPlanFile, STRAGGLER_FILES } from './projects-plan-state';
import type { ActiveSession, PlanCtx, ProjectRow } from './projects-types';

const planWatchers = new Map<string, { watcher: fs.FSWatcher }>(); // projectId → { watcher }

const runsFor = (session: ActiveSession, projectId: string): boolean => !session.exited && !session.isPlainTerminal && session.projectId === projectId;

/** The running session of a project that most recently started, or null. */
function runningProjectSession(projectId: string): string | null {
  let best: { id: string; at: number } | null = null;
  for (const [id, session] of state.planCtx?.activeSessions || []) {
    if (!runsFor(session, projectId)) continue;
    const at = session._openedAt || 0;
    if (!best || at > best.at) best = { id: session.realSessionId || id, at };
  }
  return best ? best.id : null;
}

/** A plan file changed in the folder: read as a straggler once the plan is in the database, else the page reads the files again. */
function onPlanFileChanged(projectId: string, name: PlanFile): void {
  const project = state.db.getProject(projectId);
  if (!project) return;
  if (project.planStore !== 'db' || !state.planMigration) {
    state.planCtx?.send?.('project-plan-changed', projectId);
    return;
  }
  state.planMigration.importStraggler(project, name, runningProjectSession(projectId));
}

function onChanged(row: ProjectRow, name: string): void {
  try {
    if (isPlanFile(name)) onPlanFileChanged(row.id, name);
    else state.planCtx?.send?.('project-note-changed', row.id, hasNote(row.root));
  } catch (err) {
    state.log.error?.('[projects] plan watch failed', err);
  }
}

/** What the watcher of a folder does with its events: the files of the plan and the note, once they are quiet. */
function folderListener(row: ProjectRow): (event: unknown, filename: string | null) => void {
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (_event, filename) => {
    const name = filename || '';
    if (!STRAGGLER_FILES.has(name) && name !== NOTE_FILE) return;
    pending.add(name);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const names = [...pending];
      pending.clear();
      for (const n of names) onChanged(row, n);
    }, 300);
  };
}

function startPlanWatcher(row: ProjectRow): void {
  let watcher: fs.FSWatcher;
  try {
    watcher = fs.watch(row.root, folderListener(row));
  } catch (err) {
    state.log.error?.(`[projects] could not watch ${row.root}`, err);
    return;
  }
  watcher.on('error', (err) => state.log.error?.(`[projects] watcher error for ${row.root}`, err));
  planWatchers.set(row.id, { watcher });
}

function closeWatcher(watcher: fs.FSWatcher): void {
  try {
    watcher.close();
  } catch {
    /* it is closed already */
  }
}

/** A project whose plan is still in files tries the move again: a folder that was not there at startup comes back. */
function retryMove(row: ProjectRow, ctx: PlanCtx): void {
  if (!state.planMigration || row.planStore === 'db' || state.planMigration.errorOf(row.id)) return;
  const result = state.planMigration.migrateProject(row);
  // nosemgrep: ajinabraham.njsscan.xss.xss_node.express_xss -- an event of the app with the project's id: no HTTP response and no HTML
  if (result.ok && result.migrated) ctx.send?.('project-plan-changed', row.id);
}

/** A watcher for each project folder that is there, none for one that is gone. */
export function refreshPlanWatchers(): void {
  const ctx = state.planCtx;
  if (!ctx) return;
  const rows = state.db.listProjects();
  const live = new Set(rows.map((r) => r.id));
  for (const [id, entry] of planWatchers) {
    if (live.has(id)) continue;
    closeWatcher(entry.watcher);
    planWatchers.delete(id);
  }
  for (const row of rows) {
    if (!isDirectory(row.root)) continue;
    retryMove(row, ctx);
    if (!planWatchers.has(row.id)) startPlanWatcher(row);
  }
}

export function initPlanWatch(ctx: PlanCtx): void {
  state.planCtx = ctx;
  refreshPlanWatchers();
}

export function stopPlanWatchers(): void {
  for (const entry of planWatchers.values()) closeWatcher(entry.watcher);
  planWatchers.clear();
  // Until initPlanWatch is called again, creating a project starts no watcher
  // (a stray fs.watch keeps a process alive).
  state.planCtx = null;
}
