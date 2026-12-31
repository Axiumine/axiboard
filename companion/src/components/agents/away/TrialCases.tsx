// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cases of an agent: five at most.

import { Alert, Text, View } from 'react-native';

import { useAgentSend } from '@/agents/api';
import { openCase } from '@/agents/away/case-store';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { Section } from '@/components/project/Section';
import { TRIAL_CASES_MAX, type TrialCase } from '@axiboard/shared/agent-trials';
import { BLANK_CASE, caseSummary, TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import { styles } from './parts';

function CaseLine({ agentId, one, online }: { agentId: string; one: TrialCase; online: boolean }) {
  const { busy, send } = useAgentSend();
  const remove = () =>
    Alert.alert(`Delete the case “${one.name}”?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void send('remove-agent-trial', [one.id]) },
    ]);
  return (
    <View style={styles.row}>
      <Text style={styles.strong}>{one.name}</Text>
      <Text style={styles.note}>{caseSummary(one)}</Text>
      <View style={styles.buttons}>
        <FactoryButton label="Edit" accessibilityLabel={`Edit ${one.name}`} onPress={() => openCase(agentId, one, one)} />
        <FactoryButton label="Delete" accessibilityLabel={`Delete ${one.name}`} danger disabled={busy || !online} onPress={remove} />
      </View>
    </View>
  );
}

export function TrialCases({ agentId, cases, online }: { agentId: string; cases: readonly TrialCase[]; online: boolean }) {
  return (
    <Section title={TRIAL_WORDS.cases}>
      <Text style={styles.note}>
        {cases.length} of {TRIAL_CASES_MAX}
      </Text>
      {cases.length ? null : <Text style={styles.note}>{TRIAL_WORDS.noCases}</Text>}
      {cases.map((one) => (
        <CaseLine key={one.id} agentId={agentId} one={one} online={online} />
      ))}
      {cases.length < TRIAL_CASES_MAX ? (
        <View style={styles.buttons}>
          <FactoryButton label="New case" onPress={() => openCase(agentId, BLANK_CASE, BLANK_CASE)} />
        </View>
      ) : null}
    </Section>
  );
}
