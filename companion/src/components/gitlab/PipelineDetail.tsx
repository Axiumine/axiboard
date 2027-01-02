// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { NoticeBar } from '@/components/actions/parts';
import { usePullRefresh } from '@/components/PullRefresh';
import { deletePipelineAsk, durationText, errorTitle, jobCounts, noticeOf, PIPELINE_ACTION_COPY, pipelineActions, pipelineTitle, statusWords, type GitlabRef, type JobRow, type PipelineAction } from '@/gitlab/model';
import { editPipelines, reloadGitlab, setGitlabNotice, useGitlabNotice, usePipeline } from '@/gitlab/queries';
import { useGoneRow } from '@/overview/gone-rows';
import { relativeTime } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { askToDelete } from './ask-delete';
import { GitlabLink, Loading, openJob, openMergeRequest, s, StatusIcon } from './parts';

const KINDS: Record<PipelineAction, string> = { retry: 'retry-pipeline', cancel: 'cancel-pipeline' };

/**
 * A pipeline as GitLab's page shows it: its state, ref and commit, how long it took, and its jobs in their stages (a
 * job opens its log). Retry (the failed jobs) and Cancel where they apply. It is read again while it goes.
 */
export function PipelineDetail({ gitlabRef, id, title }: { gitlabRef: GitlabRef; id: number; title?: string }) {
  const online = useConnection((c) => c.status.state === 'online');
  const query = usePipeline(gitlabRef, id);
  const notice = useGitlabNotice(gitlabRef.projectId);
  const pull = usePullRefresh(() => (online ? reloadGitlab(gitlabRef) : undefined));
  const answer = query.data;
  const [isDeleted, setDeleted] = useState(false);
  useGoneRow(gitlabRef.projectId, { kind: 'run', repoPath: gitlabRef.folder, id }, isDeleted || (!!answer && !('pipeline' in answer) && answer.code === 'not-found'));

  if (!answer) {
    return (
      <View style={s.center}>
        <Stack.Screen options={{ title: title || `#${id}` }} />
        <Loading text="Reading the pipeline…" />
      </View>
    );
  }
  if (!('pipeline' in answer)) {
    return (
      <View style={s.center}>
        <Stack.Screen options={{ title: title || `#${id}` }} />
        <Text style={s.emptyTitle}>{errorTitle(answer.code)}</Text>
        <Text style={s.emptyText}>{answer.error || 'The pipeline could not be read.'}</Text>
        <Pressable onPress={() => query.refetch()} accessibilityRole="button">
          <Text style={s.link}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  const { pipeline, stages, summary } = answer;
  const actions = pipelineActions(pipeline);
  const run = (action: PipelineAction) => {
    const copy = PIPELINE_ACTION_COPY[action];
    Alert.alert(copy.title, `${pipelineTitle(pipeline)}\n\n${copy.text}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: copy.confirm,
        style: copy.destructive ? 'destructive' : 'default',
        onPress: async () => {
          setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: `${copy.title}…` });
          const result = await editPipelines(gitlabRef, { kind: KINDS[action], pipelineId: pipeline.id });
          setGitlabNotice(gitlabRef.projectId, noticeOf(result, 'Done.', 'GitLab did not do it.'));
        },
      },
    ]);
  };
  const remove = async () => {
    setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: 'Deleting the pipeline…' });
    const result = await editPipelines(gitlabRef, { kind: 'delete-pipeline', pipelineId: pipeline.id });
    setGitlabNotice(gitlabRef.projectId, noticeOf(result, 'The pipeline is deleted.', 'GitLab did not delete it.'));
    if (!result.ok) return;
    setDeleted(true);
    router.back();
  };
  const took = durationText(pipeline.duration);

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: `#${pipeline.id}` }} />
      <ScrollView refreshControl={pull} contentContainerStyle={styles.content}>
        <View style={styles.head}>
          <StatusIcon status={pipeline.status} size={22} />
          <View style={s.flex}>
            <Text style={styles.title}>{pipelineTitle(pipeline)}</Text>
            <Text style={s.faint}>
              {statusWords(pipeline.status)} · {relativeTime(pipeline.finishedAt ?? pipeline.startedAt ?? pipeline.createdAt)}
              {took ? ` · ${took}` : ''}
            </Text>
            <Text style={styles.ref}>
              {pipeline.ref}
              {pipeline.sha ? ` · ${pipeline.sha.slice(0, 8)}` : ''}
            </Text>
            {pipeline.user ? (
              <Text style={s.faint}>
                Started by {pipeline.user.username}
                {pipeline.source ? ` (${pipeline.source.replace(/_/g, ' ')})` : ''}
              </Text>
            ) : null}
            <Text style={s.faint}>
              {jobCounts(stages)}
              {summary ? ` · ${summary.total} tests${summary.failed ? `, ${summary.failed} failed` : ''}` : ''}
            </Text>
            {pipeline.yamlErrors ? <Text style={[s.faint, { color: colors.danger }]}>{pipeline.yamlErrors}</Text> : null}
          </View>
        </View>
        <View style={[s.buttons, styles.pad]}>
          {actions.map((action) => (
            <Pressable key={action} onPress={() => run(action)} disabled={!online} style={({ pressed }) => [s.button, action === 'cancel' && s.danger, pressed && s.pressed]} accessibilityRole="button">
              <Ionicons name={action === 'retry' ? 'refresh' : 'stop-circle-outline'} size={14} color={action === 'cancel' ? colors.danger : colors.textDim} />
              <Text style={[s.buttonText, action === 'cancel' && s.dangerText]}>{PIPELINE_ACTION_COPY[action].confirm}</Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() =>
              askToDelete(deletePipelineAsk(pipeline), () => {
                remove().catch(() => {});
              })
            }
            disabled={!online}
            style={({ pressed }) => [s.button, s.danger, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Delete the pipeline"
          >
            <Text style={[s.buttonText, s.dangerText]}>Delete</Text>
          </Pressable>
          {pipeline.mrIid ? (
            <Pressable onPress={() => openMergeRequest(gitlabRef, pipeline.mrIid ?? 0)} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
              <Ionicons name="git-pull-request" size={14} color={colors.textDim} />
              <Text style={s.buttonText}>!{pipeline.mrIid}</Text>
            </Pressable>
          ) : null}
          <GitlabLink url={pipeline.webUrl} />
        </View>
        {notice ? <NoticeBar notice={notice} onClose={() => setGitlabNotice(gitlabRef.projectId, null)} /> : null}
        {stages.map((stage) => (
          <View key={stage.name} style={styles.stage}>
            <View style={styles.stageHead}>
              <StatusIcon status={stage.status} size={15} />
              <Text style={s.sectionTitle}>{stage.name}</Text>
            </View>
            {stage.jobs.map((job) => (
              <JobLine key={job.id} job={job} onPress={() => openJob(gitlabRef, job.id, job.name)} />
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function JobLine({ job, onPress }: { job: JobRow; onPress: () => void }) {
  const took = durationText(job.duration);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.rowLine, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel={`${statusWords(job.status)}: job ${job.name}`}>
      <StatusIcon status={job.status} size={17} />
      <View style={s.flex}>
        <Text style={s.text} numberOfLines={1}>
          {job.name}
          {job.allowFailure && job.status === 'failed' ? ' (allowed to fail)' : ''}
        </Text>
        {job.downstream ? (
          <Text style={s.faint}>
            Starts pipeline #{job.downstream.id} ({statusWords(job.downstream.status).toLowerCase()})
          </Text>
        ) : null}
        {job.failureReason && job.status === 'failed' ? <Text style={s.faint}>{job.failureReason.replace(/_/g, ' ')}</Text> : null}
      </View>
      <Text style={s.faint}>{took}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 48 },
  pad: { marginHorizontal: spacing.lg, marginTop: spacing.md },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  title: { color: colors.text, fontSize: 17, fontWeight: '700', lineHeight: 24 },
  ref: { color: '#9aa0e0', fontSize: 12, marginTop: 3 },
  stage: { marginTop: spacing.lg },
  stageHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.xs },
});
