// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { projectSessions, type Project, type ProjectPlan } from '@/projects/model';
import { usePlanWriters, writersOf } from '@/projects/plan-writers';
import { act } from '@/projects/queries';
import { sessionTitle } from '@/sessions/model';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';

// The notes over the Plan and Todos tabs while a plan moves into the computer's database, as the desktop's: one that could
// not be moved yet, and the sessions that still write the old files. Nothing when there is nothing to say.

function Note({ text, warns, children }: { text: string; warns?: boolean; children?: ReactNode }) {
  return (
    <View style={[styles.note, warns && styles.warning]}>
      <Text style={styles.text}>{text}</Text>
      {children}
    </View>
  );
}

function NotMoved({ projectId, error, onChanged }: { projectId: string; error: string | null | undefined; onChanged: () => void }) {
  const canRetry = useCapability('retry-plan-migration');
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try {
      await act('retry-plan-migration', [projectId]);
    } catch (err: any) {
      Alert.alert('The plan could not be moved', err.message);
    }
    setBusy(false);
    onChanged();
  };
  return (
    <Note warns text={`Axiboard could not move this plan into its database yet, so it shows plan-tracker.md and todos.md as they are, read only.${error ? ` ${error}` : ''}`}>
      {canRetry ? (
        <Pressable onPress={retry} disabled={busy} hitSlop={8} style={busy && styles.busy} accessibilityRole="button" accessibilityState={{ disabled: busy }}>
          <Text style={styles.action}>Retry</Text>
        </Pressable>
      ) : null}
    </Note>
  );
}

function StillWriting({ project }: { project: Project }) {
  const writers = usePlanWriters(writersOf(project.id));
  const dismiss = usePlanWriters((state) => state.dismiss);
  if (!writers.length) return null;
  const nameOf = (id: string | null) => {
    const session = projectSessions(project).find(({ sessionId }) => sessionId === id);
    return session ? sessionTitle(session) : 'A session';
  };
  const who = writers.map(({ file, sessionId }) => `${nameOf(sessionId)} still writes ${file}.`).join(' ');
  return (
    <Note text={`${who} Axiboard reads it into the plan; restart the session so it gets the new rules and uses the plan tools.`}>
      <Pressable onPress={() => dismiss(project.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dismiss">
        <Text style={styles.close}>×</Text>
      </Pressable>
    </Note>
  );
}

export function PlanBanners({ project, plan, onChanged }: { project: Project; plan: ProjectPlan; onChanged: () => void }) {
  return (
    <>
      {plan.store === 'files' ? <NotMoved projectId={project.id} error={plan.migrationError} onChanged={onChanged} /> : null}
      <StillWriting project={project} />
    </>
  );
}

const styles = StyleSheet.create({
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  warning: { borderLeftWidth: 3, borderLeftColor: colors.attention },
  text: { flex: 1, color: colors.textDim, fontSize: 13, lineHeight: 18 },
  action: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  close: { color: colors.textDim, fontSize: 17 },
  busy: { opacity: 0.5 },
});
