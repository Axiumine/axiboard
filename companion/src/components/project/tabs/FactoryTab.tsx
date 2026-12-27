// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useRef } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { usePullRefresh } from '@/components/PullRefresh';
import { ScreenKeyboardSpacer } from '@/components/composer/ScreenKeyboardSpacer';
import { FactoryEnable } from '@/components/factory/FactoryEnable';
import { FactoryJobsSection } from '@/components/factory/FactoryJobsSection';
import { FactoryRunSection } from '@/components/factory/FactoryRunSection';
import { FactoryRunSectionReduced } from '@/components/factory/FactoryRunSectionReduced';
import { FactorySettings } from '@/components/factory/FactorySettings';
import { useQueueSheet } from '@/components/factory/FactoryQueueSheet';
import { FactoryTimeline } from '@/components/factory/FactoryTimeline';
import { FactoryViewBar } from '@/components/factory/FactoryViewBar';
import { useFactoryView, useFormDraft, useOpenJob } from '@/factory/job-store';
import { useAreaWidth } from '@/layout/size';
import { useFactoryFull, useFactoryState, useFactorySupported } from '@/factory/queries';
import { closesJob, factoryViews, fullStateOf, jobBesideList, reducedText, shownView, type FactoryView, type FullState } from '@/factory/run-model';
import type { Project } from '@/projects/model';
import { useMinute } from '@/projects/queries';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import type { Form } from '@axiboard/shared/factory-settings-draft';
import { useTabScroll } from '../useTabScroll';

/** The Factory tab of a computer that has the whole of it: the bar of views, and under it the jobs, the timeline or the settings. */
function Full({ project, state, now, active, view, onView, form, onForm, onReveal }: { project: Project; state: FullState; now: number; active: boolean; view: FactoryView; onView: (view: FactoryView) => void; form: Form | null; onForm: (form: Form | null) => void; onReveal: (row: ViewInstance) => void }) {
  const views = factoryViews(state.settings, true);
  const queue = useQueueSheet(project, state);
  const [openId, open] = useOpenJob(project.id);
  const shown = shownView(views, view, openId);
  // A job that is open takes the tab on a narrow screen: the run section is behind it. Beside the list, as the desktop's panel takes its side, the run section stays.
  const beside = jobBesideList(useAreaWidth());
  // A button of the bar shows its view: a job that would hide it goes back to the list.
  const change = (next: FactoryView) => {
    if (openId && closesJob(next, beside)) open(null);
    onView(next);
  };
  const run = openId && !beside ? null : <FactoryRunSection project={project} state={state} onPick={queue.open} />;
  return (
    <>
      <FactoryViewBar views={views} active={shown} onChange={change} />
      {shown === 'settings' ? <FactorySettings project={project} state={state} form={form} onForm={onForm} /> : null}
      {shown === 'timeline' ? <FactoryTimeline project={project} state={state} now={now} active={active} /> : null}
      {shown === 'jobs' ? (
        <>
          {run}
          <FactoryJobsSection project={project} state={state} now={now} full active={active} onReveal={onReveal} />
        </>
      ) : null}
      {queue.element}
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
  const content = useRef<ViewInstance>(null);
  const pull = usePullRefresh(() => query.refetch());
  const now = useMinute();
  // Kept outside the tab: when the connection drops the tab goes, and the user's edit must be there when it comes back.
  const [view, setView] = useFactoryView(project.id);
  const [form, setForm] = useFormDraft(project.id);

  if (!supported) {
    return (
      <View style={styles.page}>
        <Text style={styles.empty}>{reducedText(false)}</Text>
      </View>
    );
  }

  const reveal = (row: ViewInstance) => {
    if (content.current) row.measureLayout(content.current, (_x, y) => scroll.ref.current?.scrollTo({ y: Math.max(0, y - spacing.xl), animated: false }));
  };
  const state = query.data;
  const full = fullStateOf(offered, state);
  return (
    <>
      <ScrollView
        {...scroll}
        refreshControl={pull}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        // On a computer any scroll would take the focus from the box, also the one that brings its job into sight.
        keyboardDismissMode={ON_COMPUTER ? 'none' : 'on-drag'}
      >
        <View ref={content} collapsable={false}>
          {query.isLoading && !state ? <ActivityIndicator color={colors.accent} style={styles.loading} /> : null}
          {query.error ? <Text style={styles.error}>{(query.error as Error).message}</Text> : null}
          {full && !full.settings.enabled ? <FactoryEnable project={project} /> : null}
          {full?.settings.enabled ? <Full project={project} state={full} now={now} active={active} view={view} onView={setView} form={form} onForm={setForm} onReveal={reveal} /> : null}
          {state && !full ? (
            <>
              <Text style={styles.empty}>{reducedText(true)}</Text>
              <FactoryRunSectionReduced project={project} state={state} />
              <FactoryJobsSection project={project} state={state} now={now} full={false} active={active} onReveal={reveal} />
            </>
          ) : null}
        </View>
      </ScrollView>
      <ScreenKeyboardSpacer />
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: spacing.lg },
  content: { paddingBottom: spacing.xl },
  loading: { marginTop: spacing.xl },
  empty: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  error: { color: colors.danger, fontSize: 13, padding: spacing.lg },
});
