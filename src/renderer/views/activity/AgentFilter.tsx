// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whose actions a list shows: everyone's, the session's own, or those of the subagents of one type. It is there only when a
// subagent did something in what the list is about; the counts are of all of it, not of the page that is loaded.
import type { ReactElement } from 'react';
import { MAIN_AGENT, UNTYPED_AGENT, times } from '../../../../shared/src/activity-text';
import type { ActivityAgentCount } from '../../../../shared/src/activity-types';

/** What a subagent with no known type is called. */
export const UNTYPED = 'subagent';

function labelOf({ type, count, errors }: ActivityAgentCount): string {
  const counted = [count, ...(errors > 0 ? [times(errors, 'error')] : [])].join(', ');
  return `${type ?? UNTYPED} (${counted})`;
}

export function AgentFilter({ agents, value, onChange }: Readonly<{ agents: readonly ActivityAgentCount[]; value: string; onChange: (value: string) => void }>): ReactElement | null {
  // A filter that is on stays to be taken off, also when the period has no subagent left.
  if (agents.length === 0 && value === '') return null;
  const choices = [
    { id: '', label: 'All' }, { id: MAIN_AGENT, label: 'Main agent' },
    ...agents.map(one => ({ id: one.type ?? UNTYPED_AGENT, label: labelOf(one) })),
  ];
  if (!choices.some(({ id }) => id === value)) choices.push({ id: value, label: `${value === UNTYPED_AGENT ? UNTYPED : value} (0)` });
  return (
    <div className="ac-agents" role="group" aria-label="Agent">
      {choices.map(({ id, label }) => <button key={id} type="button" className="ac-agent" aria-pressed={id === value} onClick={() => onChange(id)}>{label}</button>)}
    </div>
  );
}
