// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What it may do: permissions, the parts of Axiboard its sessions use, and what other sessions may do with it.
import type { ReactElement } from 'react';
import { CODEX_APPROVAL_POLICIES, CODEX_SANDBOX_MODES, PERMISSION_MODES, type Choice } from '../../../../shared/src/session-config';
import { AGENT_TOOL_GROUPS, type AgentPermissions, type AgentProfile, type AgentToolGroup } from '../../../../shared/src/agent-profile';
import { changeAgent } from './agent-changes';
import { Field, Group, SelectSetting, Toggle, type Option } from './settings-fields';

export const GROUP_LABELS: Record<AgentToolGroup, string> = {
  read: 'Read',
  plan: 'Plan and todos',
  sessions: 'Sessions',
  projects: 'Projects',
  devices: 'Devices',
  screen: 'Screen',
};

/** A permission of the closed list, with the choices of its CLI. */
interface Permission {
  key: keyof AgentPermissions;
  label: string;
  choices: readonly { value: string | null | boolean; label: string }[];
}

const named = (choices: readonly Choice[]): Permission['choices'] => choices.map(({ value, label }) => ({ value, label }));

const ON_OFF: Permission['choices'] = [
  { value: false, label: 'Off' },
  { value: true, label: 'On' },
];

export const PERMISSIONS: Record<AgentProfile['cli'], readonly Permission[]> = {
  claude: [{ key: 'permissionMode', label: 'Permissions', choices: named(PERMISSION_MODES) }],
  codex: [
    { key: 'codexSandbox', label: 'Sandbox', choices: named(CODEX_SANDBOX_MODES) },
    { key: 'codexApproval', label: 'Approval', choices: named(CODEX_APPROVAL_POLICIES) },
    { key: 'dangerouslySkipPermissions', label: 'Bypass approvals and sandbox', choices: ON_OFF },
  ],
  opencode: [{ key: 'dangerouslySkipPermissions', label: 'Auto-approve permissions', choices: ON_OFF }],
};

/** '' is "as the folder": the key is absent. A value goes as JSON, as null and '' are values of their own. */
const FOLDER = '';

function withPermission(permissions: AgentPermissions, permission: Permission, picked: string): AgentPermissions {
  const others: AgentPermissions = Object.fromEntries(Object.entries(permissions).filter(([key]) => key !== permission.key));
  const choice = permission.choices.find((one) => JSON.stringify(one.value) === picked);
  return choice ? { ...others, [permission.key]: choice.value } : others;
}

function PermissionField({ agent, permission }: Readonly<{ agent: AgentProfile; permission: Permission }>): ReactElement {
  const value = agent.permissions[permission.key];
  const options: Option[] = [{ value: FOLDER, label: 'Same as the folder' }, ...permission.choices.map((choice) => ({ value: JSON.stringify(choice.value), label: choice.label }))];
  return (
    <Field label={permission.label} text="For the sessions you start yourself. When a session calls it, the folder’s rules apply.">
      <SelectSetting label={permission.label} value={value === undefined ? FOLDER : JSON.stringify(value)} options={options} onSave={(picked) => void changeAgent(agent.id, { permissions: withPermission(agent.permissions, permission, picked) })} />
    </Field>
  );
}

/** The groups after one was switched; null when all are on. */
function withGroup(groups: AgentProfile['toolGroups'], group: AgentToolGroup): AgentToolGroup[] | null {
  const now = groups ?? [...AGENT_TOOL_GROUPS];
  const next = AGENT_TOOL_GROUPS.filter((one) => (one === group ? !now.includes(one) : now.includes(one)));
  return next.length === AGENT_TOOL_GROUPS.length ? null : next;
}

function ToolGroups({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  return (
    <Field label="Axiboard tools" text="Which parts of Axiboard its sessions can use. It does not limit the shell." wide>
      <span className="agp-groups">
        {AGENT_TOOL_GROUPS.map((group) => {
          const isOn = agent.toolGroups === null || agent.toolGroups.includes(group);
          return (
            <button key={group} type="button" className={`ws-chip agp-group${isOn ? ' on' : ''}`} aria-pressed={isOn} onClick={() => void changeAgent(agent.id, { toolGroups: withGroup(agent.toolGroups, group) })}>
              {GROUP_LABELS[group]}
            </button>
          );
        })}
      </span>
    </Field>
  );
}

export function AllowedSettings({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  return (
    <Group title="What it may do">
      {PERMISSIONS[agent.cli].map((permission) => (
        <PermissionField key={permission.key} agent={agent} permission={permission} />
      ))}
      <ToolGroups agent={agent} />
      <Field label="Other sessions can ask it" text="It appears in list_agents, with its description.">
        <Toggle label="Other sessions can ask it" isOn={agent.callable} onSave={(callable) => void changeAgent(agent.id, { callable })} />
      </Field>
      <Field label="Its sessions can propose" text="Memories and changes to its skills, while they work. Nothing is used until you accept it.">
        <Toggle label="Its sessions can propose" isOn={agent.proposes} onSave={(proposes) => void changeAgent(agent.id, { proposes })} />
      </Field>
    </Group>
  );
}
