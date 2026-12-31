// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { useHasAgents } from '@/agents/queries';
import type { Session } from '@/sessions/model';
import { colors, spacing } from '@/theme';

/**
 * "Agent: {name}" under a session's header; a tap opens the agent's page. A deleted agent keeps the name its session
 * had, says it is deleted and opens nothing, as on the desktop. Nothing for a session of no agent.
 */
export function RunsAs({ session }: { session: Session | undefined }) {
  const supported = useHasAgents();
  if (!supported || !session?.agentId) return null;
  return <Line id={session.agentId} saved={session.agentName} />;
}

/** `saved`: the name the session kept. */
function Line({ id, saved }: { id: string; saved: string | undefined }) {
  const rows = useAgentRead('get-agent-profiles', []).data;
  const agent = rows?.find((one) => one.id === id);
  // Only a list that was read can say that it is gone.
  if (rows && !agent) {
    return (
      <View style={styles.line}>
        <Text style={[styles.text, styles.gone]} numberOfLines={1}>
          {`${saved ?? 'Agent'} (deleted agent)`}
        </Text>
      </View>
    );
  }
  const text = `Agent: ${agent?.name ?? saved ?? 'removed'}`;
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
  gone: { color: colors.textDim },
});
