// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every question that waits, with what the computer says of it: who asks, what
// would happen, each command and path in full, and until when. The words are
// the computer's. Allow waits a moment after the list changes, so that a second
// tap does not answer the question that slid up.
import { useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Confirmation } from '@axiboard/shared/remote/dto';
import { useSettled } from '@/components/confirmations/use-settled';
import { useConfirmations } from '@/confirmations/queries';
import { answerScreenQuestion } from '@/screen-yes/sign';
import { request } from '@/store/connection';
import { colors, spacing } from '@/theme';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

type CardProps = { question: Confirmation; busy: boolean; held: boolean; onAnswer: (yes: boolean) => void };

export function ConfirmationCard({ question, busy, held, onAnswer }: CardProps) {
  return (
    <View style={styles.card}>
      <Text style={styles.from}>{question.from} asks</Text>
      <Text style={styles.title}>{question.title}</Text>
      {question.details.map((detail, index) => (
        // The details of a question never change, and their labels may repeat.
        <View key={index}>
          <Text style={styles.label}>{detail.label}</Text>
          <Text style={styles.value} selectable>
            {detail.value}
          </Text>
        </View>
      ))}
      {question.where === 'signed' ? <Text style={styles.label}>Allow asks for your fingerprint or your face.</Text> : null}
      <Text style={styles.label}>No answer by {new Date(question.expiresAt).toLocaleTimeString()} counts as a no.</Text>
      <View style={styles.actions}>
        <Pressable onPress={() => onAnswer(false)} disabled={busy} style={[styles.button, styles.no]} accessibilityRole="button">
          <Text style={styles.buttonText}>{"Don't allow"}</Text>
        </Pressable>
        <Pressable onPress={() => onAnswer(true)} disabled={busy || held} style={[styles.button, styles.yes, held && styles.held]} accessibilityRole="button">
          <Text style={[styles.buttonText, styles.yesText]}>Allow</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Answers Axiboard's own questions. `held` while what is under the finger may have just got there; `layout` is what else moves them. */
export function useAnswerConfirmation(layout: string) {
  const [busy, setBusy] = useState(false);
  const [answered, setAnswered] = useState(0);
  const settled = useSettled(`${answered},${layout}`);

  const answer = async ({ id, where }: Confirmation, yes: boolean) => {
    setBusy(true);
    try {
      const result = where === 'signed' ? await answerScreenQuestion(id, yes) : await request('answer-confirmation', [id, yes]);
      if (result && !result.ok) Alert.alert('No longer open', 'This question was answered or closed already.');
    } catch (err) {
      Alert.alert('Could not answer', (err as Error).message);
    } finally {
      setBusy(false);
      setAnswered((count) => count + 1);
    }
  };
  return { busy, held: !settled, answer };
}

export function ConfirmationList() {
  const questions = useConfirmations();
  const insets = useSafeAreaInsets();
  const { busy, held, answer } = useAnswerConfirmation(questions.map((question) => question.id).join());

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.md }]}>
      {questions.length ? questions.map((question) => <ConfirmationCard key={question.id} question={question} busy={busy} held={held} onAnswer={(yes) => answer(question, yes)} />) : <Text style={styles.empty}>No question waits for your answer.</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, gap: spacing.md },
  empty: { color: colors.textFaint, textAlign: 'center', marginTop: spacing.xl },
  card: { backgroundColor: colors.surface, borderRadius: 10, padding: spacing.md, gap: spacing.sm },
  from: { color: colors.textDim, fontSize: 12 },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  label: { color: colors.textDim, fontSize: 12 },
  value: { color: colors.text, fontFamily: mono, fontSize: 13, lineHeight: 18, backgroundColor: colors.raised, borderRadius: 6, padding: spacing.sm, marginTop: 2 },
  actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xs },
  button: { flex: 1, borderRadius: 10, paddingVertical: spacing.md, alignItems: 'center' },
  no: { backgroundColor: colors.raised },
  yes: { backgroundColor: colors.running },
  held: { opacity: 0.45 },
  buttonText: { color: colors.text, fontSize: 17, fontWeight: '600' },
  yesText: { color: colors.onRunning },
});
