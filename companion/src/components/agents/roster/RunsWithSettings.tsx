// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Account and model: the CLI, the account, the model and the effort of an agent.

import { useQuery } from '@tanstack/react-query';
import { Pressable, StyleSheet, Text } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { AGENT_CLI_LABELS } from '@/agents/model';
import { useAgentAccounts } from '@/agents/roster/useAgentAccounts';
import { Chips, Hint, Label, SelectRow } from '@/components/form';
import { Section } from '@/components/project/Section';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { AGENT_CLIS, type AgentDraft, type AgentProfile } from '@axiboard/shared/agent-profile';
import { BILLING_WORDS, CLAUDE_MODEL_ALIASES, CLI_TEXT, MODEL_HINTS, SETTINGS_WORDS } from '@axiboard/shared/agents-roster-settings';
import { CLAUDE_EFFORTS, CODEX_EFFORTS } from '@axiboard/shared/session-config';
import { TextSetting } from './TextSetting';

type Props = { agent: AgentProfile; busy: boolean; save: (change: AgentDraft) => void };

export function RunsWithSettings(props: Props) {
  const { agent } = props;
  return (
    <Section title="Account and model">
      <CliPicker {...props} />
      <Account {...props} />
      <Model key={`model:${agent.cli}`} {...props} />
      <Effort key={`effort:${agent.cli}`} {...props} />
    </Section>
  );
}

function CliPicker({ agent, busy, save }: Props) {
  return (
    <>
      <Label>Runs with</Label>
      <Hint>{SETTINGS_WORDS.runsWith}</Hint>
      {AGENT_CLIS.map((cli) => {
        const on = agent.cli === cli;
        return (
          <Pressable key={cli} onPress={() => !on && save({ cli })} disabled={busy} style={[styles.cli, on && styles.cliOn]} accessibilityRole="radio" accessibilityState={{ selected: on, disabled: busy }}>
            <Text style={styles.cliName}>{AGENT_CLI_LABELS[cli]}</Text>
            <Hint>{CLI_TEXT[cli]}</Hint>
          </Pressable>
        );
      })}
    </>
  );
}

/** How a session with these choices would be paid, asked of the computer with no folder; nothing until it answers. */
function Billing({ agent }: { agent: AgentProfile }) {
  const check = useAgentRead('check-agent-start', [{ profileId: agent.id, projectId: null, projectPath: '' }]).data;
  return check ? <Hint>{BILLING_WORDS[check.billing]}</Hint> : null;
}

function Account({ agent, busy, save }: Props) {
  const accounts = useAgentAccounts();
  if (agent.cli !== 'claude') {
    return (
      <>
        <Label>Account</Label>
        <Text style={styles.login}>{AGENT_CLI_LABELS[agent.cli]} login</Text>
        <Hint>{agent.cli === 'codex' ? SETTINGS_WORDS.accountCodex : SETTINGS_WORDS.accountOpenCode}</Hint>
        <Billing agent={agent} />
      </>
    );
  }
  const saved = agent.claudeConfigDir;
  const choices = [{ key: '', label: 'Automatic' }, ...accounts.map((account) => ({ key: account.id, label: account.label }))];
  // A folder forgotten since stays in the list, so that it is not shown as Automatic.
  if (saved && !choices.some((choice) => choice.key === saved)) choices.push({ key: saved, label: `${saved} (not known)` });
  return (
    <>
      <Label>Account</Label>
      <Hint>{SETTINGS_WORDS.account}</Hint>
      <SelectRow title="Account" loading={busy} choices={choices} selected={saved} onSelect={(key) => key !== saved && save({ claudeConfigDir: key })} />
      <Billing agent={agent} />
    </>
  );
}

/** The models offered for the CLI: Codex says its own; none for OpenCode. */
function useModels(cli: AgentProfile['cli']): readonly string[] {
  const online = useConnection((s) => s.status.state === 'online');
  const known = useCapability('get-codex-models');
  const { data } = useQuery({ queryKey: ['codex-models'], queryFn: () => request('get-codex-models'), enabled: online && known && cli === 'codex' });
  if (cli === 'claude') return CLAUDE_MODEL_ALIASES;
  return cli === 'codex' && Array.isArray(data) ? (data as { slug: string }[]).map((model) => model.slug) : [];
}

function Model({ agent, busy, save }: Props) {
  const models = useModels(agent.cli);
  return (
    <>
      <Label>Model</Label>
      <Hint>{MODEL_HINTS[agent.cli]}</Hint>
      <TextSetting profileId={agent.id} label="Model" value={agent.model} placeholder="default" maxLength={200} draftOf={(model) => ({ model })} />
      {models.length ? <Chips items={models.map((model) => ({ key: model, label: model }))} selected={agent.model} onSelect={(model) => !busy && model !== agent.model && save({ model })} /> : null}
    </>
  );
}

function Effort({ agent, busy, save }: Props) {
  if (agent.cli === 'opencode') {
    return (
      <>
        <Label>Effort</Label>
        <Hint>{SETTINGS_WORDS.effortOpenCode}</Hint>
        <TextSetting profileId={agent.id} label="Effort" value={agent.effort} placeholder="default" maxLength={60} draftOf={(effort) => ({ effort })} />
      </>
    );
  }
  const efforts = agent.cli === 'claude' ? CLAUDE_EFFORTS : CODEX_EFFORTS;
  const choices = efforts.map(({ value, label }) => ({ key: String(value), label }));
  return (
    <>
      <Label>Effort</Label>
      <SelectRow title="Effort" loading={busy} choices={choices} selected={agent.effort} onSelect={(effort) => effort !== agent.effort && save({ effort })} />
    </>
  );
}

const styles = StyleSheet.create({
  cli: { minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginTop: spacing.xs },
  cliOn: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.15)' },
  cliName: { color: colors.text, fontSize: 15 },
  login: { color: colors.text, fontSize: 15 },
});
