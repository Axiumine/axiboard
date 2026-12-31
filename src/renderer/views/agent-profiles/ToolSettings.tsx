// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which parts of Axiboard the sessions of an agent use: a switch for each, and the tools each one has.
import { useEffect, useState, type ReactElement } from 'react';
import { AGENT_TOOL_GROUPS, type AgentProfile } from '../../../../shared/src/agent-profile';
import { SETTINGS_WORDS, TOOL_GROUPS, withToolGroup } from '../../../../shared/src/agents-roster-settings';
import type { AgentToolSet } from '../../../common/ipc/agents-guide-api';
import { changeAgent } from './agent-changes';
import { Field } from './settings-fields';

function useToolSets(): readonly AgentToolSet[] {
  const [sets, setSets] = useState<readonly AgentToolSet[]>([]);
  useEffect(() => {
    void window.api.getAgentToolSets().then(setSets);
  }, []);
  return sets;
}

function ToolList({ set }: Readonly<{ set: AgentToolSet }>): ReactElement {
  const { label, what } = TOOL_GROUPS[set.group];
  return (
    <details className="agp-toolset">
      <summary>
        <span className="agp-toolset-name">{label}</span> <span className="agp-dim">{what}</span>
      </summary>
      <ul>
        {set.tools.map((tool) => (
          <li key={tool.name}>
            <code>{tool.name}</code> <span className="agp-dim">{tool.what}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ToolSettings({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const sets = useToolSets();
  return (
    <Field label="Axiboard tools" text={SETTINGS_WORDS.tools} wide>
      <div className="agp-tools">
        <span className="agp-groups">
          {AGENT_TOOL_GROUPS.map((group) => {
            const isOn = agent.toolGroups === null || agent.toolGroups.includes(group);
            return (
              <button key={group} type="button" className={`ws-chip agp-group${isOn ? ' on' : ''}`} aria-pressed={isOn} onClick={() => void changeAgent(agent.id, { toolGroups: withToolGroup(agent.toolGroups, group) })}>
                {TOOL_GROUPS[group].label}
              </button>
            );
          })}
        </span>
        {sets.map((set) => (
          <ToolList key={set.group} set={set} />
        ))}
      </div>
    </Field>
  );
}
