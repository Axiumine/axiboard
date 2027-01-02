// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack } from 'expo-router';
import { useMemo } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { NoticeBar } from '@/components/actions/parts';
import { mono } from '@/components/git/diff-style';
import { usePullRefresh } from '@/components/PullRefresh';
import { gitlabFile } from '@/downloads/ci';
import { DownloadButton } from '@/downloads/DownloadButton';
import { durationText, ERASE_JOB_ASK, errorTitle, isActive, isFinished, JOB_ACTION_COPY, jobActions, logLines, noticeOf, statusWords, type GitlabRef, type JobAction, type LogKind } from '@/gitlab/model';
import { editPipelines, reloadGitlab, setGitlabNotice, useGitlabNotice, useJob, useJobLog } from '@/gitlab/queries';
import { relativeTime } from '@/sessions/model';
import { useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { askToDelete } from './ask-delete';
import { JobArtifacts } from './JobArtifacts';
import { GitlabLink, Loading, openJob, openPipeline, s, StatusIcon } from './parts';

const LINE_COLORS: Record<LogKind, string> = { plain: colors.text, command: '#8fa7e8', section: colors.accent, error: colors.danger };

/**
 * A job as GitLab's page shows it: its state, runner and commit, and its log, read again every 5 s while the job goes.
 * Run again, Cancel and Run (a manual job) where they apply. A very long log shows its end (the computer keeps the
 * last 2 MB).
 */
export function JobDetail({ gitlabRef, id, title }: { gitlabRef: GitlabRef; id: number; title?: string }) {
  const online = useConnection((c) => c.status.state === 'online');
  const job = useJob(gitlabRef, id);
  const canDownload = useCapability('prepare-gitlab-download');
  const answer = job.data;
  const row = answer && 'job' in answer ? answer.job : null;
  const going = !!row && isActive(row.status);
  const log = useJobLog(gitlabRef, id, going);
  const notice = useGitlabNotice(gitlabRef.projectId);
  const pull = usePullRefresh(() => (online ? Promise.all([reloadGitlab(gitlabRef), log.refetch()]) : undefined));
  const text = log.data && 'text' in log.data ? log.data.text : null;
  const lines = useMemo(() => (text ? logLines(text) : []), [text]);

  if (!answer) {
    return (
      <View style={s.center}>
        <Stack.Screen options={{ title: title || 'Job' }} />
        <Loading text="Reading the job…" />
      </View>
    );
  }
  if (!row) {
    return (
      <View style={s.center}>
        <Stack.Screen options={{ title: title || 'Job' }} />
        <Text style={s.emptyTitle}>{errorTitle('code' in answer ? answer.code : undefined)}</Text>
        <Text style={s.emptyText}>{('error' in answer && answer.error) || 'The job could not be read.'}</Text>
        <Pressable onPress={() => job.refetch()} accessibilityRole="button">
          <Text style={s.link}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  const commit = 'commit' in answer ? answer.commit : null;
  const run = (action: JobAction) => {
    const copy = JOB_ACTION_COPY[action];
    Alert.alert(copy.title, `${row.name}\n\n${copy.text}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: copy.confirm,
        style: copy.destructive ? 'destructive' : 'default',
        onPress: async () => {
          setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: `${copy.title}…` });
          const result = await editPipelines(gitlabRef, { kind: action, jobId: row.id });
          setGitlabNotice(gitlabRef.projectId, noticeOf(result, 'Done.', 'GitLab did not do it.'));
          // A job run again is a new job: its page opens, as on GitLab.
          if (result.ok && action === 'retry-job' && result.jobId) openJob(gitlabRef, result.jobId, row.name);
        },
      },
    ]);
  };
  const remove = async (kind: 'erase-job' | 'delete-artifacts', doing: string) => {
    setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: doing });
    const result = await editPipelines(gitlabRef, { kind, jobId: row.id });
    setGitlabNotice(gitlabRef.projectId, noticeOf(result, 'Done.', 'GitLab did not do it.'));
  };
  const took = durationText(row.duration);

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: row.name }} />
      <ScrollView refreshControl={pull} contentContainerStyle={styles.content}>
        <View style={styles.head}>
          <StatusIcon status={row.status} size={22} />
          <View style={s.flex}>
            <Text style={styles.title}>{row.name}</Text>
            <Text style={s.faint}>
              {statusWords(row.status)}
              {row.stage ? ` · ${row.stage}` : ''} · {relativeTime(row.finishedAt ?? row.startedAt ?? row.createdAt)}
              {took ? ` · ${took}` : ''}
            </Text>
            {row.runner ? (
              <Text style={s.faint}>
                Runner: {row.runner.description || `#${row.runner.id}`}
                {row.tags.length ? ` · ${row.tags.join(', ')}` : ''}
              </Text>
            ) : null}
            {commit ? (
              <Text style={s.faint} numberOfLines={2}>
                {commit.shortId} {commit.title}
              </Text>
            ) : null}
            {row.failureReason && row.status === 'failed' ? <Text style={[s.faint, { color: colors.danger }]}>{row.failureReason.replace(/_/g, ' ')}</Text> : null}
            {row.erasedAt ? <Text style={s.faint}>Its log was erased {relativeTime(row.erasedAt)}.</Text> : null}
          </View>
        </View>
        <View style={[s.buttons, styles.pad]}>
          {jobActions(row).map((action) => (
            <Pressable key={action} onPress={() => run(action)} disabled={!online} style={({ pressed }) => [s.button, action === 'cancel-job' && s.danger, pressed && s.pressed]} accessibilityRole="button">
              <Ionicons name={action === 'cancel-job' ? 'stop-circle-outline' : action === 'play-job' ? 'play' : 'refresh'} size={14} color={action === 'cancel-job' ? colors.danger : colors.textDim} />
              <Text style={[s.buttonText, action === 'cancel-job' && s.dangerText]}>{JOB_ACTION_COPY[action].confirm}</Text>
            </Pressable>
          ))}
          {isFinished(row.status) && !row.erasedAt ? (
            <Pressable
              onPress={() =>
                askToDelete(ERASE_JOB_ASK, () => {
                  remove('erase-job', 'Erasing the job…').catch(() => {});
                })
              }
              disabled={!online}
              style={({ pressed }) => [s.button, s.danger, pressed && s.pressed]}
              accessibilityRole="button"
            >
              <Text style={[s.buttonText, s.dangerText]}>Erase</Text>
            </Pressable>
          ) : null}
          {row.pipelineId ? (
            <Pressable onPress={() => openPipeline(gitlabRef, row.pipelineId ?? 0)} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
              <Text style={s.buttonText}>Pipeline #{row.pipelineId}</Text>
            </Pressable>
          ) : null}
          {canDownload && online && text ? <DownloadButton prepare={gitlabFile(gitlabRef, row.id, 'log', row.name)} accessibilityLabel="Download the job's log" label="Log" style={s.button} textStyle={s.buttonText} /> : null}
          {canDownload && online && row.hasArchive ? <DownloadButton prepare={gitlabFile(gitlabRef, row.id, 'artifacts', `${row.name}-artifacts`)} accessibilityLabel="Download the job's artifacts" label="Artifacts" style={s.button} textStyle={s.buttonText} /> : null}
          <GitlabLink url={row.webUrl} />
        </View>
        {notice ? <NoticeBar notice={notice} onClose={() => setGitlabNotice(gitlabRef.projectId, null)} /> : null}
        <JobArtifacts
          job={row}
          disabled={!online}
          onDelete={() => {
            remove('delete-artifacts', 'Deleting the artifacts…').catch(() => {});
          }}
        />
        <View style={styles.logBox}>
          {log.data && !text ? <Text style={s.faint}>{('error' in log.data && log.data.error) || 'There is no log.'}</Text> : null}
          {!log.data ? <Loading text="Reading the log…" /> : null}
          {text && log.data && 'truncated' in log.data && log.data.truncated ? <Text style={s.faint}>Only the end of the log is shown.</Text> : null}
          {lines.length ? (
            <ScrollView horizontal nestedScrollEnabled>
              <View style={styles.log}>
                {lines.map((line, at) => (
                  <Text key={at} style={[styles.line, { color: LINE_COLORS[line.kind] }, line.kind === 'section' && styles.section]}>
                    {line.text || ' '}
                  </Text>
                ))}
              </View>
            </ScrollView>
          ) : null}
          {going ? <Text style={s.faint}>The job is running: the log follows along.</Text> : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 48 },
  pad: { marginHorizontal: spacing.lg, marginTop: spacing.md },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  title: { color: colors.text, fontSize: 17, fontWeight: '700', lineHeight: 24 },
  logBox: { marginHorizontal: spacing.sm, marginTop: spacing.lg, gap: spacing.xs },
  log: { backgroundColor: '#101015', borderRadius: 6, padding: spacing.sm, minWidth: '100%' },
  line: { fontFamily: mono, fontSize: 12, lineHeight: 17 },
  section: { fontWeight: '700', marginTop: 4 },
});
