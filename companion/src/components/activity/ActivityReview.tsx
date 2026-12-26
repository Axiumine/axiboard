// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { REVIEW_CONFIRM, conversationOpens, reviewRow, type PickedSignal } from '@/activity/model';
import { reviewActivity } from '@/activity/queries';
import type { Project } from '@/projects/model';
import { useOpenSession } from '@/projects/open-session';
import { allSignals, signalText } from '@axiboard/shared/activity-text';
import type { ActivityOverview } from '@axiboard/shared/activity-types';
import { Section } from '../project/Section';
import { ActivityButton, Empty, Line, Note, activityStyles } from './ActivityParts';

/** The signals the actions say by themselves (a tap on one shows its actions in the search), and the reviews of the harness done on them, with the button that starts one. */
export function ActivityReview({ project, overview, onSignal }: { project: Project; overview: ActivityOverview; onSignal: (signal: PickedSignal) => void }) {
  const openSession = useOpenSession();
  const [busy, setBusy] = useState(false);
  const { reviews } = overview;
  const signals = allSignals(overview);

  const start = async () => {
    setBusy(true);
    try {
      openSession(await reviewActivity(project.id));
    } catch (err) {
      Alert.alert('The review did not start', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const ask = () => Alert.alert(REVIEW_CONFIRM.title, REVIEW_CONFIRM.message, [
    { text: 'Cancel', style: 'cancel' },
    { text: REVIEW_CONFIRM.confirm, onPress: () => { void start(); } },
  ]);

  return (
    <>
      <Section title="Signals">
        {signals.length ? signals.map((signal) => {
          const { subject, detail } = signalText(signal);
          const { kind } = signal;
          return <Line key={`${kind}:${signal.subject}`} title={subject} detail={detail} mono={kind === 'repeated-command' || kind === 'reread-file'} onPress={() => onSignal({ kind, subject: signal.subject })} />;
        }) : <Empty>Nothing stands out yet.</Empty>}
        <Note>Counted from the actions, with no model: what they show, not a verdict.</Note>
        <View style={activityStyles.actions}>
          <ActivityButton label="Review the sessions" busy={busy} onPress={ask} />
        </View>
      </Section>
      {reviews.length ? (
        <Section title="Reviews of the harness">
          {reviews.map((review) => {
            const { title, detail } = reviewRow(review);
            const todos = review.todos.map(({ done, text }) => `${done ? '✓' : '○'} ${text}`).join('\n');
            return (
              <Line
                key={review.id}
                title={title}
                detail={todos ? `${detail}\n${todos}` : detail}
                onPress={conversationOpens(project, review.sessionId) ? () => openSession(review.sessionId) : undefined}
              />
            );
          })}
        </Section>
      ) : null}
    </>
  );
}
