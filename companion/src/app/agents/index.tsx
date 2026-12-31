// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AGENT_CLI_LABELS } from '@/agents/model';
import { useAgents } from '@/agents/queries';
import { AgentBadge } from '@/components/agents/AgentBadge';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { chrome, colors, spacing } from '@/theme';

/** The computer's agents, in the user's order. They are made and changed on the computer. */
export default function AgentsScreen() {
  const { agents, supported, loading, error } = useAgents();
  return (
    <ScrollView style={styles.screen}>
      <Stack.Screen options={{ title: 'Agents' }} />
      <ConnectionBanner />
      {loading ? <ActivityIndicator color={colors.accent} style={styles.note} /> : null}
      {error ? <Text style={styles.note}>{error.message}</Text> : null}
      {supported && !loading && !error && !agents.length ? <Text style={styles.note}>No agent yet. Make one in Axiboard on the computer.</Text> : null}
      {agents.map((agent) => (
        <Pressable key={agent.id} onPress={() => router.push({ pathname: '/agents/[id]', params: { id: agent.id } })} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button">
          <AgentBadge icon={agent.icon} color={agent.color} />
          <View style={styles.text}>
            <Text style={styles.name} numberOfLines={1}>
              {agent.name}
            </Text>
            <Text style={styles.meta} numberOfLines={2}>
              {[AGENT_CLI_LABELS[agent.cli], agent.running ? `${agent.running} running` : null, agent.role].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  note: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  pressed: { backgroundColor: chrome.list.pressed ?? colors.surface },
  text: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: colors.text, fontSize: 15 },
  meta: { color: colors.textFaint, fontSize: 12 },
});
