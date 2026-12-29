// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session or a terminal started in a worktree. A worktree is a separate checkout already, so Claude is never asked
// for another one on top.
import { fieldsFor } from '@axiboard/shared/session-config';
import { splitVcsId } from '@axiboard/shared/vcs-id';
import type { Link } from '../../link/link';
import { refused } from '../git/failure';

/** The folder's defaults, as the desktop resolves them, without a worktree of its own. */
async function optionsFor(link: Link, folder: string, runtime: string): Promise<Record<string, unknown>> {
  const defaults = (await link.request('get-effective-settings', folder).catch(() => ({}))) as Record<string, unknown> | null;
  const keys = new Set(fieldsFor(runtime).map((field) => field.key));
  const options = Object.fromEntries(Object.entries(defaults ?? {}).filter(([key]) => keys.has(key)));
  if (keys.has('worktree')) options['worktree'] = false;
  delete options['worktreeName'];
  return options;
}

/** Starts it and answers its session id. */
export async function startInWorktree(link: Link, at: { projectId: string; path: string }, runtime: string): Promise<string> {
  const spec = { mode: 'new', projectPath: at.path, projectId: splitVcsId(at.projectId).projectId, runtime };
  const options = runtime === 'terminal' ? {} : { options: await optionsFor(link, at.path, runtime) };
  const result = refused((await link.request('launch-session', { ...spec, ...options })) as { sessionId?: string; error?: string });
  if (!result.sessionId) throw new Error('Could not start the session');
  return result.sessionId;
}

export interface Cli {
  readonly id: string;
  readonly label: string;
}

/** The command lines a session can start with here; Claude when the engine lists none. */
export async function clis(link: Link): Promise<Cli[]> {
  const harnesses = (await link.request('get-harnesses').catch(() => [])) as { id: string; label: string; enabled?: boolean }[];
  const enabled = harnesses.filter((harness) => harness.enabled);
  return enabled.length ? enabled : [{ id: 'claude', label: 'Claude' }];
}
