// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the pages of this area share: the scrolling page, what it says while it has nothing to show, and a card.
import type { ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErrorText, formStyles } from '@/components/form';
import { colors, spacing } from '@/theme';

export function Page({ children }: { children: ReactNode }) {
  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function Message({ text }: { text: string }) {
  return (
    <View style={formStyles.center}>
      <Text style={formStyles.empty}>{text}</Text>
    </View>
  );
}

type Read = { error: Error | null; supported: boolean; online: boolean };

/** What stands in for a read that has not answered: offline, an older computer, its refusal, or the wait. */
export function Waiting({ read, what = 'Reading…' }: { read: Read; what?: string }) {
  if (read.error) return <ErrorText>{read.error.message}</ErrorText>;
  if (!read.online) return <Text style={styles.note}>The computer is not connected.</Text>;
  if (!read.supported) return <Text style={styles.note}>Update Axiboard on the computer to use this.</Text>;
  return (
    <View style={styles.wait}>
      <ActivityIndicator color={colors.accent} />
      <Text style={styles.note}>{what}</Text>
    </View>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export const styles = StyleSheet.create({
  card: { gap: spacing.xs, padding: spacing.md, borderRadius: 10, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, marginTop: spacing.sm },
  wait: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  note: { color: colors.textFaint, fontSize: 13, lineHeight: 18 },
  text: { color: colors.text, fontSize: 14, lineHeight: 20 },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  warn: { color: colors.attention, fontSize: 13, lineHeight: 18 },
  danger: { color: colors.danger, fontSize: 13, lineHeight: 18 },
  mono: { color: colors.textDim, fontFamily: 'Menlo', fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
});
