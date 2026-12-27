// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { NoticeBar } from '@/components/actions/parts';
import { SwitchRow } from '@/components/form';
import { usePullRefresh } from '@/components/PullRefresh';
import { noticeOf, type GitlabRef, type PipelineSchedule } from '@/gitlab/model';
import { editPipelines, reloadGitlab, setGitlabNotice, useGitlabNotice, useSchedules } from '@/gitlab/queries';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { Loading, openPipeline, openScheduleForm, partStyles as p, Problem, s, StatusIcon } from './parts';

export const shortRef = (ref: string) => ref.replace(/^refs\/(?:heads|tags)\//, '');

function nextRun(schedule: PipelineSchedule): string {
  if (!schedule.active || !schedule.nextRunAt) return 'Not planned';
  return `Next run ${new Date(schedule.nextRunAt).toLocaleString()}`;
}

function ScheduleCard({ schedule, gitlabRef, online }: { schedule: PipelineSchedule; gitlabRef: GitlabRef; online: boolean }) {
  const send = async (title: string, params: Record<string, unknown>) => {
    setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: `${title}…` });
    const result = await editPipelines(gitlabRef, { ...params, scheduleId: schedule.id });
    setGitlabNotice(gitlabRef.projectId, noticeOf(result, 'Done.', 'GitLab did not do it.'));
  };
  const remove = () =>
    Alert.alert('Delete schedule?', `Delete the schedule "${schedule.description}"? Its pipelines stay.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => send('Deleting the schedule', { kind: 'schedule-delete' }) },
    ]);
  const button = (label: string, onPress: () => void, disabled = false, danger = false) => (
    <Pressable onPress={onPress} disabled={!online || disabled} style={({ pressed }) => [s.button, danger && s.danger, (pressed || disabled) && s.pressed]} accessibilityRole="button">
      <Text style={[s.buttonText, danger && s.dangerText]}>{label}</Text>
    </Pressable>
  );
  const last = schedule.lastPipeline;
  return (
    <View style={styles.card}>
      <Text style={p.title}>{schedule.description}</Text>
      <Text style={p.meta}>
        {shortRef(schedule.ref)} · {schedule.cron} ({schedule.timezone})
      </Text>
      <Text style={p.meta}>
        {nextRun(schedule)} · Owner: {schedule.owner?.username ?? 'nobody'}
      </Text>
      {last ? (
        <Pressable onPress={() => openPipeline(gitlabRef, last.id)} style={styles.last} accessibilityRole="button">
          <StatusIcon status={last.status} size={13} />
          <Text style={s.link}>#{last.id}</Text>
        </Pressable>
      ) : (
        <Text style={p.meta}>No pipeline yet</Text>
      )}
      <SwitchRow label="Active" value={schedule.active} disabled={!online} onChange={(active) => send('Saving the schedule', { kind: 'schedule-edit', active })} />
      <View style={s.buttons}>
        {button('Run now', () => send('Running the schedule', { kind: 'schedule-run' }), !schedule.active)}
        {button('Edit', () => openScheduleForm(gitlabRef, schedule.id))}
        {button('Take ownership', () => send('Taking the schedule', { kind: 'schedule-take-ownership' }))}
        {button('Delete', remove, false, true)}
      </View>
    </View>
  );
}

/** The project's pipeline schedules: run now, turn on and off, edit, take over, delete, and make a new one. */
export function Schedules({ gitlabRef }: { gitlabRef: GitlabRef }) {
  const online = useConnection((c) => c.status.state === 'online');
  const query = useSchedules(gitlabRef);
  const notice = useGitlabNotice(gitlabRef.projectId);
  const pull = usePullRefresh(() => (online ? reloadGitlab(gitlabRef) : undefined));
  const pages = query.data?.pages;
  const items = useMemo(() => (pages ?? []).flatMap((page) => ('items' in page ? page.items : [])), [pages]);
  return (
    <ScrollView style={s.screen} contentContainerStyle={styles.content} refreshControl={pull}>
      <Pressable onPress={() => openScheduleForm(gitlabRef)} disabled={!online} style={({ pressed }) => [s.button, s.primary, styles.add, pressed && s.pressed]} accessibilityRole="button">
        <Text style={[s.buttonText, s.primaryText]}>New schedule</Text>
      </Pressable>
      {notice ? <NoticeBar notice={notice} onClose={() => setGitlabNotice(gitlabRef.projectId, null)} /> : null}
      {query.error && !items.length ? <Problem title="Schedules" text={query.error.message} onRetry={() => query.refetch()} /> : null}
      {!query.error && !pages ? <Loading text="Reading the schedules…" /> : null}
      {pages && !items.length && !query.error ? <Text style={styles.empty}>There are no pipeline schedules.</Text> : null}
      {items.map((schedule) => (
        <ScheduleCard key={schedule.id} schedule={schedule} gitlabRef={gitlabRef} online={online} />
      ))}
      {query.hasNextPage ? (
        <Pressable onPress={() => query.fetchNextPage()} style={p.more} accessibilityRole="button">
          <Text style={s.link}>Show more</Text>
        </Pressable>
      ) : null}
      <Text style={styles.foot}>Schedules run on GitLab, also while the computer is off.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 48 },
  add: { alignSelf: 'flex-start', marginHorizontal: spacing.lg, marginVertical: spacing.sm },
  card: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.xs },
  last: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  empty: { color: colors.textFaint, fontSize: 13, textAlign: 'center', padding: spacing.xl },
  foot: { color: colors.textFaint, fontSize: 12, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
});
