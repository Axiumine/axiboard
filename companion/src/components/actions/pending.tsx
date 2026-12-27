// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { errorTitle, type PendingJob } from '@/actions/model';
import { COLUMNS, DEFAULT_COLUMNS, loadColumns, reasonInfo, saveColumns, toggleColumn, waitedFor, type ColumnKey, type ReasonInfo } from '@/actions/pending';
import { usePendingJobs, type ActionsRef } from '@/actions/queries';
import { usePullRefresh } from '@/components/PullRefresh';
import { openInAppBrowser } from '@/components/pulls/PullRequestWebPage';
import { Sheet } from '@/components/Sheet';
import { colors, spacing } from '@/theme';
import { actionStyles as s, openJob, openRun, useNow } from './parts';

const COLORS: Record<ReasonInfo['bucket'], string> = {
  running: colors.running,
  failure: colors.danger,
  action: '#d9b45c',
  waiting: '#d9b45c',
  queued: colors.textDim,
  neutral: colors.textFaint,
};

const plural = (n: number, word: string) => (n === 1 ? `${n} ${word}` : `${n} ${word}s`);

function subtitleOf(jobs: PendingJob[]): string {
  const stuck = jobs.filter((j) => reasonInfo(j.reason).stuck).length;
  const waiting = `${plural(jobs.length, 'job')} waiting`;
  return stuck ? `${waiting}, ${stuck} will not start by themselves` : waiting;
}

type RowProps = { job: PendingJob; where: { owner: string; repo: string }; columns: ColumnKey[]; now: number; actionsRef: ActionsRef };

/** One waiting job: the chosen columns, one under the other. A tap opens the job (or the run). */
function Row({ job, where, columns, now, actionsRef }: RowProps) {
  const has = (key: ColumnKey) => columns.includes(key);
  const reason = reasonInfo(job.reason);
  const details = [has('workflow') && job.workflow, has('branch') && job.branch, has('event') && job.event, has('actor') && job.actor, has('state') && job.state, has('repository') && where.repo, has('owner') && where.owner].filter(Boolean).join(' · ');
  const open = () => (job.jobId ? openJob(actionsRef, job.runId, job.jobId, job.job) : openRun(actionsRef, job.runId, job.title));
  return (
    <Pressable onPress={open} style={({ pressed }) => [s.rowLine, pressed && s.pressed]} accessibilityRole="button">
      <View style={s.flex}>
        {has('job') ? (
          <Text style={s.text} numberOfLines={2}>
            {job.job || '(whole run)'}
          </Text>
        ) : null}
        {has('title') && job.title ? (
          <Text style={s.faint} numberOfLines={2}>
            {job.title}
          </Text>
        ) : null}
        {has('reason') ? <Text style={[s.faint, { color: COLORS[reason.bucket] }]}>● {reason.text}</Text> : null}
        {has('reason') && reason.stuck ? <Text style={s.faint}>{reason.hint}</Text> : null}
        {details ? <Text style={s.faint}>{details}</Text> : null}
        {has('labels') && job.labels.length ? <Text style={s.mono}>{job.labels.join(', ')}</Text> : null}
      </View>
      {has('waiting') ? <Text style={s.faint}>{waitedFor(job.since, now)}</Text> : null}
      {has('link') ? (
        <Pressable onPress={() => openInAppBrowser(job.url)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Open on GitHub in the browser">
          <Ionicons name="globe-outline" size={19} color={colors.textDim} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

/** Pending jobs, as on the desktop: what has not started, how long it has waited and why, the columns chosen. */
export function PendingView({ actionsRef }: { actionsRef: ActionsRef }) {
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const pending = usePendingJobs(actionsRef, focused);
  const pull = usePullRefresh(() => pending.refetch());
  const now = useNow(1000);
  const [columns, setColumns] = useState(loadColumns);
  const [choosing, setChoosing] = useState(false);
  const keep = (next: ColumnKey[]) => {
    setColumns(next);
    saveColumns(next);
  };
  const answer = pending.data;

  let body;
  if (!answer) {
    body = (
      <View style={s.loading}>
        <ActivityIndicator color={colors.accent} />
        <Text style={s.emptyText}>Reading the waiting jobs…</Text>
      </View>
    );
  } else if (!answer.ok) {
    body = (
      <View style={s.loading}>
        <Text style={s.emptyTitle}>{errorTitle(answer.code)}</Text>
        <Text style={s.emptyText}>{answer.error || 'Not connected to the computer.'}</Text>
        <Pressable onPress={() => pending.refetch()} accessibilityRole="button">
          <Text style={s.link}>Try again</Text>
        </Pressable>
      </View>
    );
  } else {
    body = (
      <>
        {answer.truncated ? <Text style={[s.faint, styles.pad]}>Only the newest {plural(answer.runs, 'unfinished run')} are looked at.</Text> : null}
        {answer.runnersComplete ? null : <Text style={[s.faint, styles.pad]}>Some runners could not be read (GitHub shows them to the admins of the repository and of its organization), so a job no known runner takes shows as “Runners not readable”.</Text>}
        {answer.jobs.length ? answer.jobs.map((job) => <Row key={job.key} job={job} where={answer} columns={columns} now={now} actionsRef={actionsRef} />) : <Text style={[s.emptyText, styles.pad]}>No job is waiting.</Text>}
      </>
    );
  }

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: 'Pending jobs' }} />
      <View style={styles.head}>
        <Text style={[s.faint, s.flex]}>{answer?.ok ? subtitleOf(answer.jobs) : 'Jobs waiting to start, and why'}</Text>
        <Pressable onPress={() => setChoosing(true)} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
          <Text style={s.buttonText}>Columns</Text>
        </Pressable>
      </View>
      <ScrollView refreshControl={pull}>{body}</ScrollView>
      <Sheet visible={choosing} title="Columns" onClose={() => setChoosing(false)}>
        {COLUMNS.map((c) => (
          <Pressable key={c.key} onPress={() => keep(toggleColumn(columns, c.key))} style={({ pressed }) => [styles.choice, pressed && s.pressed]} accessibilityRole="checkbox" accessibilityState={{ checked: columns.includes(c.key) }}>
            <Ionicons name={columns.includes(c.key) ? 'checkbox' : 'square-outline'} size={19} color={colors.textDim} />
            <Text style={s.text}>{c.label}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => keep(DEFAULT_COLUMNS)} style={styles.choice} accessibilityRole="button">
          <Text style={s.link}>Reset</Text>
        </Pressable>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  pad: { padding: spacing.lg },
  choice: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingVertical: 10 },
});
