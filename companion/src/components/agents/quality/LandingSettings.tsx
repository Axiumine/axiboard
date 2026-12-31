// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reviews a project asks before a change lands: one for every change, and one by path, as a CODEOWNERS file does
// with people. Saved as they are changed.
import { useIsFetching } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { agentKey, useAgentRead, useAgentSend } from '@/agents/api';
import { useReadOnArrival } from '@/agents/quality/useReadOnArrival';
import { useStartableAgents } from '@/agents/quality/useStartableAgents';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Field, Label, SelectRow } from '@/components/form';
import { Section } from '@/components/project/Section';
import { useConnection } from '@/store/connection';
import { spacing } from '@/theme';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { unavailableChoice } from '@axiboard/shared/agents-actions-start';
import { LANDING_HELP, LANDING_TITLE } from '@axiboard/shared/agents-quality-words';
import type { AgentLandingRule } from '@axiboard/shared/remote/dto-agents-review';
import { styles } from './parts';

/** The computer's limits. */
const PATTERN_MAX = 300;

type Agents = ReturnType<typeof useStartableAgents>;

/** The agents to choose from; a saved one that cannot start stays listed, or the row would show nobody. */
function choicesOf({ rows, startable }: Agents, saved: string, none: string) {
  const gone = unavailableChoice(rows, saved);
  return [{ key: '', label: none }, ...(gone ? [{ key: gone.id, label: gone.label }] : []), ...startable.map((one) => ({ key: one.id, label: one.name }))];
}

const nameOf = (rows: readonly AgentProfileRow[], id: string): string => unavailableChoice(rows, id)?.label ?? rows.find((agent) => agent.id === id)?.name ?? 'an agent that is gone';

type Save = (next: AgentLandingRule[]) => Promise<boolean>;

function PathRules({ agents, rules, save, disabled }: { agents: Agents; rules: AgentLandingRule[]; save: Save; disabled: boolean }) {
  const [pattern, setPattern] = useState('');
  const add = async (profileId: string) => {
    if (!profileId || !pattern.trim() || disabled) return;
    // Kept in the field when the computer refuses it.
    if (await save([...rules, { pattern: pattern.trim(), profileId }])) setPattern('');
  };
  return (
    <>
      {rules
        .filter((rule) => rule.pattern)
        .map((rule) => (
          <View key={`${rule.pattern}\0${rule.profileId}`} style={local.rule}>
            <Text style={[styles.text, local.flex]}>
              <Text style={styles.mono}>{rule.pattern}</Text> › {nameOf(agents.rows, rule.profileId)}
            </Text>
            <FactoryButton label="Remove" accessibilityLabel={`Remove the rule of ${rule.pattern}`} disabled={disabled} onPress={() => void save(rules.filter((one) => one !== rule))} />
          </View>
        ))}
      <Label>Paths, as a glob</Label>
      <Field value={pattern} onChangeText={setPattern} placeholder="src/api/** (paths)" maxLength={PATTERN_MAX} accessibilityLabel="Paths, as a glob" mono />
      <SelectRow title="Reviewer of these paths" choices={choicesOf({ ...agents, rows: [] }, '', 'Add a reviewer…')} selected="" placeholder="Add a reviewer…" onSelect={(id) => void add(id)} />
      {pattern.trim() ? null : <Text style={styles.note}>Write the paths first, then choose their reviewer.</Text>}
    </>
  );
}

export function LandingSettings({ projectId }: { projectId: string }) {
  const agents = useStartableAgents();
  const settings = useAgentRead('get-agent-landing-settings', [projectId]);
  const { busy, send } = useAgentSend();
  const online = useConnection((s) => s.status.state === 'online');
  useReadOnArrival(settings, projectId);
  // A save sends every rule: none is made from a list that is being read again, or could not be.
  const reading = useIsFetching({ queryKey: agentKey('get-agent-landing-settings', [projectId]) }) > 0;
  const rules = settings.data?.rules;
  if (!settings.supported && online) return null;
  if (!rules || !agents.data || (!agents.rows.length && !rules.length)) return null;
  const disabled = busy || reading || !online || !!settings.error;
  const save: Save = async (next) => !disabled && !!(await send('set-agent-landing-rules', [projectId, next]));
  const always = rules.find((rule) => !rule.pattern)?.profileId ?? '';
  const setAlways = (profileId: string) => {
    if (profileId !== always) void save([...rules.filter((rule) => rule.pattern), ...(profileId ? [{ pattern: '', profileId }] : [])]);
  };
  return (
    <Section title={LANDING_TITLE}>
      <Text style={styles.note}>{LANDING_HELP}</Text>
      <Label>Reviewer of every change</Label>
      <SelectRow title="Reviewer of every change" choices={choicesOf(agents, always, 'Nobody')} selected={always} loading={busy || reading} onSelect={setAlways} />
      <ErrorText>{settings.error?.message}</ErrorText>
      <PathRules agents={agents} rules={rules} save={save} disabled={disabled} />
    </Section>
  );
}

const local = StyleSheet.create({
  rule: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  flex: { flex: 1 },
});
