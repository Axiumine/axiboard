// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plans' IPC handlers (app.ts): listed, read and saved, from the plans folder of each Claude account.

import { isUtf8 } from 'node:buffer';
import type * as PlansSourceModule from '../plans-source';
import { fieldsOf, messageIn } from '../../common/unknown-values';
import { sha1Hex } from '../project-files';
import { NOT_UTF8 } from '../text-bytes';
import { keepLineEnds, savingChosen } from '../text-line-ends';
import { saveText } from '../versioned-save';
import type { AppDeps } from './app-types';
import type { IpcMainLike, Saved } from './handler-types';

/** A plan of the list; `dir` when it is not in the app's own plans folder. */
type ListedPlan = ReturnType<typeof PlansSourceModule.readPlans>[number] & { dir?: string };

/** The plans folder of each Claude account, ~/.claude's first. */
function planDirs(ctx: AppDeps): string[] {
  return ctx.claudeAccounts.each((id) => (id === 'default' ? ctx.PLANS_DIR : ctx.claudeAccounts.plansDir(id))).map(({ path: dir }) => dir);
}

/** Index plans for FTS. */
function indexPlans(ctx: AppDeps, plans: ListedPlan[]): void {
  try {
    ctx.deleteSearchType('plan');
    ctx.upsertSearchEntries(
      plans.map((p) => ({
        // As the list tells them apart (planKey of shared/src/plans-list-model.ts).
        id: p.dir ? `${p.dir}/${p.filename}` : p.filename,
        type: 'plan',
        folder: null,
        title: p.title,
        body: p.content,
      })),
    );
  } catch {
    // The list does not wait for the search: the next look indexes them again.
  }
}

/** Each plan with the session that wrote it, its folder and project. */
function linked(ctx: AppDeps, plans: ListedPlan[]): unknown {
  const { console, dbModule, linkPlans, projectResolver, projects } = ctx;
  let slugSessions: Parameters<typeof PlansSourceModule.linkPlans>[1] = [];
  let projectRows: Parameters<typeof PlansSourceModule.projectResolver>[0] = [];
  try {
    slugSessions = dbModule.getSlugSessions();
    projectRows = dbModule.listProjects();
  } catch (err) {
    console.error('Error linking plans to sessions:', err);
  }
  return linkPlans(
    plans,
    slugSessions,
    projectResolver(projectRows, (cwd, rows) => projects.projectForCwd(cwd, rows)),
  );
}

function listPlans(ctx: AppDeps): unknown {
  const { PLANS_DIR, console, readPlans } = ctx;
  try {
    const plans = planDirs(ctx)
      .flatMap((dir) => readPlans(dir).map((plan) => (dir === PLANS_DIR ? plan : { ...plan, dir })))
      .sort((a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime());

    indexPlans(ctx, plans);
    return linked(ctx, plans);
  } catch (err) {
    console.error('Error reading plans:', err);
    return [];
  }
}

function readPlan(ctx: AppDeps, filename: string, dir: unknown): { content: string; filePath: string; version?: string } {
  const { PLANS_DIR, console, fs, path } = ctx;
  try {
    const filePath = path.join(planDirs(ctx).find((known) => known === dir) || PLANS_DIR, path.basename(filename));
    const bytes = fs.readFileSync(filePath);
    return { content: bytes.toString('utf8'), filePath, version: sha1Hex(bytes) };
  } catch (err) {
    console.error('Error reading plan:', err);
    return { content: '', filePath: '' };
  }
}

/** With the version that was read, a plan still there is written only over that file: Claude rewrites the plans it works on. */
function savePlan(ctx: AppDeps, filePath: string, content: string, options: { expectedVersion?: unknown } | null | undefined): Saved | ReturnType<typeof saveText> {
  const { console, fs, path } = ctx;
  try {
    const resolved = path.resolve(filePath);
    if (!planDirs(ctx).some((dir) => resolved.startsWith(dir + path.sep))) {
      return { ok: false, error: 'path outside plans directory' };
    }
    const held = options?.expectedVersion;
    const there = fs.existsSync(resolved);
    if (typeof held === 'string' && there) return saveText(resolved, content, held);
    const current = there ? fs.readFileSync(resolved) : Buffer.alloc(0);
    if (!isUtf8(current)) return { ok: false, error: NOT_UTF8 };
    fs.writeFileSync(resolved, keepLineEnds(current.toString('utf8'), content), 'utf8');
    return { ok: true };
  } catch (err) {
    console.error('Error saving plan:', err);
    return { ok: false, error: messageIn(err) };
  }
}

export function registerPlans(ipcMain: IpcMainLike, ctx: AppDeps): void {
  // --- IPC: get-plans ---
  // Each plan with the session that wrote it, its folder and project, for the
  // Plans tab's Group, Filter and Sort (plans-source.js, views/plans/plans-list.ts).
  ipcMain.handle('get-plans', () => listPlans(ctx));

  // --- IPC: read-plan ---
  ipcMain.handle('read-plan', (_event: unknown, filename: string, dir?: unknown) => readPlan(ctx, filename, dir));

  // --- IPC: save-plan ---
  ipcMain.handle('save-plan', (_event: unknown, filePath: string, content: string, options?: { expectedVersion?: unknown } | null) => savingChosen(fieldsOf(options)['eolChosen'], () => savePlan(ctx, filePath, content, options)));
}
