// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Shortcuts: the commands of the computer with their keys, by group, as its own Settings show them. A phone
// chooses the keys from lists, Axiboard Remote records them.
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { ShortcutField } from '@/components/agents/actions/ShortcutField';
import { ErrorText, Hint, Label } from '@/components/form';
import { Section } from '@/components/project/Section';
import { SettingRow, SettingsScroll } from '@/components/settings/found';
import { changeShortcut, resetShortcuts, useComputerShortcuts } from '@/keys/queries';
import { ALL_SHORTCUTS, shortcutRow } from '@/settings/rows';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { COMMANDS, GROUPS, firstKeys, holderOf, keysFor, takingKeys, type CommandId } from '@axiboard/shared/agents-actions-commands';
import { refusal } from '@axiboard/shared/agents-actions-keys';
import type { DeviceShortcutChange, DeviceShortcuts } from '@axiboard/shared/remote/dto-computer';

type Command = (typeof COMMANDS)[number];

function ask(why: string, use: () => void): void {
  Alert.alert('Use these keys here?', why, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Use here', onPress: use },
  ]);
}

/** Changing a command's keys: what is asked first, and why they were not taken. */
function useChange(id: CommandId, { isMac, changes }: DeviceShortcuts) {
  const [error, setError] = useState('');
  const save = async (change: DeviceShortcutChange): Promise<void> => {
    const saved = await changeShortcut(id, change);
    setError('error' in saved ? saved.error : '');
    // Another device was quicker, or the first keys are another command's now.
    if ('usedBy' in saved) ask(takingKeys(change.keys ?? String(firstKeys(id, isMac)), saved.usedBy, isMac), () => void save({ ...change, take: true }));
  };
  const problemOf = (keys: string): string | null => (keys === firstKeys(id, isMac) ? null : refusal(keys, isMac));
  const pick = (keys: string): void => {
    const problem = keys ? problemOf(keys) : null;
    setError(problem ?? '');
    if (problem || keys === keysFor(id, changes, isMac)) return;
    const why = keys ? takingKeys(keys, holderOf(keys, changes, isMac), isMac) : '';
    if (why) ask(why, () => void save({ keys, take: true }));
    else void save({ keys: keys || null });
  };
  return { error, pick, problemOf, putBack: () => void save({ isFirst: true }) };
}

function ShortcutRow({ command, shortcuts }: { command: Command; shortcuts: DeviceShortcuts }) {
  const { isMac, changes } = shortcuts;
  const { error, pick, problemOf, putBack } = useChange(command.id, shortcuts);
  const keys = keysFor(command.id, changes, isMac);
  const row = shortcutRow(command);
  return (
    <SettingRow id={row.id}>
      <Label>{row.title}</Label>
      {row.description ? <Hint>{row.description}</Hint> : null}
      <ShortcutField keys={keys ?? ''} onChange={pick} isMac={isMac} problemOf={problemOf} />
      {keys === firstKeys(command.id, isMac) ? null : (
        <Pressable onPress={putBack} style={styles.button} accessibilityRole="button" accessibilityLabel={`Reset the shortcut of ${command.label}`}>
          <Text style={styles.link}>Reset</Text>
        </Pressable>
      )}
      <ErrorText>{error}</ErrorText>
    </SettingRow>
  );
}

function AllShortcuts({ isChanged }: { isChanged: boolean }) {
  const [error, setError] = useState('');
  const reset = () =>
    Alert.alert('Reset all shortcuts?', 'Every command goes back to the keys it started with, or to none.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: () => void resetShortcuts().then(setError) },
    ]);
  return (
    <Section title={ALL_SHORTCUTS.title}>
      <Hint>{ALL_SHORTCUTS.description}</Hint>
      <Pressable onPress={reset} disabled={!isChanged} style={[styles.button, !isChanged && styles.off]} accessibilityRole="button" accessibilityState={{ disabled: !isChanged }}>
        <Text style={styles.link}>Reset all shortcuts</Text>
      </Pressable>
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}

function Waiting({ problem }: { problem: string | undefined }) {
  const online = useConnection((s) => s.status.state === 'online');
  return <View style={styles.center}>{online && !problem ? <ActivityIndicator color={colors.accent} /> : <Text style={styles.message}>{problem ?? 'Not connected to the computer.'}</Text>}</View>;
}

export function ShortcutsTab() {
  const { data, error } = useComputerShortcuts();
  if (!data) return <Waiting problem={error?.message} />;
  return (
    <SettingsScroll style={styles.screen} contentContainerStyle={styles.content}>
      {GROUPS.map((group) => (
        <Section key={group} title={group}>
          {COMMANDS.filter((command) => command.group === group).map((command) => (
            <ShortcutRow key={command.id} command={command} shortcuts={data} />
          ))}
        </Section>
      ))}
      <AllShortcuts isChanged={Object.keys(data.changes).length > 0} />
    </SettingsScroll>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingBottom: 48 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, backgroundColor: colors.background },
  message: { color: colors.textFaint, fontSize: 13, textAlign: 'center' },
  button: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
  off: { opacity: 0.5 },
  link: { color: colors.accent, fontSize: 15 },
});
