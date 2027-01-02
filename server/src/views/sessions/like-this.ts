// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New session like this one", as the desktop's New does in a session: the CLI, model and permissions it was started
// with, in its folder, project and track. With none remembered, the folder's defaults.
import type { Session } from '@axiboard/shared/remote/dto';
import { plainText } from '../../ui/plain-text';
import { createPreferences } from '../../ui/preferences';
import { launchOf, noteLaunch } from '../terminal/launch-memory';
import { start, type Deps } from './session-actions';

const FAILED = 'Could not start the session';

/** What it was started with, without where: the new one is filed as its session is now. */
async function keptOptions({ link, preferences = createPreferences(null) }: Deps, sessionId: string): Promise<Record<string, unknown> | undefined> {
  // A session that has written nothing yet: the computer still holds what it was started with.
  await noteLaunch(link, preferences, sessionId);
  const kept = launchOf(preferences, sessionId);
  return kept && Object.fromEntries(Object.entries(kept).filter(([key]) => key !== 'projectId' && key !== 'trackId'));
}

export async function newLikeThis(deps: Deps, session: Session): Promise<void> {
  const { projectPath, projectId, trackId } = session;
  const where = { mode: 'new', projectPath, ...(projectId ? { projectId } : {}), ...(trackId ? { trackId } : {}) };
  if (session.type === 'terminal') {
    await start(deps, { ...where, runtime: 'terminal' }, FAILED);
    // One of a CLI the user added: only the desktop app starts those for now, and it must not pass for one.
    if (session.otherCli) deps.dialogs.notice(`This is a plain terminal: only the desktop app starts ${plainText(session.otherCli.name)} for now.`);
    return;
  }
  const runtime = session.runtime || 'claude';
  const options = await keptOptions(deps, session.sessionId);
  await start(deps, { ...where, runtime, ...(options ? { options: { ...options, runtime } } : {}) }, FAILED);
}
