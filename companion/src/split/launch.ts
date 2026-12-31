// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions a split starts: in the folder, project and track of the one split, as on the desktop.
import type { Session } from '@/sessions/model';
import { refreshSessionLists } from '@/sessions/refresh';
import { request, useConnection } from '@/store/connection';
import { fieldsFor } from '@axiboard/shared/session-config';

/** What the folder sets for this CLI: the options a new session of it takes. */
async function folderOptions(projectPath: string, runtime: string): Promise<Record<string, unknown>> {
  const defaults = await request<Record<string, unknown>>('get-effective-settings', [projectPath]);
  const read = new Set(fieldsFor(runtime).map((field) => field.key));
  return Object.fromEntries(Object.entries(defaults ?? {}).filter(([key]) => read.has(key)));
}

/** Starts a session of `runtime` ('terminal' for a plain one) where `beside` is, and gives its id. */
export async function startBeside(beside: Session, runtime: string): Promise<string> {
  const where = { mode: 'new', projectPath: beside.projectPath, projectId: beside.projectId ?? undefined, trackId: beside.trackId ?? undefined, runtime };
  const spec = runtime === 'terminal' ? where : { ...where, options: await folderOptions(beside.projectPath, runtime) };
  const result = await request<{ sessionId?: string; error?: string }>('launch-session', [spec]);
  if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
  await useConnection.getState().refreshLive();
  refreshSessionLists();
  return result.sessionId;
}
