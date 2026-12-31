// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { agentColor, agentIcon } from '@/agents/model';
import { colors } from '@/theme';

/** An agent's icon in its colour. */
export function AgentBadge({ icon, color, size = 32 }: { icon: string; color: string; size?: number }) {
  const tint = agentColor(color);
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size / 4, borderColor: tint }]}>
      <Ionicons name={agentIcon(icon)} size={Math.round(size * 0.55)} color={tint} />
    </View>
  );
}

/** The mark of a session of an agent, on its row: the name it has or had. Nothing for any other session. */
export function AgentMark({ name }: { name?: string | null }) {
  return name ? (
    <Text style={styles.mark} numberOfLines={1} accessibilityLabel={`agent ${name}`}>
      <Ionicons name="person-circle-outline" size={11} color={colors.accent} /> {name}
    </Text>
  ) : null;
}

const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  mark: { flexShrink: 1, maxWidth: '50%', color: colors.accent, fontSize: 11, fontWeight: '600', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
});
