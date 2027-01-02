// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Under every screen while a plan of the voice is open or somebody thinks one
// through: what there is, and the way to it.
import { router, usePathname, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, spacing } from '@/theme';
import { useHasPlan } from '@/voice/plan';
import { useVoice } from '@/voice/queries';
import { barText } from '@/voice/words';

/** What to tell of the voice here; null for nothing, and on its own screen. */
export function useVoiceBar(): string | null {
  const text = barText(useVoice()?.board ?? null, useHasPlan());
  return usePathname() === '/voice' ? null : text;
}

export function VoiceBar({ text, atBottom }: { text: string; atBottom: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <Pressable onPress={() => router.push('/voice' as Href)} style={[styles.bar, { paddingBottom: (atBottom ? insets.bottom : 0) + spacing.sm }]} accessibilityRole="button">
      <Text style={styles.text}>{text}</Text>
      <Text style={styles.open}>Show</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.raised,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.accent,
  },
  text: { flex: 1, color: colors.text, fontSize: 15 },
  open: { color: colors.accent, fontSize: 15, fontWeight: '600' },
});
