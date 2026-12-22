// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Under every screen while a session waits for a yes or no: how many questions
// there are, and the way to them. The answer is on their screen only, with all
// each one is about.
import { router, usePathname, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useConfirmations } from '@/confirmations/queries';
import { colors, spacing } from '@/theme';

/** How many questions to tell of here; none on their own screen. */
export function useAsking(): number {
  const count = useConfirmations().length;
  return usePathname() === '/confirmations' ? 0 : count;
}

export function ConfirmationBar({ count, atBottom }: { count: number; atBottom: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <Pressable
      onPress={() => router.push('/confirmations' as Href)}
      style={[styles.bar, { paddingBottom: (atBottom ? insets.bottom : 0) + spacing.md }]}
      accessibilityRole="button"
    >
      <Text style={styles.text}>{count === 1 ? 'A session waits for your answer' : `${count} questions wait for your answer`}</Text>
      <Text style={styles.open}>Show</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.md,
    backgroundColor: colors.raised, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.attention,
  },
  text: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
  open: { color: colors.accent, fontSize: 15, fontWeight: '600' },
});
