// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Ask" in the head of an agent's page.

import { Pressable, StyleSheet, Text } from 'react-native';

import { useCanAsk } from '@/agents/ask/reads';
import { openAsk } from '@/agents/routes';
import { colors, spacing } from '@/theme';
import type { AgentProfile } from '@axiboard/shared/agent-profile';

export function AskAgentButton({ profile }: { profile: AgentProfile }) {
  if (!useCanAsk()) return null;
  return (
    <Pressable onPress={() => openAsk({ profileId: profile.id })} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Ask ${profile.name}`}>
      <Text style={styles.text}>Ask</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 44, minWidth: 64, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.lg, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  pressed: { backgroundColor: colors.raised },
  text: { color: colors.text, fontSize: 15, fontWeight: '600' },
});
