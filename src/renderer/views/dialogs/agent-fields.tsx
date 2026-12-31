// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields the New Session and Continue dialogs share for a session of an agent: the agent, the CLI it runs with,
// and what is chosen with them (the form's defaults and what is sent).
import type { ReactElement, ReactNode, Ref } from 'react';
import { AGENT_CLIS, type AgentProfileRow } from '../../../../shared/src/agent-profile';
import { app } from '../../app/shell/state';
import { agentFormDefaults, agentStartOptions } from '../agent-profiles/agent-start';
import type { FormModel, Values } from '../session-config-form/form-model';

export interface CliChoice {
  id: string;
  label: string;
}

/** The CLIs that are switched on; `fallback` when there is no list. */
export async function switchedOnClis(fallback: CliChoice): Promise<CliChoice[]> {
  const list = await window.api.getHarnesses().catch(() => []);
  const enabled = list.filter((cli) => cli.enabled);
  return enabled.length ? enabled : [fallback];
}

/** What the form shows before the user changes anything: the folder's settings, with the agent's choices over them. */
export function formDefaultsOf(agent: AgentProfileRow | undefined, cli: string, folder: Values, projectId: string | null | undefined): Values {
  if (!agent) return folder;
  const project = app.cachedProjectTree.projects.find((one) => one.id === projectId);
  return agentFormDefaults({ agent, cli: AGENT_CLIS.find((one) => one === cli) ?? agent.cli, folder, projectAccount: project?.claudeConfigDir });
}

/** The options of the session: without an agent what the form says, with one what the user changed over the folder. */
export function sessionOptionsOf(model: FormModel, agent: AgentProfileRow | undefined, folder: Values): Values {
  if (!agent) return { ...model.getOptions(), runtime: model.runtime };
  return agentStartOptions(agent.id, model.runtime, folder, model.getOverrides());
}

export function FieldRow({ label, hint, wide, children }: Readonly<{ label: string; hint?: string | undefined; wide?: boolean; children: ReactNode }>): ReactElement {
  return (
    <div className={wide ? 'settings-field settings-field-wide' : 'settings-field'}>
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        {hint ? <span className="settings-description">{hint}</span> : null}
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
}

/** The agent of the session, or none; not there when no agent can start one. */
export function AgentSelect({ agents, value, onPick }: Readonly<{ agents: readonly AgentProfileRow[]; value: string; onPick: (id: string) => void }>): ReactElement | null {
  if (!agents.length) return null;
  const chosen = agents.find((agent) => agent.id === value);
  return (
    <FieldRow label="Agent" hint={chosen?.role}>
      <select className="settings-select agp-agent-select" aria-label="Agent" value={value} onChange={(e) => onPick(e.currentTarget.value)}>
        <option value="">No agent</option>
        {agents.map((agent) => (
          <option key={agent.id} value={agent.id}>
            {agent.name}
          </option>
        ))}
      </select>
    </FieldRow>
  );
}

interface CliSelectProps {
  label: string;
  hint?: string | undefined;
  clis: readonly CliChoice[];
  value: string;
  onPick: (runtime: string) => void;
  select?: Ref<HTMLSelectElement>;
}

export function CliSelect({ label, hint, clis, value, onPick, select }: Readonly<CliSelectProps>): ReactElement {
  return (
    <FieldRow label={label} hint={hint}>
      <select ref={select} className="settings-select agp-cli-select" aria-label={label} value={value} onChange={(e) => onPick(e.currentTarget.value)}>
        {clis.map((cli) => (
          <option key={cli.id} value={cli.id}>
            {cli.label}
          </option>
        ))}
      </select>
    </FieldRow>
  );
}
