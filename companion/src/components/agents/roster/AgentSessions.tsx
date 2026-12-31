// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions an agent has had, newest first, a page at a time.

import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { HOW_LABELS } from '@/agents/model';
import type { useAgentPage } from '@/agents/queries';
import { InfoRow, Section, SectionLink } from '@/components/project/Section';
import { useProjectTree } from '@/projects/queries';
import { relativeTime } from '@/sessions/model';
import type { RemoteAgentSessions } from '@axiboard/shared/remote/dto-agents';
import { colors, spacing } from '@/theme';

export function AgentSessions({ page }: { page: ReturnType<typeof useAgentPage> }) {
  const sessions = page.data?.pages.flatMap((p) => p.sessions) ?? [];
  return (
    <>
      <Sessions sessions={sessions} />
      {page.hasNextPage ? (
        <View style={styles.more}>
          <SectionLink label={page.isFetchingNextPage ? 'Reading…' : 'Show more'} onPress={() => void page.fetchNextPage()} />
        </View>
      ) : null}
    </>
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
  meta: { color: colors.textFaint, fontSize: 12 },
  more: { paddingHorizontal: spacing.lg },
});
