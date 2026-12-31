// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who changed a file: the sessions that wrote it, their agent and pull requests, and Ask why.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { FileSession } from '../../../common/ipc/agents-checks-api';
import { textIn } from '../../../common/unknown-values';
import { whyNotStartable } from '../agent-profiles/agent-actions';
import { agentsData } from '../agent-profiles/agents-view-state';
import { canAsk, openAskDialog } from '../agent-profiles/ask-dialog';
import { useGlobalEvent } from '../sidebar/owner-document';

interface Read {
  rows: readonly FileSession[] | null;
  error: string;
}

function useFileSessions(filePath: string): Read {
  const [read, setRead] = useState<Read>({ rows: null, error: '' });
  useEffect(() => {
    let isCurrent = true;
    void window.api.getFileSessions(filePath).then(
      (answer) => {
        if (isCurrent) setRead('error' in answer ? { rows: [], error: answer.error } : { rows: answer, error: '' });
      },
      (error: unknown) => {
        if (isCurrent) setRead({ rows: [], error: textIn(error) });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [filePath]);
  return read;
}

function Row({ row, name, onClose }: Readonly<{ row: FileSession; name: string; onClose: () => void }>): ReactElement {
  const ask = (): void => {
    onClose();
    // Its own agent answers when it still can: else the dialog opens on another, as for a session without one.
    const own = agentsData.get().rows.find((one) => one.id === row.agent?.id);
    const isGone = !!own && !!whyNotStartable(own);
    void openAskDialog({ fromSessionId: row.sessionId, question: `Why was ${name} changed this way?`, ...(row.agent && !isGone ? { profileId: row.agent.id } : {}) });
  };
  return (
    <li className="agp-who-row">
      <div>
        <b>{row.title}</b>
        <div className="agp-dim">{[row.agent?.name, row.cli, row.edits === 1 ? '1 edit' : `${row.edits} edits`, new Date(row.at).toLocaleString()].filter(Boolean).join(' · ')}</div>
        {row.pullRequests.map((url) => (
          <button key={url} type="button" className="agp-link" onClick={() => void window.api.openExternal(url)}>
            {url.replace('https://', '')}
          </button>
        ))}
      </div>
      {row.canAsk && canAsk() ? (
        <button type="button" className="ws-btn ws-btn--sm" onClick={ask}>
          Ask why
        </button>
      ) : null}
    </li>
  );
}

export function WhoChangedDialog({ filePath, onClose }: Readonly<{ filePath: string; onClose: () => void }>): ReactElement {
  const { rows, error } = useFileSessions(filePath);
  const name = filePath.slice(Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\')) + 1);
  useGlobalEvent('document', 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose();
  });
  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog agp-check-dialog" role="dialog" aria-modal="true" aria-label={`Who changed ${name}`}>
        <h3>Who changed {name}</h3>
        <div className="agp-dim">From the activity Axiboard indexed. Changes made by shell commands do not show here.</div>
        {rows === null ? <div className="agp-dim">Reading…</div> : null}
        {rows?.length === 0 && !error ? <div className="agp-check-item">No indexed session changed this file.</div> : null}
        {error ? (
          <div className="session-config-error" role="alert">
            {error}
          </div>
        ) : null}
        <ul className="agp-who">
          {rows?.map((row) => (
            <Row key={row.sessionId} row={row} name={name} onClose={onClose} />
          ))}
        </ul>
        <div className="new-session-actions">
          <button type="button" className="new-session-cancel-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
