// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { proposalConfirmation } from '@/factory/model';
import { askFactory, useAskSupported } from '@/factory/queries';
import { colors, spacing } from '@/theme';
import type { FactoryActionAnswer, FactoryAskAnswerDto, FactoryRemoteAction } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';
import { FactoryButton } from './FactoryButton';
import { FactoryWordsSheet } from './FactoryWordsSheet';

/**
 * Ask the factory: a question in plain words, and an answer that may propose one action. The action runs only when the user
 * confirms what the engine says it does (never the judge's label). `button` is the button that asks; `answer` is the card under it.
 */
export function useFactoryAsk(projectId: string, send: (action: FactoryRemoteAction) => Promise<FactoryActionAnswer | null>, busy: boolean) {
  const supported = useAskSupported();
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState<FactoryAskAnswerDto | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The judge's label is only a label: the user reads and confirms what the engine says the action does.
  const confirmProposal = (proposal: NonNullable<FactoryAskAnswerDto['proposal']>) => {
    const { title, message } = proposalConfirmation(proposal);
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Run it', onPress: () => { void send(proposal.action as FactoryRemoteAction); setAsked(null); } },
    ]);
  };
  // The question box stays open with the words in it until the computer answered; its refusal is shown under the words.
  const ask = async (text: string) => {
    setWaiting(true);
    setError(null);
    try {
      setAsked(await askFactory(projectId, text));
      setAsking(false);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setWaiting(false);
    }
  };
  const closeAsk = () => { setError(null); setAsking(false); };

  const button = supported ? <FactoryButton label="Ask the factory" disabled={busy || waiting} onPress={() => setAsking(true)} /> : null;
  const answer = (
    <>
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
      {asking ? (
        <FactoryWordsSheet title="Ask the factory" placeholder="What happened to the last job?" confirm="Ask" error={error} busy={waiting} onSend={(text) => { void ask(text); }} onClose={closeAsk} />
      ) : null}
    </>
  );
  return { button, answer };
}

const styles = StyleSheet.create({
  answer: { color: colors.text, fontSize: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
});
