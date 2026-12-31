// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The latest run of an agent's trials: how it ended, each case with its checks, and the decision.

import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAgentSend } from '@/agents/api';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { colors } from '@/theme';
import { passedOf, trialScore, type TrialResult, type TrialRun } from '@axiboard/shared/agent-trials';
import { RUN_STATES } from '@axiboard/shared/agents-away-trials';
import { styles } from './parts';

function CaseResult({ results }: { results: readonly TrialResult[] }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.row}>
      <Pressable onPress={() => setOpen(!open)} style={styles.row} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={styles.strong}>
          <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textFaint} /> {results[0]?.caseName}
        </Text>
        {results.map((result) => (
          <Text key={result.version} style={result.pass ? styles.note : styles.warn}>
            {result.version}: {result.pass ? 'passed' : 'failed'}
          </Text>
        ))}
      </Pressable>
      {open
        ? results.flatMap((result) =>
            result.checks.map((check) => (
              <View key={`${result.version}:${check.text}`}>
                <Text style={styles.text}>
                  {result.version} · {check.pass ? 'passed' : 'failed'} · {check.text}
                </Text>
                <Text style={styles.mono} selectable>
                  {check.detail}
                </Text>
              </View>
            )),
          )
        : null}
    </View>
  );
}

function Decision({ agentId, last, online }: { agentId: string; last: TrialRun; online: boolean }) {
  const { busy, send } = useAgentSend();
  if (last.decided) return <Text style={styles.note}>{last.decided === 'adopted' ? 'Adopted.' : 'Discarded.'}</Text>;
  if (last.state !== 'done') return null;
  const decide = (adopt: boolean) => void send('decide-agent-trials', [agentId, adopt]);
  return (
    <View style={styles.buttons}>
      <FactoryButton label={`Adopt ${last.labels[1]}`} disabled={busy || !online} onPress={() => decide(true)} />
      <FactoryButton label={`Discard it, keep ${last.labels[0]}`} disabled={busy || !online} onPress={() => decide(false)} />
    </View>
  );
}

export function TrialLastRun({ agentId, last, online }: { agentId: string; last: TrialRun; online: boolean }) {
  const cases = [...new Set(last.results.map((result) => result.caseId))];
  const progress = last.state === 'running' ? ` · ${last.done} of ${last.total} sessions` : '';
  const score = last.state === 'done' ? ` · ${trialScore(last)} (${last.labels[0]} passed ${passedOf(last.results, 'before')}, ${last.labels[1]} passed ${passedOf(last.results, 'after')})` : '';
  return (
    <>
      <Text style={styles.text} accessibilityLiveRegion="polite">
        {RUN_STATES[last.state]}
        {progress}
        {score}
      </Text>
      {last.error ? <Text style={styles.warn}>{last.error}</Text> : null}
      {cases.map((id) => (
        <CaseResult key={id} results={last.results.filter((result) => result.caseId === id)} />
      ))}
      <Decision agentId={agentId} last={last} online={online} />
    </>
  );
}
