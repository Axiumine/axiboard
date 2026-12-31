// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab of an agent's page: what each version did, and every session it took part in, the latest first.

import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { agentKey, askAgents } from '@/agents/api';
import { AGENT_CLI_LABELS } from '@/agents/model';
import { useSessionFacts } from '@/agents/roster/useSessionFacts';
import type { AgentTabProps } from '@/agents/tabs';
import { InfoRow, Section, SectionLink } from '@/components/project/Section';
import { useProjectTree } from '@/projects/queries';
import { relativeTime } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { AgentSessionRow } from '@axiboard/shared/agent-profile';
import { howStarted } from '@axiboard/shared/agents-words-overview';
import { ResultsCard } from './ResultsCard';

function useSessionPages(id: string, online: boolean) {
  return useInfiniteQuery({
    queryKey: [...agentKey('get-agent-sessions', [id]), 'pages'],
    queryFn: ({ pageParam }) => askAgents('get-agent-sessions', [id, pageParam]),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const read = pages.reduce((sum, page) => sum + page.rows.length, 0);
      return read < last.total && last.rows.length ? read : undefined;
    },
    enabled: online,
  });
}

export function SessionsTab({ profile }: AgentTabProps) {
  const online = useConnection((s) => s.status.state === 'online');
  const pages = useSessionPages(profile.id, online);
  const rows = pages.data?.pages.flatMap((page) => page.rows) ?? [];
  const total = pages.data?.pages.at(-1)?.total ?? 0;
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
      <ResultsCard agentId={profile.id} />
      <Section title={pages.data ? `Sessions of this agent (${total})` : 'Sessions of this agent'}>
        {pages.error ? <Text style={styles.note}>{pages.error.message}</Text> : null}
        {pages.isLoading ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading…" /> : null}
        {!pages.data && !online ? <Text style={styles.note}>The computer is not connected.</Text> : null}
        {pages.data && !total ? <Text style={styles.note}>No session yet. New session starts one with this agent.</Text> : null}
        <Lines rows={rows} />
        {pages.hasNextPage ? (
          <View style={styles.more}>
            <SectionLink label={pages.isFetchingNextPage ? 'Reading…' : 'Show more'} onPress={() => void pages.fetchNextPage()} />
          </View>
        ) : null}
      </Section>
    </ScrollView>
  );
}

function Lines({ rows }: { rows: readonly AgentSessionRow[] }) {
  const projects = useProjectTree().data?.projects ?? [];
  const { isBusy, nameOf } = useSessionFacts();
  return rows.map((session) => {
    const state = !session.running ? null : session.attention ? 'Needs input' : isBusy(session.sessionId) ? 'Working' : 'Open';
    const project = projects.find((one) => one.id === session.projectId)?.name;
    const meta = [state, session.cli ? AGENT_CLI_LABELS[session.cli] : null, project, howStarted(session, nameOf), session.model, relativeTime(session.startedAt)];
    return <InfoRow key={session.sessionId} title={session.title || 'New session'} meta={meta.filter(Boolean).join(' · ')} dim={!session.running} onPress={() => router.push({ pathname: '/session/[id]', params: { id: session.sessionId } })} />;
  });
}

const styles = StyleSheet.create({
  note: { color: colors.textFaint, fontSize: 13, paddingVertical: spacing.sm },
  more: { alignItems: 'flex-start' },
});
