// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { ACTIVITY_VIEWS, PERIODS, offText, parseActivityView, parsePeriod, type ActivityPeriod, type ActivityView, type PickedSignal } from '@/activity/model';
import { useActivity, useActivitySupported } from '@/activity/queries';
import { ActivityDownload } from '@/components/activity/ActivityDownload';
import { ActivityOverviewView } from '@/components/activity/ActivityOverview';
import { ActivitySearchView } from '@/components/activity/ActivitySearch';
import { ActivitySessionsView } from '@/components/activity/ActivitySessions';
import { InvalidReferences } from '@/components/agents/knowledge/InvalidReferences';
import { ChoiceBar, Empty, Failure, Loading, ProgressLine, activityStyles } from '@/components/activity/ActivityParts';
import { usePullRefresh } from '@/components/PullRefresh';
import type { Project } from '@/projects/model';
import { useProjectUi } from '@/projects/ui-store';
import { colors, spacing } from '@/theme';
import { useTabScroll } from '../useTabScroll';

/**
 * The Activity tab: what the agents did in the project, on the computer's index of their transcripts. A bar of views (Overview,
 * Sessions, Search) and of periods (7 days, 30 days, All) over the figures; while the past is still read, a line says how far. The
 * computer says when more was read or a switch changed (activity-changed). The view, the period and the session whose timeline is
 * open are kept outside the tab, so a refresh or a dropped connection leaves them where they were.
 */
export function ActivityTab({ project, active = true }: { project: Project; active?: boolean }) {
  const supported = useActivitySupported();
  // Selectors of plain values: an object made in a selector would be new at every render.
  const [savedView, patch] = useProjectUi(project.id, (u) => u.activityView);
  const [savedPeriod] = useProjectUi(project.id, (u) => u.activityPeriod);
  const [openId] = useProjectUi(project.id, (u) => u.activitySession);
  const [signal] = useProjectUi(project.id, (u) => u.activitySignal);
  const view = parseActivityView(savedView);
  const period = parsePeriod(savedPeriod);
  const query = useActivity(project.id, period, active && supported);
  const scroll = useTabScroll(project.id, 'activity');
  const pull = usePullRefresh(() => query.refetch());

  if (!supported) {
    return (
      <View style={styles.page}>
        <Empty>The computer does not offer the Activity tab. Update Axiboard on it.</Empty>
      </View>
    );
  }
  const overview = query.data;
  const off = overview ? offText(overview.settings) : null;
  const open = (sessionId: string | null) => patch({ activitySession: sessionId, ...(sessionId ? { activityView: 'sessions' as const } : {}) });

  const pick = (picked: PickedSignal | null) => patch({ activitySignal: picked, activityView: 'search' });

  return (
    <ScrollView {...scroll} refreshControl={pull} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <View style={activityStyles.bar}>
        <ChoiceBar<ActivityView> label="Activity view" items={ACTIVITY_VIEWS} value={view} onChange={(activityView) => patch({ activityView })} />
        <ChoiceBar<ActivityPeriod> label="Period" items={PERIODS} value={period} onChange={(activityPeriod) => patch({ activityPeriod })} />
      </View>
      {overview && !off ? <ProgressLine progress={overview.progress} /> : null}
      {query.isLoading && !overview ? <Loading /> : null}
      <View style={styles.error}>
        <Failure error={query.error} />
      </View>
      {off ? <Text style={styles.off}>{off}</Text> : null}
      {overview && !off ? <ActivityDownload projectId={project.id} settings={overview.settings} /> : null}
      {overview && !off && view === 'overview' ? <ActivityOverviewView project={project} overview={overview} onSignal={pick} /> : null}
      {view === 'overview' ? <InvalidReferences projectId={project.id} /> : null}
      {overview && !off && view === 'sessions' ? <ActivitySessionsView project={project} overview={overview} openId={openId ?? null} onOpen={open} /> : null}
      {!off && view === 'search' && !(query.isLoading && !overview) ? <ActivitySearchView project={project} period={period} overview={overview} onOpen={open} signal={signal ?? null} onSignal={pick} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: spacing.lg },
  content: { paddingBottom: spacing.xl },
  error: { paddingHorizontal: spacing.lg },
  off: { color: colors.textFaint, fontSize: 13, lineHeight: 19, padding: spacing.lg },
});
