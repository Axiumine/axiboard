// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repository folders of a project as the engine uses them: the base branch a new job starts from (the one the folder
// sets, else the one git says it has) and the folder views of the state (base branch and check command, each marked as
// found by itself or set). Finding them runs git and reads files, so the views are kept for a minute and refreshed in the
// background: the state never waits for them.
import type { FactorySettings, FolderView } from '../../common/factory/types';
import { resolveFolder } from './folder-detect';
import type { EngineCtx } from './engine-core';
import { folderSettings, guard } from './engine-core';

/** How long the views are kept. */
const FOLDERS_MS = 60 * 1000;
/** The base branch when git cannot say. */
const FALLBACK_BASE = 'main';

/** The base branch of the folder as git has it; main when git cannot be asked. */
async function detectedBase(ctx: EngineCtx, dir: string): Promise<string> {
  try {
    return await ctx.deps.gitOps.defaultBranch(dir);
  } catch (err) {
    ctx.deps.log(`factory: base branch of ${dir}: ${err instanceof Error ? err.message : String(err)}`);
    return FALLBACK_BASE;
  }
}

/** The base branch a new job in the folder starts from: the folder's setting, or the one found in the repository. */
async function baseBranchFor(ctx: EngineCtx, settings: FactorySettings, dir: string): Promise<string> {
  const { baseBranch } = folderSettings(settings, dir);
  return baseBranch === '' ? detectedBase(ctx, dir) : baseBranch;
}

function signatureOf(settings: FactorySettings, dirs: string[]): string {
  return JSON.stringify([dirs, settings.folders]);
}

/** Reads the views of the folders; the state is told when they differ from the ones it had. */
async function refresh(ctx: EngineCtx, projectId: string, settings: FactorySettings, dirs: string[]): Promise<void> {
  const { deps } = ctx;
  const signature = signatureOf(settings, dirs);
  const previous = ctx.folders.get(projectId)?.views ?? [];
  ctx.folders.set(projectId, { at: deps.now().getTime(), signature, loading: true, views: previous });
  const views = await Promise.all(dirs.map((dir) => resolveFolder(dir, settings.folders[dir], (one) => detectedBase(ctx, one))));
  ctx.folders.set(projectId, { at: deps.now().getTime(), signature, loading: false, views });
  if (JSON.stringify(views) !== JSON.stringify(previous)) deps.emit(projectId);
}

/**
 * The views of the project's folders as last read, at once. A read starts in the background when there is none, when the
 * last is a minute old, or when the folders or their settings changed since; the state is sent again when it ends.
 */
function folderViews(ctx: EngineCtx, projectId: string): FolderView[] {
  const { deps } = ctx;
  const dirs = deps.projectFolders(projectId);
  const settings = deps.store.settings(projectId);
  const kept = ctx.folders.get(projectId);
  const stale = kept === undefined || kept.signature !== signatureOf(settings, dirs) || deps.now().getTime() - kept.at >= FOLDERS_MS;
  if (stale && kept?.loading !== true) void guard(ctx, `folders of ${projectId}`, () => refresh(ctx, projectId, settings, dirs));
  return kept?.views ?? [];
}

export { baseBranchFor, folderViews };
