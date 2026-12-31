// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AGENT_CLI_LABELS, HOW_LABELS } from '@/agents/model';
import { useAgentPage } from '@/agents/queries';
import { AgentBadge } from '@/components/agents/AgentBadge';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { InfoRow, Section, SectionLink } from '@/components/project/Section';
import { useProjectTree } from '@/projects/queries';
import { relativeTime } from '@/sessions/model';
import type { RemoteAgentPage, RemoteAgentSessions } from '@axiboard/shared/remote/dto-agents';
import { chrome, colors, spacing } from '@/theme';

/** One agent, read only: what it is, the sessions it has had, and Start session. */
export default function AgentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const page = useAgentPage(id);
  const agent = page.data?.pages[0]?.agent;
  const sessions = page.data?.pages.flatMap((p) => p.sessions) ?? [];
  return (
    <ScrollView style={styles.screen}>
      <Stack.Screen options={{ title: agent?.name ?? 'Agent' }} />
      <ConnectionBanner />
      {page.isLoading ? <ActivityIndicator color={colors.accent} style={styles.note} /> : null}
      {page.error ? <Text style={styles.note}>{page.error.message}</Text> : null}
      {agent && !page.error ? (
        <>
          <Head agent={agent} />
          <Sessions sessions={sessions} />
          {page.hasNextPage ? (
            <View style={styles.more}>
              <SectionLink label={page.isFetchingNextPage ? 'Reading…' : 'Show more'} onPress={() => void page.fetchNextPage()} />
            </View>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

function Head({ agent }: { agent: RemoteAgentPage }) {
  return (
    <View style={styles.head}>
      <View style={styles.title}>
        <AgentBadge icon={agent.icon} color={agent.color} size={44} />
        <View style={styles.text}>
          <Text style={styles.name}>{agent.name}</Text>
          {agent.role ? <Text style={styles.role}>{agent.role}</Text> : null}
        </View>
      </View>
      <Text style={styles.meta}>{[AGENT_CLI_LABELS[agent.cli], agent.model || 'Default model', agent.effort ? `${agent.effort} effort` : 'Default effort', agent.running ? `${agent.running} running` : null].filter(Boolean).join(' · ')}</Text>
      <Pressable onPress={() => router.push({ pathname: '/new', params: { agent: agent.id } })} style={styles.primary} accessibilityRole="button">
        <Text style={styles.primaryText}>Start session</Text>
      </Pressable>
      <Text style={styles.meta}>Instructions, memory and permissions are changed on the computer.</Text>
    </View>
  );
}

function Sessions({ sessions }: { sessions: RemoteAgentSessions }) {
  const projects = useProjectTree().data?.projects ?? [];
  return (
    <Section title="Sessions">
      {sessions.length ? null : <Text style={styles.meta}>No session yet.</Text>}
      {sessions.map((s) => {
        const state = s.attention ? 'waiting for you' : s.running ? 'running' : null;
        const project = projects.find((p) => p.id === s.projectId)?.name;
        return <InfoRow key={s.sessionId} title={s.title || 'Session'} meta={[state, HOW_LABELS[s.how], project, relativeTime(s.startedAt)].filter(Boolean).join(' · ')} dim={!s.running} onPress={() => router.push({ pathname: '/session/[id]', params: { id: s.sessionId } })} />;
      })}
    </Section>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  note: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  head: { padding: spacing.lg, gap: spacing.md },
  title: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  text: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 18, fontWeight: '600' },
  role: { color: colors.textDim, fontSize: 14 },
  meta: { color: colors.textFaint, fontSize: 12 },
  primary: { backgroundColor: chrome.button.background, borderRadius: 10, paddingVertical: 13, alignItems: 'center', ...chrome.button.frame },
  primaryText: { color: chrome.button.text, fontSize: 16, fontWeight: '600' },
  more: { paddingHorizontal: spacing.lg },
});
