// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { NO_ANSWER, answerKeys, isAnswered, pickOption, writeAnswer } from '@axiboard/shared/chat/answer-keys';
import type { Answer, Question } from '@axiboard/shared/chat/questions';
import { chrome, colors, spacing } from '@/theme';
import { MarkedText } from './FindMarks';
import { AnswerField, NotSent, useSendAnswer } from './SessionKeys';

/** One question to answer: its options, picked with a tap, and a field for any other answer. `at` names its texts for the chat's find. */
function Asking({ at, question, answer, disabled, onAnswer }: {
  at: string; question: Question; answer: Answer; disabled: boolean; onAnswer: (answer: Answer) => void;
}) {
  return (
    <View style={styles.question}>
      {question.header ? <MarkedText markKey={`${at}:header`} text={question.header} style={styles.header} /> : null}
      <MarkedText markKey={`${at}:text`} text={question.text} style={styles.text} />
      {question.multiSelect ? <Text style={styles.hint}>More than one can be chosen</Text> : null}
      {question.options.map((option, index) => {
        const chosen = answer.chosen.includes(index);
        return (
          <Pressable
            key={index}
            onPress={() => onAnswer(pickOption(question, answer, index))}
            disabled={disabled}
            style={({ pressed }) => [styles.option, chosen && styles.chosen, pressed && styles.pressed]}
            accessibilityRole={question.multiSelect ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: chosen, disabled }}
          >
            <Text style={styles.number}>{index + 1}.</Text>
            <View style={styles.choice}>
              <MarkedText markKey={`${at}:option${index}`} text={option.label} style={styles.label} />
              {option.description ? <MarkedText markKey={`${at}:description${index}`} text={option.description} style={styles.description} /> : null}
            </View>
          </Pressable>
        );
      })}
      <AnswerField
        label={`Write your answer: ${question.text}`}
        placeholder="Or write your answer"
        value={answer.written}
        disabled={disabled}
        onChange={(text) => onAnswer(writeAnswer(question, answer, text))}
      />
    </View>
  );
}

/** The questions of a card while they wait: Submit types all the answers into the CLI's own prompt. */
export function QuestionForm({ id, questions, onOpenTerminal }: {
  id: string;
  questions: Question[];
  /** Absent where the terminal is already in view. */
  onOpenTerminal?: () => void;
}) {
  const [answers, setAnswers] = useState<Answer[]>(() => questions.map(() => NO_ANSWER));
  const { sent, failed, send } = useSendAnswer();
  const disabled = sent || !answers.every(isAnswered);
  return (
    <>
      {questions.map((question, index) => (
        <Asking
          key={index}
          at={`${id}:q${index}`}
          question={question}
          answer={answers[index]}
          disabled={sent}
          onAnswer={(answer) => setAnswers((all) => all.map((old, at) => (at === index ? answer : old)))}
        />
      ))}
      {failed ? <NotSent why={failed} /> : null}
      <View style={styles.actions}>
        <Pressable
          onPress={() => send(answerKeys(questions, answers))}
          disabled={disabled}
          style={({ pressed }) => [styles.button, styles.primary, (pressed || disabled) && styles.pressed]}
          accessibilityRole="button"
          accessibilityState={{ disabled }}
        >
          <Text style={[styles.buttonText, styles.primaryText]}>{sent ? 'Sent' : 'Submit'}</Text>
        </Pressable>
        {onOpenTerminal ? (
          <Pressable onPress={onOpenTerminal} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.buttonText}>Answer in terminal</Text>
          </Pressable>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  question: { gap: 6 },
  header: { color: colors.textFaint, fontSize: 12, fontWeight: '600' },
  text: { color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  hint: { color: colors.textFaint, fontSize: 12 },
  option: {
    minHeight: 40, flexDirection: 'row', gap: spacing.sm, padding: spacing.sm, borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.14)',
  },
  chosen: { borderColor: colors.running, backgroundColor: 'rgba(76,175,143,0.14)' },
  number: { color: colors.textDim, fontSize: 14, lineHeight: 20 },
  choice: { flex: 1 },
  label: { color: colors.text, fontSize: 14, lineHeight: 20 },
  description: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: {
    minHeight: 40, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.14)',
  },
  primary: { backgroundColor: chrome.button.background, borderColor: chrome.button.frame.borderColor ?? chrome.button.background },
  pressed: { opacity: 0.6 },
  buttonText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  primaryText: { color: chrome.button.text },
});
