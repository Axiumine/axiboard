// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which parts of Axiboard the sessions of an agent use: a switch for each, and the tools each one has.
import { useEffect, useState, type ReactElement } from 'react';
import { AGENT_TOOL_GROUPS, type AgentProfile, type AgentToolGroup } from '../../../../shared/src/agent-profile';
import { TOOL_GROUPS } from '../../../common/agent-tool-groups';
import type { AgentToolSet } from '../../../common/ipc/agents-guide-api';
import { changeAgent } from './agent-changes';
import { Field } from './settings-fields';

const EXPLAINED = 'Which parts of Axiboard its sessions can use. It is not a barrier: it does not stop the shell. A part turned off is refused from the next call, in open sessions too; one turned on holds for new sessions.';

/** The groups after one was switched; null when all are on. */
function withGroup(groups: AgentProfile['toolGroups'], group: AgentToolGroup): AgentToolGroup[] | null {
  const now = groups ?? [...AGENT_TOOL_GROUPS];
  const next = AGENT_TOOL_GROUPS.filter((one) => (one === group ? !now.includes(one) : now.includes(one)));
  return next.length === AGENT_TOOL_GROUPS.length ? null : next;
}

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
    <Field label="Axiboard tools" text={EXPLAINED} wide>
      <div className="agp-tools">
        <span className="agp-groups">
          {AGENT_TOOL_GROUPS.map((group) => {
            const isOn = agent.toolGroups === null || agent.toolGroups.includes(group);
            return (
              <button key={group} type="button" className={`ws-chip agp-group${isOn ? ' on' : ''}`} aria-pressed={isOn} onClick={() => void changeAgent(agent.id, { toolGroups: withGroup(agent.toolGroups, group) })}>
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
