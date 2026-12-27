// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph's menus run outside the menu itself: an address opened in the browser, and an action that needs no
// dialog (menus.ts).
import type { GitGraphActionAnswer as ActionResult } from '../../../../common/ipc/types';
import { pageApi } from '../shared/page-api';
import type { MenuCtx } from './menu-types';

type Api = ReturnType<typeof pageApi>;

export function gitGraphOpenExternal(url: string): void {
  const api = pageApi();
  if (api && api.openExternal) api.openExternal(url);
}

/** Runs a non-dialog ("immediate") whitelisted action, reports git's stderr, then refreshes. */
export async function gitGraphRunImmediateAction(ctx: MenuCtx, actionId: string, params?: unknown): Promise<ActionResult | null> {
  const api: Api = pageApi();
  if (!(api && api.runGitGraphAction)) return null;
  const result = await api.runGitGraphAction(ctx.projectId, ctx.folderPath, actionId, params);
  if (!result || result.cancelled) return result || null;
  if (result.error) {
    if (typeof ctx.onActionError === 'function') ctx.onActionError(result.error);
    return null;
  }
  if (typeof ctx.refresh === 'function') ctx.refresh();
  return result;
}
