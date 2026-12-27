// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { forgetStale, useStaleSessions } from '@/env/stale';
import { readSourcesAgain, useSources } from '@/overview/queries';
import { projectSessions, type Project } from '@/projects/model';
import { sessionTitle } from '@/sessions/model';
import { restartSession } from '@/sessions/restart';
import { isLive } from '@/sessions/search-stop';
import { useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { SourceName } from '@axiboard/shared/overview/sources';
import { staleList } from '@axiboard/shared/overview/widgets/preload';
import { Section } from './Section';

const SOURCES: readonly SourceName[] = ['restart'];

type ListProps = {
  project: Project;
  sessions: readonly { sessionId: string; title: string }[];
  /** What else there is to say, under them. */
  notes?: readonly string[];
  /** When the restart ended, whether it did what was asked or not. */
  onDone: (sessionId: string, isRestarted: boolean) => Promise<unknown> | void;
};

/** Each session with Restart session. */
function StaleList({ project, sessions, notes = [], onDone }: ListProps) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!sessions.length && !notes.length) return null;

  const run = async (sessionId: string) => {
    setBusy(sessionId);
    let isRestarted = true;
    try {
      await restartSession(project, sessionId);
    } catch (err: any) {
      isRestarted = false;
      Alert.alert('Could not restart the session', err.message);
    }
    await onDone(sessionId, isRestarted);
    setBusy(null);
  };
  const ask = (sessionId: string) =>
    Alert.alert('Restart this session?', 'It stops now, with whatever it is doing, and is resumed with the new local.sh.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Restart',
        style: 'destructive',
        onPress: () => {
          void run(sessionId);
        },
      },
    ]);

  return (
    <Section title="local.sh changed">
      {sessions.length > 0 ? <Text style={styles.note}>These running sessions still have the environment they started with:</Text> : null}
      {sessions.map(({ sessionId, title }) => (
        <View key={sessionId} style={styles.row}>
          <Text style={styles.name} numberOfLines={1}>
            {title}
          </Text>
          <FactoryButton label="Restart session" disabled={busy !== null} onPress={() => ask(sessionId)} />
        </View>
      ))}
      {notes.map((note) => (
        <Text key={note} style={styles.note}>
          {note}
        </Text>
      ))}
    </Section>
  );
}

/** What the computer knows of them, whoever changed the file and however long ago: the same as the Overview's. */
function KnownByComputer({ project, active }: { project: Project; active: boolean }) {
  const { sessions, notes } = staleList(useSources(project.id, SOURCES, active));
  return <StaleList project={project} sessions={sessions.map(({ sessionId, title }) => ({ sessionId, title: title || 'New session' }))} notes={notes} onDone={() => readSourcesAgain(project.id, SOURCES)} />;
}

/** An older computer does not tell: the ones that ran when this app saved the file. */
function KnownBySave({ project }: { project: Project }) {
  const ids = useStaleSessions((s) => s.byProject[project.id]);
  const live = useConnection((s) => s.live);
  const sessions = projectSessions(project).filter((s) => ids?.includes(s.sessionId) && isLive(live[s.sessionId]));
  return (
    <StaleList
      project={project}
      sessions={sessions.map((session) => ({ sessionId: session.sessionId, title: sessionTitle(session) }))}
      onDone={(sessionId, isRestarted) => {
        if (isRestarted) forgetStale(sessionId);
      }}
    />
  );
}

/** The running sessions that still have the environment of before local.sh changed. */
export function StaleSessions({ project, active }: { project: Project; active: boolean }) {
  const isKnown = useCapability('read-overview-source');
  return isKnown ? <KnownByComputer project={project} active={active} /> : <KnownBySave project={project} />;
}

const styles = StyleSheet.create({
  note: { color: colors.textFaint, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  name: { flex: 1, color: colors.text, fontSize: 15 },
});
