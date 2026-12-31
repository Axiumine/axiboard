// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two tries side by side: files, what to look at, cost and diff, with Keep this one.
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { DUEL_KEPT_NOTE, duelSummary } from '../../../../shared/src/agents-quality-words';
import type { AgentDuelSide, AgentDuelView } from '../../../common/ipc/agents-review-api';
import { QualityDialog } from './QualityDialog';

function Side({ side, kept, onKeep }: Readonly<{ side: AgentDuelSide; kept: number | null; onKeep: () => void }>): ReactElement {
  return (
    <section className="agp-duel-side">
      <h4>
        {side.profileName} ({side.cli}){side.running ? ' · running' : ''}
      </h4>
      <div>
        <code>{side.branch}</code>
      </div>
      <div className="agp-ask-note">{side.worktreePath}</div>
      <div>{duelSummary(side)}</div>
      <ul>
        {side.risks.map((risk) => (
          <li key={risk}>{risk}</li>
        ))}
      </ul>
      <ul>
        {side.files.map((file) => (
          <li key={file.path}>
            <code>{file.path}</code> +{file.added} −{file.removed}
          </li>
        ))}
      </ul>
      <pre className="agp-duel-diff">{side.diff || 'No change yet.'}</pre>
      <button type="button" className="ws-btn" disabled={kept !== null} onClick={onKeep}>
        {kept === side.slot ? 'Kept' : 'Keep this one'}
      </button>
    </section>
  );
}

function useDuel(sessionId: string) {
  const [duel, setDuel] = useState<AgentDuelView | null>(null);
  const [error, setError] = useState('');
  const read = useCallback(async (): Promise<void> => {
    const answer = await window.api.getAgentDuel(sessionId);
    if (answer && 'error' in answer) setError(answer.error);
    else setDuel(answer);
  }, [sessionId]);
  useEffect(() => {
    void read();
  }, [read]);
  const keep = async (duelId: string, slot: number): Promise<void> => {
    const answer = await window.api.keepAgentDuel(duelId, slot);
    if ('error' in answer) setError(answer.error);
    else await read();
  };
  return { duel, error, keep, read };
}

export function DuelCompareDialog({ sessionId, onClose }: Readonly<{ sessionId: string; onClose: () => void }>): ReactElement {
  const { duel, error, keep, read } = useDuel(sessionId);
  const actions = (
    <button type="button" className="new-session-start-btn" onClick={() => void read()}>
      Read again
    </button>
  );
  return (
    <QualityDialog title="Compare the two tries" error={error} wide actions={actions} onClose={onClose}>
      {duel ? <p>{duel.title}</p> : <p>Reading…</p>}
      <div className="agp-duel">
        {duel?.sides.map((side) => (
          <Side key={side.slot} side={side} kept={duel.kept} onKeep={() => void keep(duel.id, side.slot)} />
        ))}
      </div>
      {duel && duel.kept !== null ? <div className="agp-ask-note">{DUEL_KEPT_NOTE}</div> : null}
    </QualityDialog>
  );
}
