// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';

import { useHasAgents } from '@/agents/queries';
import type { Session } from '@/sessions/model';
import { colors, spacing } from '@/theme';

/** "Agent: {name}" under a session's header; a tap opens the agent's page. Nothing for a session of no agent. */
export function RunsAs({ session }: { session: Session | undefined }) {
  const supported = useHasAgents();
  const id = session?.agentId;
  if (!supported || !id) return null;
  const text = `Agent: ${session.agentName ?? 'removed'}`;
  return (
    <Pressable onPress={() => router.push({ pathname: '/agents/[id]', params: { id } })} style={({ pressed }) => [styles.line, pressed && styles.pressed]} accessibilityRole="link" accessibilityLabel={text}>
      <Text style={styles.text} numberOfLines={1}>
        {text}
      </Text>
      <Ionicons name="chevron-forward" size={14} color={colors.textDim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, paddingHorizontal: spacing.lg },
  pressed: { backgroundColor: 'rgba(255,255,255,0.05)' },
  text: { flexShrink: 1, color: colors.accent, fontSize: 13, fontWeight: '600' },
});
