// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first page of the phone: what waits for the user in all the projects, then who is working and what is unread.
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ConnectionBanner } from '@/components/ConnectionBanner';
import { FAB_ROOM } from '@/components/page/fab';
import { NewSessionFab } from '@/components/page/NewSessionFab';
import { PageHeader } from '@/components/page/PageHeader';
import { usePullRefresh } from '@/components/PullRefresh';
import { SessionActions } from '@/components/SessionActions';
import { SessionRow } from '@/components/SessionRow';
import { useNeedsFold } from '@/needs/needs-fold';
import { useEveryNeeds } from '@/needs/useEveryNeeds';
import { useEverySession, useProjectNames } from '@/needs/useEverySession';
import { useShown } from '@/layout/shown';
import { useSessionMemory } from '@/processes/session-memory';
import { shownState, type Session } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { useAsItWasAt } from '@/store/last-online';
import { colors, spacing } from '@/theme';
import { NeedList } from './NeedList';
import { NeedsHead } from './NeedsHead';
import { OfflineCard } from './OfflineCard';
import { openSession } from './useNeedRun';

function Sessions({ title, sessions, projectNames }: { title: string; sessions: Session[]; projectNames: ReadonlyMap<string, string> }) {
  const live = useConnection((s) => s.live);
  const notices = useConnection((s) => s.notices);
  const memory = useSessionMemory();
  const [actionsFor, setActionsFor] = useState<Session | null>(null);
  if (!sessions.length) return null;
  return (
    <View>
      <Text style={styles.heading} accessibilityRole="header">
        {title} <Text style={styles.count}>{sessions.length}</Text>
      </Text>
      {sessions.map((session) => (
        <SessionRow key={session.sessionId} session={session} state={shownState(session.sessionId, live[session.sessionId], notices)} project={projectNames.get(session.sessionId)} ram={memory.get(session.sessionId)} onPress={(one) => openSession(one.sessionId, 'chat')} onLongPress={setActionsFor} />
      ))}
      <SessionActions session={actionsFor} onClose={() => setActionsFor(null)} />
    </View>
  );
}

export function NeedsPage() {
  const online = useConnection((s) => s.status.state === 'online');
  const computer = useConnection((s) => s.desktop?.name) ?? 'the computer';
  const live = useConnection((s) => s.live);
  const notices = useConnection((s) => s.notices);
  const connecting = useConnection((s) => s.status.state === 'connecting');
  const at = useAsItWasAt();
  const isFolded = useNeedsFold((s) => s.isFolded);
  const { needs, known, projects, refresh } = useEveryNeeds(useShown());
  const sessions = useEverySession();
  const projectNames = useProjectNames(projects);
  const inState = (states: readonly string[]) => sessions.filter((session) => states.includes(shownState(session.sessionId, live[session.sessionId], notices)));
  const working = inState(['busy', 'subagent']);
  const unread = inState(['unread']);
  const pull = usePullRefresh(refresh);
  const since = at ? ` at ${at}` : '';

  return (
    <View style={styles.screen}>
      <PageHeader title="Needs you" />
      {connecting ? <ConnectionBanner /> : null}
      <ScrollView contentContainerStyle={styles.content} refreshControl={pull}>
        <View style={styles.cards}>
          <OfflineCard />
        </View>
        {needs.length ? <NeedsHead needs={needs} /> : null}
        {isFolded ? null : (
          <View style={styles.cards}>
            <NeedList needs={needs} projects={projects} sessions={sessions} refresh={refresh} />
          </View>
        )}
        {!needs.length && known ? <Text style={styles.empty}>Nothing needs you.</Text> : null}
        {!known && online ? <ActivityIndicator style={styles.loading} color={colors.accent} accessibilityLabel="Reading what waits" /> : null}
        {!known && !online ? <Text style={styles.empty}>{`You see what waits once ${computer} is connected.`}</Text> : null}
        <Sessions title={`Working${since}`} sessions={working} projectNames={projectNames} />
        <Sessions title={`Unread${since}`} sessions={unread} projectNames={projectNames} />
      </ScrollView>
      <NewSessionFab />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingBottom: FAB_ROOM },
  cards: { gap: spacing.md, paddingHorizontal: spacing.md, paddingTop: spacing.xs },
  heading: { color: colors.textDim, fontSize: 15, fontWeight: '600', paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.xs },
  count: { color: colors.textFaint, fontWeight: '400' },
  empty: { color: colors.textFaint, fontSize: 15, textAlign: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.xl },
  loading: { marginTop: spacing.xl },
});
