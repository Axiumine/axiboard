// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { TextPrompt } from '@/components/TextPrompt';
import { LEVEL_LABELS, STOP_ALL, autopilotLine, canStopAll, pauseRequest, proposalConfirmation, stateLine } from '@/factory/model';
import { askFactory, useAskSupported, useFactorySend } from '@/factory/queries';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import type { FactoryAskAnswerDto, FactoryRemoteAction, FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';
import { FactoryButton } from './FactoryButton';

/**
 * The top of the Factory tab: how the factory is (off, paused, running), Pause or Resume and Stop all, and Ask the factory with its
 * answer. This is the part the run bar of the desktop is: its slots, quota, autonomy and consents are added here.
 */
export function FactoryRunSection({ project, state }: { project: Project; state: FactoryStateDto }) {
  const askable = useAskSupported();
  const { busy, send } = useFactorySend(project.id);
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState<FactoryAskAnswerDto | null>(null);
  const [waiting, setWaiting] = useState(false);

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
    setWaiting(true);
    try {
      setAsked(await askFactory(project.id, text));
    } catch (err: any) {
      Alert.alert('That did not work', err.message);
    } finally {
      setWaiting(false);
    }
  };

  return (
    <>
      <Section title="Factory">
        <Text style={styles.status}>{stateLine(state)}</Text>
        <Text style={styles.meta}>{LEVEL_LABELS[state.level]} · {autopilotLine(state.autopilot)}</Text>
        {!state.enabled ? <Text style={styles.meta}>Turn the factory on from the Factory tab on the computer: it asks for your consent there.</Text> : null}
        {state.enabled ? (
          <View style={styles.actions}>
            <FactoryButton label={state.paused ? 'Resume' : 'Pause'} disabled={busy} onPress={() => { send(pauseRequest(!state.paused)); }} />
            <FactoryButton label="Stop all" danger disabled={busy || !canStopAll(state.jobs)} onPress={stopAll} />
            {askable ? <FactoryButton label="Ask the factory" disabled={busy || waiting} onPress={() => setAsking(true)} /> : null}
          </View>
        ) : null}
      </Section>
      {asked ? (
        <Section title="Answer">
          <Text style={styles.answer}>{asked.answer}</Text>
          {asked.proposal ? <Text style={styles.answer}>{asked.proposal.description}</Text> : null}
          <View style={styles.actions}>
            {asked.proposal ? <FactoryButton label="Do it" disabled={busy} onPress={() => confirmProposal(asked.proposal as NonNullable<FactoryAskAnswerDto['proposal']>)} /> : null}
            <FactoryButton label="Dismiss" onPress={() => setAsked(null)} />
          </View>
        </Section>
      ) : null}
      <TextPrompt
        visible={asking}
        title="Ask the factory"
        placeholder="What happened to the last job?"
        confirm="Ask"
        canSubmit={(value) => value.trim() !== ''}
        onClose={() => setAsking(false)}
        onSubmit={(text) => { ask(text); }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  status: { color: colors.text, fontSize: 16, fontWeight: '600' },
  meta: { color: colors.textFaint, fontSize: 12, marginTop: 2 },
  answer: { color: colors.text, fontSize: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
});
