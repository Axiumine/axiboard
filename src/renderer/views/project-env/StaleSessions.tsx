// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// After a local.sh is saved in the Preload tab: the sessions already running
// that load it keep the environment they started with. Each is listed with
// Restart session, which stops it and resumes it; nothing is restarted by
// itself. Only agent sessions shown in this window: a plain terminal would
// lose its shell, and one in a window of its own stays there.
import * as React from 'react';
import { openSession } from '../../app/shell/open-session';
import { app, openSessions, sessionMap } from '../../app/shell/state';
import type { AppSession } from '../../app/shell/state';
import { destroySession } from '../../terminal/terminal-manager';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { cleanDisplayName } from '../../ui/utils';
import { projectHelpers } from '../projects/helpers-island';
import { addStale, forgetStale, markRestarting, staleIds, staleVersion, subscribeStale } from './stale-store';

/** How long a stopped session is waited for before giving up: 50 times this. */
const STOP_STEP_MS = 200;

const sessionOf = (id: string): AppSession | undefined => sessionMap().get(id) ?? openSessions.get(id)?.session;

/** A running agent session with its terminal in this window. */
function restartable(id: string): AppSession | null {
  const entry = openSessions.get(id);
  const session = sessionOf(id);
  if (!entry || entry.closed || entry.shadow || !session) return null;
  return session.type !== 'terminal' && app.activePtyIds.has(id) ? session : null;
}

/** Whether the session is one of the project's that loads the file of the folder `dir`. */
function loads(id: string, project: { id: string; root: string }, dir: string): boolean {
  const session = restartable(id);
  if (!session || projectHelpers().projectForSession(session)?.project.id !== project.id) return false;
  // Every session of the project loads the project folder's file.
  const from = String(session.projectPath);
  return dir === project.root || [dir, `${dir}/`, `${dir}\\`].some((start, at) => (at ? from.startsWith(start) : from === start));
}

/** The local.sh at `filePath` was saved: remembers the running sessions that load it. */
export function markStaleSessions(project: { id: string; root: string }, filePath: string): void {
  const dir = filePath.replace(/[\\/]local\.sh$/, '');
  if (dir === filePath) return;
  addStale(project.id, [...openSessions.keys()].filter(id => loads(id, project, dir)));
}

/** Whether main has seen the session end. */
async function ended(id: string): Promise<boolean> {
  for (let tries = 0; tries < 50; tries++) {
    if (!(await window.api.getActiveSessions()).includes(id)) return true;
    await new Promise(resolve => setTimeout(resolve, STOP_STEP_MS));
  }
  return false;
}

/** Stops the session and resumes it, after asking; false when it was left as it was. */
async function restart(id: string): Promise<boolean> {
  const session = sessionOf(id);
  if (!session || !confirmOnTarget('Restart this session? It stops now, with whatever it is doing, and is resumed with the new local.sh.')) return false;
  // Its end is not for good: the terminal's history and what is typed in its Chat stay (ipc.ts).
  const restarted = markRestarting(id);
  try {
    const stopped = await window.api.stopSession(id);
    if (!stopped?.ok || !await ended(id)) {
      alertOnTarget(stopped?.error || 'The session did not stop, so it was not resumed.');
      return false;
    }
    app.activePtyIds.delete(id);
    // Its ended terminal goes: opening it then resumes it.
    destroySession(id, { forgetPersisted: false, preserveHistory: true });
    await openSession(session);
    return true;
  } finally {
    restarted();
  }
}

/** OpenCode runs the agent's tools in its shared service, which a restart of the session leaves as it is. */
const inService = (id: string): boolean => sessionOf(id)?.runtime === 'opencode';

export function StaleSessions({ projectId }: Readonly<{ projectId: string }>): React.ReactElement | null {
  const [busy, setBusy] = React.useState<string | null>(null);
  React.useSyncExternalStore(subscribeStale, staleVersion);
  const running = staleIds(projectId).filter(id => app.activePtyIds.has(id) && sessionOf(id));
  if (!running.length) return null;
  const ids = running.filter(id => !inService(id));
  const press = async (id: string) => {
    setBusy(id);
    try {
      if (await restart(id)) forgetStale(id);
    } catch (err) {
      console.warn('[preload] Could not restart the session', id, err);
      alertOnTarget('Could not restart the session.');
    }
    setBusy(null);
  };
  return (
    <div className="ws-env-stale" role="status">
      {ids.length > 0 && <div>Saved. These running sessions still have the environment they started with:</div>}
      {ids.map((id) => {
        const session = sessionOf(id);
        const name = cleanDisplayName(session?.name || session?.aiTitle || session?.summary || '') || id;
        return (
          <div className="ws-env-stale-row" key={id}>
            <span title={name}>{name}</span>
            <button type="button" className="ws-env-exclude" disabled={busy !== null} onClick={() => { void press(id); }}>Restart session</button>
          </div>
        );
      })}
      {ids.length < running.length && (
        <div>OpenCode sessions are not listed: their tools run in OpenCode&apos;s shared service, which gets the new variables only after the service itself restarts.</div>
      )}
    </div>
  );
}
