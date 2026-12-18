// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { usePullRefresh } from '@/components/PullRefresh';
import { TextPrompt } from '@/components/TextPrompt';
import {
  ACTION_LABELS, STOP_ALL, actionsOf, askOf, autopilotLine, canStopAll, groupsOf, inboxOf, jobLine, pauseRequest, proposalConfirmation, reportLines, requestFor, stateLine, takesText,
  LEVEL_LABELS, type JobAction,
} from '@/factory/model';
import { askFactory, factoryAction, useAskSupported, useFactorySupported, useFactoryState } from '@/factory/queries';
import type { Project } from '@/projects/model';
import { useMinute } from '@/projects/queries';
import type { FactoryAskAnswerDto, FactoryJobDto, FactoryRemoteAction } from '@axiboard/shared/remote/dto-factory';
import { colors, spacing } from '@/theme';
import { Section } from '../Section';
import { useTabScroll } from '../useTabScroll';

/** What the user is writing: words for a job (an answer, feedback, a reason), or a question to the factory. */
type Writing = { job: FactoryJobDto; action: JobAction } | 'ask' | null;

const PROMPTS: Readonly<Record<JobAction, { title: string; message?: string; confirm: string }>> = {
  answer: { title: 'Answer', confirm: 'Send' },
  feedback: { title: 'Send feedback', message: 'The builder works on it again.', confirm: 'Send' },
  reject: { title: 'Reject', message: 'Why? You can leave it empty.', confirm: 'Reject' },
  'approve-spec': { title: 'Approve the spec', confirm: 'Approve' },
  retry: { title: 'Retry', confirm: 'Retry' },
};

const openUrl = (url: string) => { if (/^https?:\/\//.test(url)) Linking.openURL(url).catch(() => {}); };

function Button({ label, onPress, disabled, danger }: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.button, disabled && styles.off, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}>
      <Text style={[styles.buttonText, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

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
          {actions.map((action) => <Button key={action} label={ACTION_LABELS[action]} disabled={busy} danger={action === 'reject'} onPress={() => onAction(job, action)} />)}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The Factory tab: the computer's software factory for the project, as far as the phone goes. What waits for you
 * (answer, feedback, approve a spec, reject, retry), the jobs by stage with their pull request, Pause or Resume and
 * Stop all, the autopilot (read only: it is switched, like every consent, on the computer), the report of what
 * happened while you were away, and Ask the factory. The computer says when something changed (factory-changed).
 */
export function FactoryTab({ project, active = true }: { project: Project; active?: boolean }) {
  const supported = useFactorySupported();
  const askable = useAskSupported();
  const query = useFactoryState(project.id, active);
  const scroll = useTabScroll(project.id, 'factory');
  const pull = usePullRefresh(() => query.refetch());
  const now = useMinute();
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState<Writing>(null);
  const [asked, setAsked] = useState<FactoryAskAnswerDto | null>(null);

  if (!supported) {
    return <View style={styles.page}><Text style={styles.empty}>The computer does not offer the Factory tab. Update Axiboard on it.</Text></View>;
  }

  const send = async (action: FactoryRemoteAction) => {
    setBusy(true);
    try {
      await factoryAction(project.id, action);
    } catch (err: any) {
      Alert.alert('That did not work', err.message);
    } finally {
      setBusy(false);
    }
  };

  const choose = (job: FactoryJobDto, action: JobAction) => (takesText(action) ? setWriting({ job, action }) : send(requestFor(job, action)));
  const stopAll = () => Alert.alert('Stop everything?', 'Every job of this project stops, and the factory is paused. A stopped job can be retried.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Stop all', style: 'destructive', onPress: () => { send(STOP_ALL); } },
  ]);
  // The judge's label is only a label: the user reads and confirms what the engine says the action does.
  const confirmProposal = (proposal: NonNullable<FactoryAskAnswerDto['proposal']>) => {
    const { title, message } = proposalConfirmation(proposal);
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Run it', onPress: () => { send(proposal.action as FactoryRemoteAction); setAsked(null); } },
    ]);
  };
  const ask = async (text: string) => {
    setBusy(true);
    try {
      setAsked(await askFactory(project.id, text));
    } catch (err: any) {
      Alert.alert('That did not work', err.message);
    } finally {
      setBusy(false);
    }
  };

  const state = query.data;
  const inbox = state ? inboxOf(state.jobs) : [];
  const groups = state ? groupsOf(state.jobs.filter((job) => !inbox.includes(job))) : [];
  const report = reportLines(state?.report);
  const prompt = writing && writing !== 'ask' ? PROMPTS[writing.action] : null;

  return (
    <ScrollView {...scroll} refreshControl={pull} contentContainerStyle={styles.content}>
      {query.isLoading && !state ? <ActivityIndicator color={colors.accent} style={styles.loading} /> : null}
      {query.error ? <Text style={styles.error}>{(query.error as Error).message}</Text> : null}
      {state ? (
        <>
          <Section title="Factory">
            <Text style={styles.status}>{stateLine(state)}</Text>
            <Text style={styles.meta}>{LEVEL_LABELS[state.level]} · {autopilotLine(state.autopilot)}</Text>
            {!state.enabled ? <Text style={styles.meta}>Turn the factory on from the Factory tab on the computer: it asks for your consent there.</Text> : null}
            {state.enabled ? (
              <View style={styles.actions}>
                <Button label={state.paused ? 'Resume' : 'Pause'} disabled={busy} onPress={() => { send(pauseRequest(!state.paused)); }} />
                <Button label="Stop all" danger disabled={busy || !canStopAll(state.jobs)} onPress={stopAll} />
                {askable ? <Button label="Ask the factory" disabled={busy} onPress={() => setWriting('ask')} /> : null}
              </View>
            ) : null}
          </Section>
          {asked ? (
            <Section title="Answer">
              <Text style={styles.answer}>{asked.answer}</Text>
              {asked.proposal ? <Text style={styles.answer}>{asked.proposal.description}</Text> : null}
              <View style={styles.actions}>
                {asked.proposal ? <Button label="Do it" disabled={busy} onPress={() => confirmProposal(asked.proposal as NonNullable<FactoryAskAnswerDto['proposal']>)} /> : null}
                <Button label="Dismiss" onPress={() => setAsked(null)} />
              </View>
            </Section>
          ) : null}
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
        </>
      ) : null}
      <TextPrompt
        visible={writing !== null}
        title={writing === 'ask' ? 'Ask the factory' : prompt?.title ?? ''}
        message={writing === 'ask' ? undefined : prompt?.message}
        placeholder={writing === 'ask' ? 'What happened to the last job?' : undefined}
        confirm={writing === 'ask' ? 'Ask' : prompt?.confirm ?? 'Send'}
        destructive={writing !== 'ask' && writing?.action === 'reject'}
        canSubmit={writing !== 'ask' && writing?.action === 'reject' ? undefined : (value) => value.trim() !== ''}
        onClose={() => setWriting(null)}
        onSubmit={(text) => {
          if (writing === 'ask') ask(text);
          else if (writing) send(requestFor(writing.job, writing.action, text));
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: spacing.lg },
  content: { paddingBottom: spacing.xl },
  loading: { marginTop: spacing.xl },
  empty: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  error: { color: colors.danger, fontSize: 13, padding: spacing.lg },
  status: { color: colors.text, fontSize: 16, fontWeight: '600' },
  meta: { color: colors.textFaint, fontSize: 12, marginTop: 2 },
  answer: { color: colors.text, fontSize: 14 },
  reportLine: { color: colors.textDim, fontSize: 13, paddingVertical: 2 },
  card: { paddingVertical: spacing.sm, gap: 2 },
  title: { color: colors.text, fontSize: 15 },
  ask: { color: colors.attention, fontSize: 13, marginTop: 4 },
  link: { color: colors.accent, fontSize: 13, marginTop: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  button: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: 8, backgroundColor: colors.raised },
  buttonText: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  off: { opacity: 0.4 },
  pressed: { opacity: 0.6 },
});
