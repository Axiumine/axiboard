// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { request } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { FIRST } from '@axiboard/shared/schedule-templates';
import type { ScheduleCheckAnswer, ScheduleCondition } from '@axiboard/shared/remote/dto';

const SIGNALS = [
  { key: 'commits', label: 'New commits', help: 'On any branch, on the computer or on the remote' },
  { key: 'checks', label: 'Failed checks', help: 'On GitHub or GitLab' },
  { key: 'pulls', label: 'Updated pull or merge requests', help: 'On GitHub or GitLab' },
] as const;

const NOTHING_TICKED = 'Tick what to wait for, or choose Every time.';

const isEmpty = (c: ScheduleCondition) => !c.commits && !c.checks && !c.pulls && !c.command?.trim();

type Saved = { patch: { condition: ScheduleCondition | null }; error?: undefined } | { patch?: undefined; error: string };

/** What the form holds of the condition of a repeating task. */
export function useCondition(saved: ScheduleCondition | null | undefined) {
  const [changed, setChanged] = useState(!!saved);
  const [condition, setCondition] = useState<ScheduleCondition>(saved ?? FIRST);
  return {
    changed,
    condition,
    setChanged,
    set: (patch: Partial<ScheduleCondition>) => setCondition((before) => ({ ...before, ...patch })),
    put: (next: boolean, wanted: ScheduleCondition) => {
      setChanged(next);
      setCondition(wanted);
    },
    forSave: (): Saved => {
      if (!changed) return { patch: { condition: null } };
      if (isEmpty(condition)) return { error: NOTHING_TICKED };
      return { patch: { condition: { ...condition, command: condition.command?.trim() || null } } };
    },
    /** The command in full, before the computer is told to run it. */
    confirm: (command: string, label: string, onYes: () => void) =>
      Alert.alert('Run this command on the computer?', `${command}\n\nIt runs on the computer, in the task's folder, without asking.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: label, onPress: onYes },
      ]),
  };
}

/** "Run": every time, or only when something changed, what to wait for, and Test check. */
export function ConditionFields({
  state,
  place,
  off,
}: {
  state: ReturnType<typeof useCondition>;
  /** Where the task of the form would run, and which one it is. */
  place: Record<string, unknown>;
  off?: boolean;
}) {
  const [result, setResult] = useState('');
  const { changed, condition } = state;
  const check = () => {
    const wanted = state.forSave();
    if (!wanted.patch?.condition) return setResult(NOTHING_TICKED);
    const value = wanted.patch.condition;
    const run = async () => {
      setResult('Checking…');
      try {
        const answer = await request<ScheduleCheckAnswer>('test-schedule-check', [{ ...place, condition: value }], { timeoutMs: 90_000 });
        setResult(answer.error ?? (answer.lines ?? []).join('\n'));
      } catch (err: any) {
        setResult(err.message);
      }
    };
    if (value.command)
      state.confirm(value.command, 'Run', () => {
        run();
      });
    else run();
  };
  return (
    <View style={styles.block}>
      <Text style={styles.label}>Run</Text>
      {off ? <Text style={styles.hint}>Conditions are off in Settings › Features, so a task with one does not start.</Text> : null}
      <View style={styles.chips}>
        {[
          { value: false, label: 'Every time' },
          { value: true, label: 'Only when something changed' },
        ].map((c) => (
          <Pressable
            key={c.label}
            onPress={() => {
              setResult('');
              state.setChanged(c.value);
            }}
            style={[styles.chip, changed === c.value && styles.chipOn]}
            accessibilityRole="button"
            accessibilityState={{ selected: changed === c.value }}
          >
            <Text style={[styles.chipText, changed === c.value && styles.chipTextOn]}>{c.label}</Text>
          </Pressable>
        ))}
      </View>
      {changed ? (
        <>
          <Text style={styles.hint}>At each of those times it checks first, and starts only if one of these is new since its last run. Starts at most 8 times a day.</Text>
          {SIGNALS.map((signal) => (
            <View key={signal.key} style={styles.row}>
              <View style={styles.flex}>
                <Text style={styles.text}>{signal.label}</Text>
                <Text style={styles.hint}>{signal.help}</Text>
              </View>
              <Switch
                value={condition[signal.key]}
                onValueChange={(on) => {
                  setResult('');
                  state.set({ [signal.key]: on });
                }}
                trackColor={{ true: colors.accent }}
              />
            </View>
          ))}
          <Text style={styles.label}>Command</Text>
          <VoiceInput
            value={condition.command ?? ''}
            onChangeText={(command) => {
              setResult('');
              state.set({ command });
            }}
            placeholder="e.g. curl -s https://example.com/version"
            placeholderTextColor={colors.textFaint}
            style={styles.input}
            autoCapitalize="none"
            autoCorrect={false}
            multiline
          />
          <Text style={styles.hint}>Starts the task when what this command prints changes. It runs on the computer, in the folder of the task, without asking.</Text>
          <FactoryButton label="Test check" onPress={check} />
          {result ? <Text style={styles.text}>{result}</Text> : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  label: { color: colors.textDim, fontSize: 13, fontWeight: '600', marginTop: spacing.md },
  hint: { color: colors.textFaint, fontSize: 12 },
  text: { color: colors.text, fontSize: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.15)' },
  chipText: { color: colors.textDim, fontSize: 13 },
  chipTextOn: { color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0 },
  input: { color: colors.text, backgroundColor: colors.surface, borderRadius: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 15, fontFamily: 'monospace' },
});
