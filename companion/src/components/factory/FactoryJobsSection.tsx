// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { TextPrompt } from '@/components/TextPrompt';
import { ACTION_LABELS, actionsOf, askOf, groupsOf, inboxOf, jobLine, reportLines, requestFor, takesText, type JobAction } from '@/factory/model';
import { useFactorySend } from '@/factory/queries';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import type { FactoryJobDto, FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';
import { FactoryButton } from './FactoryButton';

/** What the user is writing: the words of an answer, feedback or a reason for one job. */
type Writing = { job: FactoryJobDto; action: JobAction } | null;

const PROMPTS: Readonly<Record<JobAction, { title: string; message?: string; confirm: string }>> = {
  answer: { title: 'Answer', confirm: 'Send' },
  feedback: { title: 'Send feedback', message: 'The builder works on it again.', confirm: 'Send' },
  reject: { title: 'Reject', message: 'Why? You can leave it empty.', confirm: 'Reject' },
  'approve-spec': { title: 'Approve the spec', confirm: 'Approve' },
  retry: { title: 'Retry', confirm: 'Retry' },
};

const openUrl = (url: string) => { if (/^https?:\/\//.test(url)) Linking.openURL(url).catch(() => {}); };

/** One job: its title and line, what it asks of the user, its pull request, and the actions it offers. */
function JobCard({ job, now, busy, onAction }: { job: FactoryJobDto; now: number; busy: boolean; onAction: (job: FactoryJobDto, action: JobAction) => void }) {
  const asks = askOf(job);
  const actions = actionsOf(job);
  return (
    <View style={styles.card}>
      <Text style={styles.title} numberOfLines={2}>{job.title}</Text>
      <Text style={styles.meta}>{jobLine(job, now)}{job.active ? ' · running' : ''}</Text>
      {asks.map((line) => <Text key={line} style={styles.ask}>{line}</Text>)}
      {job.prUrl ? (
        <Pressable onPress={() => openUrl(job.prUrl as string)} accessibilityRole="link" hitSlop={6}>
          <Text style={styles.link}>Pull request #{job.prNumber}</Text>
        </Pressable>
      ) : null}
      {actions.length ? (
        <View style={styles.actions}>
          {actions.map((action) => <FactoryButton key={action} label={ACTION_LABELS[action]} disabled={busy} danger={action === 'reject'} onPress={() => onAction(job, action)} />)}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The jobs of the Factory tab: the report of what happened while you were away, what waits for you (answer, feedback, approve a
 * spec, reject, retry) and the jobs by stage with their pull request. This is the part the inbox and the board of the desktop are.
 */
export function FactoryJobsSection({ project, state, now }: { project: Project; state: FactoryStateDto; now: number }) {
  const { busy, send } = useFactorySend(project.id);
  const [writing, setWriting] = useState<Writing>(null);
  const inbox = inboxOf(state.jobs);
  const groups = groupsOf(state.jobs.filter((job) => !inbox.includes(job)));
  const report = reportLines(state.report);
  const prompt = writing ? PROMPTS[writing.action] : null;
  const choose = (job: FactoryJobDto, action: JobAction) => (takesText(action) ? setWriting({ job, action }) : send(requestFor(job, action)));

  return (
    <>
      {report.length ? (
        <Section title="While you were away">
          {report.map((line) => <Text key={line} style={styles.reportLine}>{line}</Text>)}
        </Section>
      ) : null}
      {inbox.length ? (
        <Section title={`Needs you · ${inbox.length}`}>
          {inbox.map((job) => <JobCard key={job.id} job={job} now={now} busy={busy} onAction={choose} />)}
        </Section>
      ) : null}
      {groups.map((group) => (
        <Section key={group.key} title={`${group.label} · ${group.jobs.length + group.more}`}>
          {group.jobs.map((job) => <JobCard key={job.id} job={job} now={now} busy={busy} onAction={choose} />)}
          {group.more ? <Text style={styles.meta}>and {group.more} more on the computer</Text> : null}
        </Section>
      ))}
      {!state.jobs.length && state.enabled ? <Text style={styles.empty}>No jobs yet. Mark work on the computer, or turn the autopilot on.</Text> : null}
      <TextPrompt
        visible={writing !== null}
        title={prompt?.title ?? ''}
        message={prompt?.message}
        confirm={prompt?.confirm ?? 'Send'}
        destructive={writing?.action === 'reject'}
        canSubmit={writing?.action === 'reject' ? undefined : (value) => value.trim() !== ''}
        onClose={() => setWriting(null)}
        onSubmit={(text) => { if (writing) send(requestFor(writing.job, writing.action, text)); }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  empty: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  meta: { color: colors.textFaint, fontSize: 12, marginTop: 2 },
  reportLine: { color: colors.textDim, fontSize: 13, paddingVertical: 2 },
  card: { paddingVertical: spacing.sm, gap: 2 },
  title: { color: colors.text, fontSize: 15 },
  ask: { color: colors.attention, fontSize: 13, marginTop: 4 },
  link: { color: colors.accent, fontSize: 13, marginTop: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
});
