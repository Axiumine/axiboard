// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The drawer of an agent's row: its last sessions.

import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { AGENT_CLI_LABELS } from '@/agents/model';
import { openAgentPage } from '@/agents/routes';
import { InfoRow, SectionLink } from '@/components/project/Section';
import { useProjectTree } from '@/projects/queries';
import { relativeTime } from '@/sessions/model';
import { colors, spacing } from '@/theme';

/** How many of its last sessions the drawer shows. */
const IN_DRAWER = 3;

export function AgentDrawer({ agentId }: { agentId: string }) {
  const read = useAgentRead('get-agent-sessions', [agentId, 0]);
  const projects = useProjectTree().data?.projects ?? [];
  const rows = read.data?.rows ?? [];
  const total = read.data?.total ?? 0;
  return (
    <View style={styles.drawer}>
      <Text style={styles.head}>{read.data ? `Sessions ${total}` : 'Sessions'}</Text>
      {read.error ? (
        <Pressable onPress={() => void read.reload()} accessibilityRole="button">
          <Text style={styles.note}>{read.error.message} Tap to retry.</Text>
        </Pressable>
      ) : null}
      {read.loading ? <Text style={styles.note}>Loading…</Text> : null}
      {!read.data && !read.online ? <Text style={styles.note}>The computer is not connected.</Text> : null}
      {read.data && !total ? <Text style={styles.note}>No session yet.</Text> : null}
      {rows.slice(0, IN_DRAWER).map((session) => {
        const state = session.attention ? 'Needs input' : session.running ? 'running' : null;
        const project = projects.find((one) => one.id === session.projectId)?.name;
        return (
          <InfoRow key={session.sessionId} title={session.title || 'New session'} meta={[state, project, session.cli ? AGENT_CLI_LABELS[session.cli] : null, relativeTime(session.startedAt)].filter(Boolean).join(' · ')} onPress={() => router.push({ pathname: '/session/[id]', params: { id: session.sessionId } })} />
        );
      })}
      {total > IN_DRAWER ? <SectionLink label={`All ${total} sessions`} onPress={() => openAgentPage(agentId, 'sessions')} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  drawer: { paddingLeft: 44, paddingRight: spacing.lg, paddingBottom: spacing.sm },
  head: { color: colors.textDim, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', paddingTop: spacing.sm },
  note: { color: colors.textFaint, fontSize: 12, paddingVertical: spacing.sm },
});
