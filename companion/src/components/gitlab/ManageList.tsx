// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { NoticeBar } from '@/components/actions/parts';
import { Chips, Field } from '@/components/form';
import { usePullRefresh } from '@/components/PullRefresh';
import { noticeOf, statusWords, type GitlabRef, type ProjectDeployment, type ProjectEnvironment, type ProjectRunner } from '@/gitlab/model';
import { editPipelines, reloadGitlab, setGitlabNotice, useGitlabNotice, useManageList } from '@/gitlab/queries';
import { relativeTime } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { GitlabLink, Loading, openJob, openPipeline, partStyles as p, Problem, s, StatusIcon } from './parts';

export type ManageSection = 'runners' | 'environments' | 'deployments';

const TITLES: Record<ManageSection, string> = { runners: 'Runners', environments: 'Environments', deployments: 'Deployments' };
const EMPTY: Record<ManageSection, string> = { runners: "No runner can take this project's jobs.", environments: 'There are no environments here.', deployments: 'There are no deployments here.' };
const STATES = [
  { key: 'available', label: 'Available' },
  { key: 'stopped', label: 'Stopped' },
] as const;

function RunnerCard({ runner }: { runner: ProjectRunner }) {
  const state = runner.paused ? 'paused' : runner.online ? 'online' : runner.status.replace(/_/g, ' ') || 'offline';
  return (
    <View style={styles.card}>
      <Text style={p.title}>{runner.description || `Runner ${runner.id}`}</Text>
      <Text style={p.meta}>
        {runner.type.replace(/_type$/, '').replace(/_/g, ' ')}
        {runner.shared ? ' · shared' : ''} · {state} · #{runner.id}
      </Text>
    </View>
  );
}

function EnvironmentCard({ environment, gitlabRef }: { environment: ProjectEnvironment; gitlabRef: GitlabRef }) {
  const online = useConnection((c) => c.status.state === 'online');
  const last = environment.lastDeployment;
  const stop = () =>
    Alert.alert('Stop environment?', `Stop the environment "${environment.name}"? Its stop job runs, if it has one.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Stop',
        style: 'destructive',
        onPress: async () => {
          setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: 'Stopping the environment…' });
          const result = await editPipelines(gitlabRef, { kind: 'environment-stop', environmentId: environment.id });
          setGitlabNotice(gitlabRef.projectId, noticeOf(result, 'Done.', 'GitLab did not do it.'));
        },
      },
    ]);
  const words = environment.state === 'stopped' ? 'Stopped' : last ? `Last deployment: ${last.ref}` : 'No deployment yet';
  return (
    <View style={styles.card}>
      <View style={styles.line}>
        {last ? <StatusIcon status={last.status} size={14} /> : null}
        <Text style={p.title}>
          {environment.name}
          {environment.tier ? ` (${environment.tier})` : ''}
        </Text>
      </View>
      <Text style={p.meta}>{words}</Text>
      <View style={s.buttons}>
        <GitlabLink url={environment.externalUrl} label="Open the environment" />
        {environment.state === 'available' ? (
          <Pressable onPress={stop} disabled={!online} style={({ pressed }) => [s.button, s.danger, pressed && s.pressed]} accessibilityRole="button">
            <Text style={[s.buttonText, s.dangerText]}>Stop</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function DeploymentCard({ deployment, gitlabRef }: { deployment: ProjectDeployment; gitlabRef: GitlabRef }) {
  const { jobId, pipelineId } = deployment;
  return (
    <View style={styles.card}>
      <View style={styles.line}>
        <StatusIcon status={deployment.status} size={14} />
        <Text style={p.title}>{deployment.environment}</Text>
      </View>
      <Text style={p.meta}>
        {statusWords(deployment.status)} · {deployment.ref} · {deployment.sha.slice(0, 8)}
      </Text>
      <Text style={p.meta}>
        {relativeTime(deployment.updatedAt ?? deployment.createdAt)}
        {deployment.user ? ` · ${deployment.user.username}` : ''}
      </Text>
      <View style={s.buttons}>
        {jobId === null ? null : (
          <Pressable onPress={() => openJob(gitlabRef, jobId, deployment.jobName ?? '')} accessibilityRole="button">
            <Text style={s.link}>{deployment.jobName ?? `Job #${jobId}`}</Text>
          </Pressable>
        )}
        {pipelineId === null ? null : (
          <Pressable onPress={() => openPipeline(gitlabRef, pipelineId)} accessibilityRole="button">
            <Text style={s.link}>Pipeline #{pipelineId}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

/** A Manage list of the Pipelines view: the runners, the environments (stop) or the deployments, with their filter. */
export function ManageList({ gitlabRef, section }: { gitlabRef: GitlabRef; section: ManageSection }) {
  const online = useConnection((c) => c.status.state === 'online');
  const [state, setState] = useState<'available' | 'stopped'>('available');
  const [typed, setTyped] = useState('');
  const [environment, setEnvironment] = useState('');
  const filter = section === 'environments' ? { state } : section === 'deployments' && environment ? { environment } : {};
  const query = useManageList(gitlabRef, section, filter);
  const notice = useGitlabNotice(gitlabRef.projectId);
  const pull = usePullRefresh(() => (online ? reloadGitlab(gitlabRef) : undefined));
  const pages = query.data?.pages;
  const items = (pages ?? []).flatMap<ProjectRunner | ProjectEnvironment | ProjectDeployment>((page) => ('items' in page ? page.items : []));

  const card = (item: (typeof items)[number]) => {
    if ('online' in item) return <RunnerCard key={item.id} runner={item} />;
    if ('externalUrl' in item) return <EnvironmentCard key={item.id} environment={item} gitlabRef={gitlabRef} />;
    return <DeploymentCard key={item.id} deployment={item} gitlabRef={gitlabRef} />;
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={styles.content} refreshControl={pull} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: TITLES[section] }} />
      {section === 'environments' ? (
        <View style={styles.pad}>
          <Chips items={STATES} selected={state} onSelect={setState} />
        </View>
      ) : null}
      {section === 'deployments' ? (
        <View style={styles.pad}>
          <Field value={typed} onChangeText={setTyped} onEndEditing={() => setEnvironment(typed.trim())} placeholder="Environment" autoCapitalize="none" autoCorrect={false} />
        </View>
      ) : null}
      {notice ? <NoticeBar notice={notice} onClose={() => setGitlabNotice(gitlabRef.projectId, null)} /> : null}
      {query.error && !items.length ? <Problem title={TITLES[section]} text={query.error.message} onRetry={() => query.refetch()} /> : null}
      {!query.error && !pages ? <Loading text="Reading…" /> : null}
      {pages && !items.length && !query.error ? <Text style={styles.empty}>{EMPTY[section]}</Text> : null}
      {items.map(card)}
      {query.hasNextPage ? (
        <Pressable onPress={() => query.fetchNextPage()} style={p.more} accessibilityRole="button">
          <Text style={s.link}>Show more</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 48 },
  pad: { marginHorizontal: spacing.lg, marginTop: spacing.sm },
  card: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  empty: { color: colors.textFaint, fontSize: 13, textAlign: 'center', padding: spacing.xl },
});
