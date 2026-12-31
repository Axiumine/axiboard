// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which agent has a role in a project: the merge queue's fixer, or one added to a reviewer of the software factory.
// Saved as it is picked; nothing is shown while no agent can start a session.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { alertOnTarget } from '../../ui/overlay-target';
import { readStartableAgents } from './agent-start';

export function ProjectRoleSelect({ projectId, role, label, none }: Readonly<{ projectId: string; role: string; label: string; none: string }>): ReactElement | null {
  const [agents, setAgents] = useState<readonly AgentProfileRow[]>([]);
  const [chosen, setChosen] = useState('');
  useEffect(() => {
    let stale = false;
    const read = async (): Promise<void> => {
      const [rows, settings] = await Promise.all([readStartableAgents(), window.api.getAgentLandingSettings(projectId)]);
      if (stale) return;
      setAgents(rows);
      setChosen(settings.roles[role] ?? '');
    };
    // With nothing read the field is not there.
    void read().catch(() => {});
    return () => {
      stale = true;
    };
  }, [projectId, role]);
  const pick = async (id: string): Promise<void> => {
    const before = chosen;
    setChosen(id);
    const answer = await window.api.setAgentProjectRole(projectId, role, id || null);
    if (!('error' in answer)) return;
    alertOnTarget(answer.error);
    // Refused: what is saved is shown again.
    setChosen(before);
  };
  if (!agents.length) return null;
  return (
    <label className="agp-role">
      <span>{label}</span>
      <select className="settings-select" value={chosen} onChange={(event) => void pick(event.target.value)}>
        <option value="">{none}</option>
        {agents.map((agent) => (
          <option key={agent.id} value={agent.id}>
            {agent.name}
          </option>
        ))}
      </select>
    </label>
  );
}
