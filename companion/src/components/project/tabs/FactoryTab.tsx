// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { usePullRefresh } from '@/components/PullRefresh';
import { FactoryJobsSection } from '@/components/factory/FactoryJobsSection';
import { FactoryRunSection } from '@/components/factory/FactoryRunSection';
import { useFactoryState, useFactorySupported } from '@/factory/queries';
import type { Project } from '@/projects/model';
import { useMinute } from '@/projects/queries';
import { colors, spacing } from '@/theme';
import { useTabScroll } from '../useTabScroll';

/**
 * The Factory tab: the computer's software factory for the project. It is the shell of the screens of components/factory: the run
 * section (how the factory is, the buttons that start, pause and stop it, Ask the factory) above the jobs section (the report, what
 * waits for the user, the jobs by stage). The computer says when something changed (factory-changed).
 */
export function FactoryTab({ project, active = true }: { project: Project; active?: boolean }) {
  const supported = useFactorySupported();
  const query = useFactoryState(project.id, active);
  const scroll = useTabScroll(project.id, 'factory');
  const pull = usePullRefresh(() => query.refetch());
  const now = useMinute();

  if (!supported) {
    return <View style={styles.page}><Text style={styles.empty}>The computer does not offer the Factory tab. Update Axiboard on it.</Text></View>;
  }

  const state = query.data;
  return (
    <ScrollView {...scroll} refreshControl={pull} contentContainerStyle={styles.content}>
      {query.isLoading && !state ? <ActivityIndicator color={colors.accent} style={styles.loading} /> : null}
      {query.error ? <Text style={styles.error}>{(query.error as Error).message}</Text> : null}
      {state ? (
        <>
          <FactoryRunSection project={project} state={state} />
          <FactoryJobsSection project={project} state={state} now={now} />
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: spacing.lg },
  content: { paddingBottom: spacing.xl },
  loading: { marginTop: spacing.xl },
  empty: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  error: { color: colors.danger, fontSize: 13, padding: spacing.lg },
});
