// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Under the rules of the Preload tab: a local.sh changed, and the running
// sessions that load it keep the environment they started with. The main
// process tells which (src/main/overview/restart.ts), the same the Overview's
// widget shows. Each is listed with Restart session, which stops it and
// resumes it; nothing is restarted by itself. A plain terminal is not listed:
// it would lose its shell.
import * as React from 'react';
import type { SourceName } from '../../../../shared/src/overview/sources';
import { staleList } from '../../../../shared/src/overview/widgets/preload';
import { restartSession } from '../../app/shell/restart-session';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { cleanDisplayName } from '../../ui/utils';
import { readSourcesAgain, useSources } from '../overview/use-sources';

const SOURCES: readonly SourceName[] = ['restart'];

export function StaleSessions({ projectId }: Readonly<{ projectId: string }>): React.ReactElement | null {
  const [busy, setBusy] = React.useState<string | null>(null);
  const { sessions, notes } = staleList(useSources(projectId, SOURCES));
  if (!sessions.length && !notes.length) return null;
  const press = async (id: string) => {
    if (!confirmOnTarget('Restart this session? It stops now, with whatever it is doing, and is resumed with the new local.sh.')) return;
    setBusy(id);
    const restarted = await restartSession(id, { isShown: true });
    if (!restarted.ok) alertOnTarget(restarted.error);
    await readSourcesAgain(projectId, SOURCES);
    setBusy(null);
  };
  return (
    <div className="ws-env-stale" role="status">
      {sessions.length > 0 && <div>local.sh changed. These running sessions still have the environment they started with:</div>}
      {sessions.map(({ sessionId, title }) => {
        const name = cleanDisplayName(title) || 'New session';
        return (
          <div className="ws-env-stale-row" key={sessionId}>
            <span title={name}>{name}</span>
            <button
              type="button"
              className="ws-env-exclude"
              disabled={busy !== null}
              onClick={() => {
                void press(sessionId);
              }}
            >
              Restart session
            </button>
          </div>
        );
      })}
      {notes.map((note) => (
        <div key={note}>{note}</div>
      ))}
    </div>
  );
}
