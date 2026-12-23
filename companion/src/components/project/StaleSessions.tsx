// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { forgetStale, useStaleSessions } from '@/env/stale';
import { projectSessions, type Project } from '@/projects/model';
import { sessionTitle } from '@/sessions/model';
import { isLive } from '@/sessions/search-stop';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { Section } from './Section';

const STOP_STEP_MS = 500;

/** Stop the session, wait until the computer has seen it end, and resume it. */
async function restart(sessionId: string): Promise<void> {
  const stopped = await request<{ ok?: boolean; error?: string }>('stop-session', [sessionId]);
  let running = true;
  for (let tries = 0; stopped?.ok && running && tries < 20; tries++) {
    running = (await request<string[]>('get-active-sessions')).includes(sessionId);
    if (running) await new Promise((resolve) => setTimeout(resolve, STOP_STEP_MS));
  }
  if (!stopped?.ok || running) throw new Error(stopped?.error || 'The session did not stop, so it was not resumed.');
  const started = await request<{ error?: string }>('launch-session', [{ mode: 'resume', sessionId }]);
  if (started?.error) throw new Error(started.error);
}

/** The running sessions that still have the environment of before a saved local.sh, each with Restart session. */
export function StaleSessions({ project }: { project: Project }) {
  const ids = useStaleSessions((s) => s.byProject[project.id]);
  const live = useConnection((s) => s.live);
  const [busy, setBusy] = useState<string | null>(null);
  const sessions = projectSessions(project).filter((s) => ids?.includes(s.sessionId) && (isLive(live[s.sessionId]) || busy === s.sessionId));
  if (!sessions.length) return null;

  const run = async (sessionId: string) => {
    setBusy(sessionId);
    try {
      await restart(sessionId);
      forgetStale(sessionId);
    } catch (err: any) {
      Alert.alert('Could not restart the session', err.message);
    }
    await useConnection.getState().refreshLive();
    setBusy(null);
  };
  const ask = (sessionId: string) => Alert.alert('Restart this session?', 'It stops now, with whatever it is doing, and is resumed with the new local.sh.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Restart', style: 'destructive', onPress: () => { run(sessionId); } },
  ]);

  return (
    <Section title="Saved">
      <Text style={styles.note}>These running sessions still have the environment they started with:</Text>
      {sessions.map((session) => (
        <View key={session.sessionId} style={styles.row}>
          <Text style={styles.name} numberOfLines={1}>{sessionTitle(session)}</Text>
          <FactoryButton label="Restart session" disabled={busy !== null} onPress={() => ask(session.sessionId)} />
        </View>
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  note: { color: colors.textFaint, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  name: { flex: 1, color: colors.text, fontSize: 15 },
});
