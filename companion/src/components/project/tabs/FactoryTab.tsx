// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { usePullRefresh } from '@/components/PullRefresh';
import { FactoryEnable } from '@/components/factory/FactoryEnable';
import { FactoryJobsSection } from '@/components/factory/FactoryJobsSection';
import { FactoryRunSection } from '@/components/factory/FactoryRunSection';
import { FactoryRunSectionReduced } from '@/components/factory/FactoryRunSectionReduced';
import { FactorySettings } from '@/components/factory/FactorySettings';
import { FactoryViewBar } from '@/components/factory/FactoryViewBar';
import { useFactoryFull, useFactoryState, useFactorySupported } from '@/factory/queries';
import { factoryViews, fullStateOf, reducedText, type FactoryView, type FullState } from '@/factory/run-model';
import type { Project } from '@/projects/model';
import { useMinute } from '@/projects/queries';
import { colors, spacing } from '@/theme';
import type { Form } from '@axiboard/shared/factory-settings-draft';
import { useTabScroll } from '../useTabScroll';

/** The Factory tab of a computer that has the whole of it: the bar of views, and under it the jobs or the settings. */
function Full({ project, state, now, view, onView, form, onForm }: {
  project: Project; state: FullState; now: number; view: FactoryView; onView: (view: FactoryView) => void; form: Form | null; onForm: (form: Form | null) => void;
}) {
  const views = factoryViews(state.settings, false);
  return (
    <>
      <FactoryViewBar views={views} active={views.some((one) => one.key === view) ? view : 'jobs'} onChange={onView} />
      {view === 'settings' ? (
        <FactorySettings project={project} state={state} form={form} onForm={onForm} />
      ) : (
        <>
          <FactoryRunSection project={project} state={state} />
          <FactoryJobsSection project={project} state={state} now={now} />
        </>
      )}
    </>
  );
}

/**
 * The Factory tab: the computer's software factory for the project. It is the shell of the screens of components/factory. When the
 * computer offers the whole tab (its hello lists get-factory-work-items and its state holds the settings) it is the desktop's tab:
 * the factory is turned on here, with the user's consent, and the bar offers the jobs and the settings. Otherwise it is the reduced
 * tab, which says to update Axiboard on the computer. The computer says when something changed (factory-changed).
 */
export function FactoryTab({ project, active = true }: { project: Project; active?: boolean }) {
  const supported = useFactorySupported();
  const offered = useFactoryFull();
  const query = useFactoryState(project.id, active);
  const scroll = useTabScroll(project.id, 'factory');
  const pull = usePullRefresh(() => query.refetch());
  const now = useMinute();
  const [view, setView] = useState<FactoryView>('jobs');
  const [form, setForm] = useState<Form | null>(null);

  if (!supported) {
    return <View style={styles.page}><Text style={styles.empty}>{reducedText(false)}</Text></View>;
  }

  const state = query.data;
  const full = fullStateOf(offered, state);
  return (
    <ScrollView {...scroll} refreshControl={pull} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {query.isLoading && !state ? <ActivityIndicator color={colors.accent} style={styles.loading} /> : null}
      {query.error ? <Text style={styles.error}>{(query.error as Error).message}</Text> : null}
      {full && !full.settings.enabled ? <FactoryEnable project={project} /> : null}
      {full?.settings.enabled ? <Full project={project} state={full} now={now} view={view} onView={setView} form={form} onForm={setForm} /> : null}
      {state && !full ? (
        <>
          <Text style={styles.empty}>{reducedText(true)}</Text>
          <FactoryRunSectionReduced project={project} state={state} />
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
