// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { usePullRefresh } from '@/components/PullRefresh';
import { FixerAgent } from '@/components/agents/roster/FixerAgent';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { FailureCard } from '@/components/merge-queue/FailureCard';
import { LiveDashboard } from '@/components/merge-queue/LiveDashboard';
import { QueueGate } from '@/components/merge-queue/QueueGate';
import { QueueRows } from '@/components/merge-queue/QueueRows';
import { QueueSwitches } from '@/components/merge-queue/QueueSwitches';
import { queueGroups } from '@/merge-queue/model';
import { useMergeQueue, useMergeQueueSupported, useQueueRequest } from '@/merge-queue/queries';
import type { Project } from '@/projects/model';
import { useMinute } from '@/projects/queries';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { WITHDRAW_QUESTION, approvalText, checkText, headline, isUnreadable, landingText, mainFolderText, pendingOf, waitText } from '@axiboard/shared/merge-queue-text';
import type { MergeQueueRemoteAction, MergeQueueStateDto, QueueItem } from '@axiboard/shared/remote/dto-merge-queue';
import { Section } from '../Section';
import { useTabScroll } from '../useTabScroll';

type Act = (action: MergeQueueRemoteAction) => void;

/** What the queue does now, pause or resume, the push to approve, and why it does not move. */
function Status({ state, busy, act, turnOff, dashboard }: { state: MergeQueueStateDto; busy: boolean; act: Act; turnOff: () => void; dashboard?: () => void }) {
  const landing = landingText(state);
  // The yes is for the commits named above the button.
  const pending = state.drain === 'awaiting-approval' ? pendingOf(state.items) : null;
  return (
    <Section title={`Merge queue of ${state.repository ?? ''}`}>
      <Text style={styles.text}>{headline(state)}</Text>
      {landing === null ? null : <Text style={styles.note}>{landing}</Text>}
      {pending ? <Text style={styles.text}>{approvalText(pending)}</Text> : null}
      {state.problem ? <Text style={styles.error}>{state.problem}</Text> : null}
      {state.mainFolder ? <Text style={styles.note}>{mainFolderText(state.mainFolder)}</Text> : null}
      <View style={styles.buttons}>
        {pending ? <FactoryButton label={`Approve and land on ${state.target}`} disabled={busy} onPress={() => act({ op: 'approve', entryIds: pending.map((item) => item.id) })} /> : null}
        {state.drain === 'stopped' ? <FactoryButton label="Try again" disabled={busy} onPress={() => act({ op: 'resume' })} /> : null}
        {isUnreadable(state) ? null : <FactoryButton label={state.paused ? 'Resume' : 'Pause'} disabled={busy} onPress={() => act({ op: state.paused ? 'resume' : 'pause' })} />}
        {dashboard && !state.ownEngine ? <FactoryButton label="Live dashboard" disabled={busy} onPress={dashboard} /> : null}
      </View>
      <QueueSwitches state={state} busy={busy} onAutoFixer={(on) => act({ op: 'auto-fixer', on })} onTurnOff={turnOff} />
    </Section>
  );
}

function Entries({ project, state, busy, act }: { project: Project; state: MergeQueueStateDto; busy: boolean; act: Act }) {
  const now = useMinute();
  const { items, check } = state;
  const { rejected, verifying, queued, landed } = queueGroups(items);
  const waits = (item: QueueItem) => waitText(item, items);
  const withdraw = (entryId: string) =>
    Alert.alert('Withdraw', WITHDRAW_QUESTION, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Withdraw', style: 'destructive', onPress: () => act({ op: 'cancel', entryId }) },
    ]);
  return (
    <>
      {rejected.length ? (
        <Section title="Rejected">
          {rejected.map((item) => (
            <FailureCard key={item.id} item={item} project={project} folder={state.repository} now={now} busy={busy} act={act} withdraw={withdraw} />
          ))}
        </Section>
      ) : null}
      {check || verifying.length ? (
        <Section title="Being checked">
          {check
            ? checkText(check, items).map((line) => (
                <Text key={line} style={styles.note}>
                  {line}
                </Text>
              ))
            : null}
          <QueueRows items={verifying} project={project} now={now} />
        </Section>
      ) : null}
      {queued.length ? (
        <Section title="Waiting">
          <QueueRows items={queued} project={project} now={now} note={waits} withdraw={withdraw} busy={busy} />
        </Section>
      ) : null}
      {landed.length ? (
        <Section title="Landed recently">
          <QueueRows items={landed} project={project} now={now} />
        </Section>
      ) : null}
    </>
  );
}

/** What the computer had to say when the queue was turned on, until it is dismissed. */
function Warnings({ warnings, onDismiss }: { warnings: readonly string[]; onDismiss: () => void }) {
  if (!warnings.length) return null;
  return (
    <Section title="Turned on" action="Dismiss" onAction={onDismiss}>
      {warnings.map((warning) => (
        <Text key={warning} style={styles.text}>
          {warning}
        </Text>
      ))}
    </Section>
  );
}

/**
 * The Queue tab, as on the desktop: turning the queue on and off, the commits the project's sessions sent, their checks
 * and what landed, with what can be done about them, and the program's own live dashboard.
 */
export function QueueTab({ project, active = true }: { project: Project; active?: boolean }) {
  const supported = useMergeQueueSupported();
  const queue = useMergeQueue(project.id, active);
  const scroll = useTabScroll(project.id, 'queue');
  const pull = usePullRefresh(() => queue.refetch());
  const { busy, error, run } = useQueueRequest(project.id);
  const [warnings, setWarnings] = useState<readonly string[]>([]);
  const canWatch = useCapability('open-merge-queue-dashboard');
  const [watching, setWatching] = useState(false);
  const act: Act = (action) => {
    void run('merge-queue-action', [action]);
  };

  if (!supported) {
    return (
      <View style={styles.page}>
        <Text style={styles.note}>The computer does not offer the merge queue to phones. Update Axiboard on it.</Text>
      </View>
    );
  }

  const state = queue.data;
  return (
    <ScrollView {...scroll} refreshControl={pull} contentContainerStyle={styles.content}>
      {queue.isLoading && !state ? <ActivityIndicator color={colors.accent} style={styles.loading} /> : null}
      {queue.error ? <Text style={[styles.error, styles.inset]}>{queue.error.message}</Text> : null}
      {error ? (
        <Text style={[styles.error, styles.inset]} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {state && !state.enabled ? <QueueGate project={project} state={state} onTurnedOn={setWarnings} /> : null}
      {state?.enabled ? (
        <>
          <Warnings warnings={warnings} onDismiss={() => setWarnings([])} />
          <Status
            state={state}
            busy={busy}
            act={act}
            turnOff={() => {
              void run('deactivate-merge-queue');
            }}
            dashboard={canWatch ? () => setWatching(true) : undefined}
          />
          {watching && active ? <LiveDashboard projectId={project.id} onClose={() => setWatching(false)} /> : null}
          <FixerAgent projectId={project.id} />
          <Entries project={project} state={state} busy={busy} act={act} />
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: spacing.lg },
  content: { paddingBottom: spacing.xl },
  inset: { paddingHorizontal: spacing.lg },
  loading: { marginVertical: spacing.md },
  text: { color: colors.text, fontSize: 14, lineHeight: 20 },
  note: { color: colors.textDim, fontSize: 13, lineHeight: 19, paddingTop: spacing.xs },
  error: { color: colors.danger, fontSize: 13, paddingVertical: spacing.sm },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingTop: spacing.sm },
});
