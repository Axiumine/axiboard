// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { SaveAsTrialButton } from '@/components/agents/away/SaveAsTrialButton';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { SentBy } from '@/components/merge-queue/QueueRows';
import type { RejectedItem } from '@/merge-queue/model';
import { readQueueLog } from '@/merge-queue/queries';
import { useOpenSession } from '@/projects/open-session';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { adviceText, fixText, rejectionText } from '@axiboard/shared/merge-queue-text';
import type { MergeQueueRemoteAction, QueueFailure } from '@axiboard/shared/remote/dto-merge-queue';

/** The check's output, read when asked for. */
function Log({ projectId, entryId, title }: { projectId: string; entryId: string; title: string }) {
  const [log, setLog] = useState<{ text: string; failed: boolean } | null>(null);
  const toggle = async () => {
    if (log) {
      setLog(null);
      return;
    }
    try {
      setLog({ text: (await readQueueLog(projectId, entryId)).text, failed: false });
    } catch (err) {
      setLog({ text: err instanceof Error ? err.message : String(err), failed: true });
    }
  };
  return (
    <>
      <Pressable
        onPress={() => {
          void toggle();
        }}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ expanded: !!log }}
        accessibilityLabel={`${log ? 'Hide' : 'Show'} the log of ${title}`}
      >
        <Text style={styles.link}>{log ? 'Hide the log' : 'Show the log'}</Text>
      </Pressable>
      {log?.failed ? <Text style={styles.error}>{log.text}</Text> : null}
      {log && !log.failed ? (
        <ScrollView style={styles.log} nestedScrollEnabled accessibilityLabel={`Output of the check of ${title}`}>
          <Text style={styles.logText} selectable>
            {log.text}
          </Text>
        </ScrollView>
      ) : null}
    </>
  );
}

function Why({ failure }: { failure: QueueFailure }) {
  return (
    <>
      <Text style={styles.text}>{rejectionText(failure.reason)}</Text>
      {failure.failedTest ? <Text style={styles.text}>Failed test: {failure.failedTest}</Text> : null}
      {failure.files.length ? <Text style={styles.text}>Files in conflict: {failure.files.join(', ')}</Text> : null}
      {failure.summary ? <Text style={styles.meta}>{failure.summary}</Text> : null}
    </>
  );
}

type Props = {
  item: RejectedItem;
  project: Project;
  /** The queue's repository; null while it is not known. */
  folder: string | null;
  now: number;
  busy: boolean;
  act: (action: MergeQueueRemoteAction) => void;
  withdraw: (entryId: string) => void;
};

/** A rejected commit: why, what failed, the check's output, and what can be done with it. */
export function FailureCard({ item, project, folder, now, busy, act, withdraw }: Props) {
  const openSession = useOpenSession();
  const { id, title, failure, sessionId, fix } = item;
  const fixer = fix?.sessionId;
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      <SentBy item={item} project={project} now={now} />
      <Why failure={failure} />
      <Text style={styles.meta}>{adviceText(item)}</Text>
      {fix ? <Text style={styles.text}>{fixText(fix)}</Text> : null}
      {failure.hasLog ? <Log projectId={project.id} entryId={id} title={title} /> : null}
      <View style={styles.buttons}>
        {fixer ? <FactoryButton label="Open the fixer" accessibilityLabel={`Open the fixer of ${title}`} onPress={() => openSession(fixer)} /> : null}
        {fix && !fixer ? <FactoryButton label="Start a fixer" accessibilityLabel={`Start a fixer for ${title}`} disabled={busy} onPress={() => act({ op: 'start-fixer', entryId: id })} /> : null}
        {sessionId ? <FactoryButton label="Open session" accessibilityLabel={`Open the session of ${title}`} onPress={() => openSession(sessionId)} /> : null}
        {failure.retry ? <FactoryButton label="Retry" accessibilityLabel={`Retry ${title}`} disabled={busy} onPress={() => act({ op: 'retry', entryId: id })} /> : null}
        <FactoryButton label="Withdraw" accessibilityLabel={`Withdraw ${title}`} danger disabled={busy} onPress={() => withdraw(id)} />
        {item.branch && folder ? <SaveAsTrialButton request={{ projectId: project.id, folder, head: item.branch, title }} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: spacing.md, gap: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  text: { color: colors.text, fontSize: 13 },
  meta: { color: colors.textFaint, fontSize: 12 },
  link: { color: colors.accent, fontSize: 15, paddingVertical: spacing.xs },
  error: { color: colors.danger, fontSize: 13 },
  log: { maxHeight: 280, backgroundColor: colors.surface, borderRadius: 6, padding: spacing.sm },
  logText: { color: colors.textDim, fontSize: 12, fontFamily: 'monospace' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingTop: spacing.xs },
});
