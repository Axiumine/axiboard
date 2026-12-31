// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Try with two agents: the same prompt to two of them, each in a worktree of its own. Only from this button.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { present } from '../../../common/present';
import { QualityDialog } from './QualityDialog';

interface Props {
  projectId: string;
  /** The project's repositories: one at least. */
  repositories: readonly string[];
  title: string;
  prompt: string;
  /** Two at least. */
  agents: readonly AgentProfileRow[];
  onStarted: () => void;
  onClose: () => void;
}

function Pick({ label, value, agents, onPick }: Readonly<{ label: string; value: string; agents: readonly AgentProfileRow[]; onPick: (id: string) => void }>): ReactElement {
  return (
    <label className="settings-label">
      {label}
      <select className="settings-select" value={value} onChange={(event) => onPick(event.target.value)}>
        {agents.map((agent) => (
          <option key={agent.id} value={agent.id}>
            {agent.name} ({agent.cli})
          </option>
        ))}
      </select>
    </label>
  );
}

function Repository({ repositories, value, onPick }: Readonly<{ repositories: readonly string[]; value: string; onPick: (folder: string) => void }>): ReactElement | null {
  if (repositories.length < 2) return null;
  return (
    <label className="settings-label">
      Repository
      <select className="settings-select" value={value} onChange={(event) => onPick(event.target.value)}>
        {repositories.map((folder) => (
          <option key={folder} value={folder}>
            {folder}
          </option>
        ))}
      </select>
    </label>
  );
}

export function DuelStartDialog({ projectId, repositories, title, prompt, agents, onStarted, onClose }: Readonly<Props>): ReactElement {
  // Two different CLIs first, when the agents have them.
  const lead = present(agents[0], 'agent');
  const [first, setFirst] = useState(lead.id);
  const [second, setSecond] = useState(() => present(agents.find((agent) => agent.cli !== lead.cli) ?? agents[1], 'agent').id);
  const [folder, setFolder] = useState(() => present(repositories[0], 'repository'));
  const [error, setError] = useState('');
  const [isBusy, setBusy] = useState(false);
  const start = async (): Promise<void> => {
    setBusy(true);
    const answer = await window.api.startAgentDuel({ projectId, title, prompt, profileIds: [first, second], folder });
    setBusy(false);
    if ('error' in answer) {
      setError(answer.error);
      return;
    }
    onStarted();
    onClose();
  };
  const actions = (
    <button type="button" className="new-session-start-btn" disabled={isBusy || first === second} onClick={() => void start()}>
      {isBusy ? 'Starting…' : 'Start both'}
    </button>
  );
  return (
    <QualityDialog title="Try with two agents" error={error} actions={actions} onClose={onClose}>
      <p>{title}</p>
      <Repository repositories={repositories} value={folder} onPick={setFolder} />
      <Pick label="First" value={first} agents={agents} onPick={setFirst} />
      <Pick label="Second" value={second} agents={agents} onPick={setSecond} />
      <div className="agp-ask-note">This runs the work twice: about double the use of your quota. Each works in a new worktree. Open either session to compare them.</div>
    </QualityDialog>
  );
}
