// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whose actions a list shows: everyone's, the session's own, or those of the subagents of one type. It is there only when a
// subagent did something in what the list is about; the counts are of all of it, not of the page that is loaded.
import type { ReactElement } from 'react';
import { agentChoices } from '../../../../shared/src/activity-text';
import type { ActivityAgentCount } from '../../../../shared/src/activity-types';

export function AgentFilter({ agents, value, onChange }: Readonly<{ agents: readonly ActivityAgentCount[]; value: string; onChange: (value: string) => void }>): ReactElement | null {
  const choices = agentChoices(agents, value);
  if (choices.length === 0) return null;
  return (
    <div className="ac-agents" role="group" aria-label="Agent">
      {choices.map(({ id, label }) => (
        <button key={id} type="button" className="ac-agent" aria-pressed={id === value} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}
