// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the screens of this area share: the lines under a read that is not there, and a time typed in a box.

import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useBlurSave, type Saved } from '@/agents/away/useBlurSave';
import { Field } from '@/components/form';
import { colors, spacing } from '@/theme';

type Read = { data: unknown; error: Error | null; online: boolean };

/** Loading, the computer's refusal or "not connected"; nothing once the data is there and the computer is. */
export function ReadState({ read }: { read: Read }) {
  if (read.error) return <Text style={styles.error}>{read.error.message}</Text>;
  if (!read.online) return <Text style={styles.note}>The computer is not connected.</Text>;
  return read.data === undefined ? <ActivityIndicator color={colors.accent} style={styles.wait} /> : null;
}

export function TimeField({ label, value, onSave }: { label: string; value: string; onSave: (value: string) => Saved }) {
  const { text, setText, commit } = useBlurSave(value, onSave);
  return (
    <View style={styles.time}>
      <Field value={text} onChangeText={setText} onBlur={commit} onSubmitEditing={commit} placeholder="HH:MM" keyboardType="numbers-and-punctuation" maxLength={5} accessibilityLabel={label} style={styles.box} />
    </View>
  );
}

export const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const BAD_TIME = 'Write a time as 22:00.';

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  note: { color: colors.textFaint, fontSize: 13, lineHeight: 18, paddingVertical: spacing.xs },
  text: { color: colors.text, fontSize: 14, lineHeight: 20 },
  strong: { color: colors.text, fontSize: 15, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18, padding: spacing.lg },
  warn: { color: colors.attention, fontSize: 13, lineHeight: 18 },
  wait: { margin: spacing.lg },
  end: { paddingBottom: 48 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  row: { minHeight: 44, justifyContent: 'center', paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  mono: { fontFamily: 'monospace', fontSize: 12, color: colors.textDim },
  time: { width: 96 },
  box: { minHeight: 44 },
});
