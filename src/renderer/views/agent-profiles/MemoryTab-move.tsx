// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Move to the repository…": the change a CLAUDE.md or AGENTS.md would get, written only on the user's yes.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentMemory } from '../../../../shared/src/agent-knowledge';
import type { AgentMemoryMove } from '../../../common/ipc/agents-facts-api';
import { MEMORY_WORDS } from '../../../../shared/src/agents-knowledge-memory';
import { MergeView } from '../../editor/MergeView';
import { changing } from './agent-changes';
import { useAgentData } from './agent-knowledge-data';
import { ReadState } from './agent-knowledge-state';

interface Props {
  entry: AgentMemory;
  reload: () => void;
  onClose: () => void;
}

const NONE: AgentMemoryMove = { targets: [], file: '', before: '', after: '' };

function Buttons({ entry, move, reload, onClose }: Readonly<Props & { move: AgentMemoryMove }>): ReactElement {
  const write = (): void => {
    void changing(() => window.api.moveAgentMemory(entry.id, move.file, move.before)).then((done) => {
      if (done) reload();
    });
  };
  return (
    <div className="ws-card-row agp-buttons">
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-accept" disabled={!move.file} onClick={write}>
        {MEMORY_WORDS.move}
      </button>
      <button type="button" className="ws-btn ws-btn--sm agp-discard" onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}

export function MemoryMove({ entry, reload, onClose }: Readonly<Props>): ReactElement {
  const [file, setFile] = useState<string | null>(null);
  const read = useAgentData<AgentMemoryMove>(`move:${entry.id}:${file ?? ''}`, () => window.api.getAgentMemoryMove(entry.id, file), NONE);
  const move = read.data;
  return (
    <div className="agp-move-panel" data-memory-id={entry.id}>
      <ReadState read={read}>
        <div className="agp-form-row">
          <span>{MEMORY_WORDS.moveNote}</span>
          <span className="ws-flex" />
          <select className="settings-select" aria-label="File" value={move.file} onChange={(event) => setFile(event.target.value)}>
            {move.targets.map((target) => (
              <option key={target.file} value={target.file} title={target.file}>
                {target.label}
              </option>
            ))}
          </select>
        </div>
        <MergeView key={`${move.file}\u0000${move.before}`} className="agp-merge" original={move.before} modified={move.after} filename={move.file} readOnly mergeControls={false} />
      </ReadState>
      <Buttons entry={entry} move={move} reload={reload} onClose={onClose} />
    </div>
  );
}
