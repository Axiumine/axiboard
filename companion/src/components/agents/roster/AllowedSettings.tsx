// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What it may do: permissions, the parts of Axiboard its sessions use, and what other sessions may do with it.

import { StyleSheet, Text } from 'react-native';

import { Hint, Label, SelectRow, SwitchRow } from '@/components/form';
import { Section } from '@/components/project/Section';
import { colors } from '@/theme';
import type { AgentDraft, AgentProfile } from '@axiboard/shared/agent-profile';
import { PERMISSIONS, permissionValue, SETTINGS_WORDS, withPermission, type Permission } from '@axiboard/shared/agents-roster-settings';
import { fieldsFor } from '@axiboard/shared/session-config';
import { ToolSettings } from './ToolSettings';

type Props = { agent: AgentProfile; busy: boolean; save: (change: AgentDraft) => void };

/** The values that let a session do anything without asking. */
const LOOSE: readonly unknown[] = ['bypassPermissions', 'danger-full-access', true];

/** What the desktop's own forms say of the value picked. */
function aboutPick(cli: AgentProfile['cli'], { key }: Permission, value: unknown): string | undefined {
  const field = fieldsFor(cli).find((one) => one.key === key);
  return field?.choices?.find((choice) => choice.value === value)?.desc ?? (value === true ? field?.description : undefined);
}

function PermissionField({ agent, permission, busy, save }: Props & { permission: Permission }) {
  const value = agent.permissions[permission.key];
  const choices = [{ key: '', label: SETTINGS_WORDS.asFolder }, ...permission.choices.map((choice) => ({ key: permissionValue(choice.value), label: choice.label }))];
  const about = aboutPick(agent.cli, permission, value);
  return (
    <>
      <Label>{permission.label}</Label>
      <Hint>{SETTINGS_WORDS.permission}</Hint>
      <SelectRow title={permission.label} loading={busy} choices={choices} selected={permissionValue(value)} onSelect={(picked) => picked !== permissionValue(value) && save({ permissions: withPermission(agent.permissions, permission, picked) })} />
      {about ? <Text style={LOOSE.includes(value) ? styles.warn : styles.about}>{about}</Text> : null}
    </>
  );
}

export function AllowedSettings(props: Props) {
  const { agent, busy, save } = props;
  return (
    <Section title="What it may do">
      {PERMISSIONS[agent.cli].map((permission) => (
        <PermissionField key={permission.key} {...props} permission={permission} />
      ))}
      <ToolSettings agent={agent} busy={busy} save={save} />
      <SwitchRow label="Other sessions can ask it" help={SETTINGS_WORDS.callable} value={agent.callable} disabled={busy} onChange={(callable) => save({ callable })} />
      <SwitchRow label="Its sessions can propose" help={SETTINGS_WORDS.proposes} value={agent.proposes} disabled={busy} onChange={(proposes) => save({ proposes })} />
    </Section>
  );
}

const styles = StyleSheet.create({
  about: { color: colors.textFaint, fontSize: 12 },
  warn: { color: colors.attention, fontSize: 13 },
});
