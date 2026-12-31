// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { BILLING_LABELS } from '@/agents/model';
import type { NewAgent } from '@/agents/useNewAgent';
import { RunsWith } from '@/components/agents/actions/RunsWith';
import { AgentBadge } from '@/components/agents/AgentBadge';
import { colors, spacing } from '@/theme';

/** The "Agent" field of New session: None or one of the computer's agents, what the check says of it, and Read only. */
export function AgentField({ state }: { state: NewAgent }) {
  const { agents, agent, gone, failed, choose } = state;
  if (!agents.length && !gone && !failed) return null;
  return (
    <>
      <Text style={styles.label}>Agent</Text>
      <AgentChips agents={agents} selected={agent?.id ?? null} onPick={choose} />
      {gone ? <Text style={styles.warn}>That agent cannot be used any more. Choose another one.</Text> : null}
      {agent ? <AgentChecks state={state} /> : failed ? <Text style={styles.stop}>{failed}</Text> : null}
    </>
  );
}

/** None, or one of the agents. */
export function AgentChips({ agents, selected, onPick }: { agents: NewAgent['agents']; selected: string | null; onPick: (id: string | null) => void }) {
  const chips = [{ id: null, name: 'None', icon: null, color: '' }, ...agents.map((a) => ({ id: a.id as string | null, name: a.name, icon: a.icon as string | null, color: a.color }))];
  return (
    <View style={styles.chips}>
      {chips.map((chip) => {
        const on = selected === chip.id;
        return (
          <Pressable key={String(chip.id)} onPress={() => onPick(chip.id)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
            {chip.icon ? <AgentBadge icon={chip.icon} color={chip.color} size={18} /> : null}
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{chip.name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function AgentChecks({ state }: { state: NewAgent }) {
  const { check, checking, failed, readOnly, setReadOnly } = state;
  const result = check && !('error' in check) ? check : null;
  const error = check && 'error' in check ? check.error : failed;
  const billing = result ? BILLING_LABELS[result.billing] : null;
  return (
    <>
      {state.runs.on ? null : <Text style={styles.note}>Model, effort and permissions come from the agent and the folder.</Text>}
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Read only</Text>
        <Switch value={readOnly} onValueChange={setReadOnly} trackColor={{ true: colors.accent }} accessibilityLabel="Read only" />
      </View>
      {state.runs.on ? <FormOfStart state={state} /> : null}
      {checking ? <Text style={styles.note}>Checking before the start…</Text> : null}
      {error ? <Text style={styles.stop}>{error}</Text> : null}
      {result?.problems.map((problem) => (
        <Text key={problem.code} style={problem.level === 'stop' ? styles.stop : styles.warn}>
          {problem.text}
        </Text>
      ))}
      {[...(billing ? [billing] : []), ...(result?.notes ?? [])].map((note) => (
        <Text key={note} style={styles.note}>
          {note}
        </Text>
      ))}
    </>
  );
}

/** "Runs with" of New session. A worktree already is a checkout of its own: no other one is offered on top of it. */
function FormOfStart({ state }: { state: NewAgent }) {
  const { worktree } = useLocalSearchParams<{ worktree?: string }>();
  return <RunsWith state={state.runs} readOnly={state.readOnly} without={worktree && worktree === state.projectPath ? ['worktree', 'worktreeName'] : []} />;
}

const styles = StyleSheet.create({
  label: { color: colors.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, marginTop: spacing.sm },
  chips: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: 'rgba(128,136,255,0.18)', borderColor: colors.accent },
  chipText: { color: colors.textDim, fontSize: 14 },
  chipTextOn: { color: colors.text },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchLabel: { color: colors.text, fontSize: 15 },
  note: { color: colors.textFaint, fontSize: 12 },
  warn: { color: colors.attention, fontSize: 13 },
  stop: { color: colors.danger, fontSize: 13 },
});
