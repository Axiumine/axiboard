// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The default agent of a project or of a track, on the project's Settings tab: the one New session and the Start menus
// of the plan and the todos offer first. Saved as it is picked.
import { useEffect, useState, type ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { useIpcEvent } from '../../state/useIpcEvent';
import { alertOnTarget } from '../../ui/overlay-target';
import { readAgentRows, startableAgents, unavailableChoice } from './agent-start';
import { onAgentsChanged } from './agents-store';

export interface DefaultOf {
  scope: 'project' | 'track';
  projectId: string;
  /** The project's id or the track's. */
  scopeId: string;
}

async function readChosen({ scope, projectId, scopeId }: DefaultOf): Promise<string> {
  const defaults = await window.api.getAgentDefaults(projectId);
  return (scope === 'project' ? defaults.project : defaults.tracks[scopeId]) ?? '';
}

export function useDefaultAgent({ scope, projectId, scopeId }: DefaultOf) {
  const [agents, setAgents] = useState<readonly AgentProfileRow[]>([]);
  const [chosen, setChosen] = useState('');
  const [changes, setChanges] = useState(0);
  useIpcEvent(onAgentsChanged, () => setChanges((now) => now + 1));
  useEffect(() => {
    let stale = false;
    const read = async (): Promise<void> => {
      const [rows, id] = await Promise.all([readAgentRows(), readChosen({ scope, projectId, scopeId })]);
      if (stale) return;
      setAgents(rows);
      setChosen(id);
    };
    // With nothing read the field is not there.
    void read().catch(() => {});
    return () => {
      stale = true;
    };
  }, [scope, projectId, scopeId, changes]);
  const pick = async (id: string): Promise<void> => {
    setChosen(id);
    const answer = await window.api.setAgentDefault(scope, scopeId, id || null);
    if (!('error' in answer)) return;
    alertOnTarget(answer.error);
    // Refused: what is saved is shown again.
    setChanges((now) => now + 1);
  };
  return { agents, chosen, pick };
}

interface SelectProps {
  readonly value: ReturnType<typeof useDefaultAgent>;
  readonly className: string;
  /** What no default says. */
  readonly none: string;
}

export function DefaultAgentSelect({ value: { agents, chosen, pick }, className, none }: SelectProps): ReactElement | null {
  const startable = startableAgents(agents);
  const gone = unavailableChoice(agents, chosen);
  if (!startable.length && !gone) return null;
  return (
    <select className={className} title="Default agent" aria-label="Default agent" value={chosen} onChange={(e) => void pick(e.currentTarget.value)}>
      <option value="">{none}</option>
      {gone ? <option value={gone.id}>{gone.label}</option> : null}
      {startable.map((agent) => (
        <option key={agent.id} value={agent.id}>
          {agent.name}
        </option>
      ))}
    </select>
  );
}
