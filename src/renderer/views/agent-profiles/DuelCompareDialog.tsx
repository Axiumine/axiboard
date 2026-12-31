// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two tries side by side: files, what to look at, cost and diff, with Keep this one.
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentDuelSide, AgentDuelView } from '../../../common/ipc/agents-review-api';
import { QualityDialog } from './QualityDialog';

const costText = ({ costUsd, tokens }: AgentDuelSide): string => {
  const price = costUsd === null ? 'price not known' : `about $${costUsd.toFixed(2)}`;
  return `${Math.round(tokens / 1000)}k tokens, ${price}`;
};

function Side({ side, kept, onKeep }: Readonly<{ side: AgentDuelSide; kept: number | null; onKeep: () => void }>): ReactElement {
  const added = side.files.reduce((sum, file) => sum + file.added, 0);
  const removed = side.files.reduce((sum, file) => sum + file.removed, 0);
  return (
    <section className="agp-duel-side">
      <h4>
        {side.profileName} ({side.cli}){side.running ? ' · running' : ''}
      </h4>
      <div>
        <code>{side.branch}</code>
      </div>
      <div className="agp-ask-note">{side.worktreePath}</div>
      <div>
        {side.files.length} files, +{added} −{removed} · {costText(side)}
      </div>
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
      {duel && duel.kept !== null ? <div className="agp-ask-note">The other session is archived. Nothing was deleted: its worktree stays until you remove it in the Worktrees tab.</div> : null}
    </QualityDialog>
  );
}
