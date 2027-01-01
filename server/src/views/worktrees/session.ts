// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session or a terminal started in a worktree. A worktree is a separate checkout already, so Claude is never asked
// for another one on top.
import { isRecord } from '@axiboard/shared/is-record';
import { fieldsFor } from '@axiboard/shared/session-config';
import { splitVcsId } from '@axiboard/shared/vcs-id';
import type { Link } from '../../link/link';
import type { Preferences } from '../../ui/preferences';
import { refused } from '../git/failure';
import { rememberStart } from '../sessions/start-again';

/** The folder's defaults, as the desktop resolves them, without a worktree of its own. */
async function optionsFor(link: Link, folder: string, runtime: string): Promise<Record<string, unknown>> {
  const defaults = await link.request('get-effective-settings', folder).catch(() => null);
  const keys = new Set(fieldsFor(runtime).map((field) => field.key));
  const options: Record<string, unknown> = Object.fromEntries(Object.entries(isRecord(defaults) ? defaults : {}).filter(([key]) => keys.has(key)));
  if (keys.has('worktree')) options['worktree'] = false;
  delete options['worktreeName'];
  return options;
}

/** Starts it and answers its session id. What it was started with is kept in case it ends before it saves a message. */
export async function startInWorktree(link: Link, at: { projectId: string; path: string }, runtime: string, preferences?: Preferences): Promise<string> {
  const spec = { mode: 'new', projectPath: at.path, projectId: splitVcsId(at.projectId).projectId, runtime };
  const options = runtime === 'terminal' ? {} : { options: await optionsFor(link, at.path, runtime) };
  const asked = { ...spec, ...options };
  const result = refused(await link.request('launch-session', asked));
  if (!isRecord(result) || typeof result['sessionId'] !== 'string') throw new Error('Could not start the session');
  rememberStart(preferences, result['sessionId'], asked);
  return result['sessionId'];
}

export interface Cli {
  readonly id: string;
  readonly label: string;
}

/** The command lines a session can start with here; Claude when the engine lists none. */
export async function clis(link: Link): Promise<Cli[]> {
  const harnesses = await link.request('get-harnesses').catch(() => []);
  const enabled = harnesses.filter((harness) => harness.enabled);
  return enabled.length ? enabled : [{ id: 'claude', label: 'Claude' }];
}
