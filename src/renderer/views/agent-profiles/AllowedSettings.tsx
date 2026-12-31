// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What it may do: permissions, the parts of Axiboard its sessions use, and what other sessions may do with it.
import type { ReactElement } from 'react';
import { PERMISSIONS, permissionValue, SETTINGS_WORDS, withPermission, type Permission } from '../../../../shared/src/agents-roster-settings';
import { type AgentProfile } from '../../../../shared/src/agent-profile';
import { changeAgent } from './agent-changes';
import { Field, Group, SelectSetting, Toggle, type Option } from './settings-fields';
import { ToolSettings } from './ToolSettings';

export { PERMISSIONS };

function PermissionField({ agent, permission }: Readonly<{ agent: AgentProfile; permission: Permission }>): ReactElement {
  const value = agent.permissions[permission.key];
  const options: Option[] = [{ value: '', label: SETTINGS_WORDS.asFolder }, ...permission.choices.map((choice) => ({ value: permissionValue(choice.value), label: choice.label }))];
  return (
    <Field label={permission.label} text={SETTINGS_WORDS.permission}>
      <SelectSetting label={permission.label} value={permissionValue(value)} options={options} onSave={(picked) => void changeAgent(agent.id, { permissions: withPermission(agent.permissions, permission, picked) })} />
    </Field>
  );
}

export function AllowedSettings({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  return (
    <Group title="What it may do">
      {PERMISSIONS[agent.cli].map((permission) => (
        <PermissionField key={permission.key} agent={agent} permission={permission} />
      ))}
      <ToolSettings agent={agent} />
      <Field label="Other sessions can ask it" text={SETTINGS_WORDS.callable}>
        <Toggle label="Other sessions can ask it" isOn={agent.callable} onSave={(callable) => void changeAgent(agent.id, { callable })} />
      </Field>
      <Field label="Its sessions can propose" text={SETTINGS_WORDS.proposes}>
        <Toggle label="Its sessions can propose" isOn={agent.proposes} onSave={(proposes) => void changeAgent(agent.id, { proposes })} />
      </Field>
    </Group>
  );
}
