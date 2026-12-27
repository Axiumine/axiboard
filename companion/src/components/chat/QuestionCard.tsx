// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { createContext, useContext } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ToolItem } from '@axiboard/shared/chat/chat-groups';
import { replyOf, type Answer, type Question, type Reply } from '@axiboard/shared/chat/questions';
import { useGlobalSettings } from '@/settings/queries';
import { chrome, colors, spacing } from '@/theme';
import { MarkedText } from './FindMarks';
import { QuestionForm } from './QuestionForm';
import { SessionKeysContext } from './SessionKeys';

/** Shows the session's terminal; absent where it is already in view (split screen). */
export const OpenTerminalContext = createContext<(() => void) | undefined>(undefined);

/**
 * The computer's "Show agent questions as cards" (Settings › Features): on
 * unless turned off, so also with a computer that has no such switch.
 */
export function useQuestionCards(): boolean {
  return useGlobalSettings().data?.values.questionCards !== false;
}

type Status = { label: string; color: string; background: string };

const CLOSED = { color: colors.textDim, background: 'rgba(255,255,255,0.06)' };
const WAITING: Status = { label: 'Waiting for your answer', color: colors.attention, background: 'rgba(224,160,80,0.14)' };
const ENDED: Record<Reply['state'], Status> = {
  answered: { label: 'Answered', color: colors.running, background: 'rgba(76,175,143,0.14)' },
  unanswered: { label: 'Not answered', ...CLOSED },
  cancelled: { label: 'Cancelled', ...CLOSED },
};

/** One question with its numbered options and, once answered, the choice. `at` names its texts for the chat's find. */
function Asked({ at, question, answer }: { at: string; question: Question; answer: Answer | undefined }) {
  return (
    <View style={styles.question}>
      {question.header ? <MarkedText markKey={`${at}:header`} text={question.header} style={styles.header} /> : null}
      <MarkedText markKey={`${at}:text`} text={question.text} style={styles.text} />
      {question.multiSelect ? <Text style={styles.hint}>More than one can be chosen</Text> : null}
      {question.options.map((option, index) => {
        const chosen = !!answer?.chosen.includes(index);
        return (
          <View key={index} style={[styles.option, chosen && styles.chosen]} accessible accessibilityState={{ selected: chosen }}>
            <Text style={styles.number}>{index + 1}.</Text>
            <View style={styles.choice}>
              <MarkedText markKey={`${at}:option${index}`} text={option.label} style={styles.label} />
              {option.description ? <MarkedText markKey={`${at}:description${index}`} text={option.description} style={styles.description} /> : null}
            </View>
            {chosen ? <Text style={styles.mark}>Chosen</Text> : null}
          </View>
        );
      })}
      {answer?.written ? (
        <Text style={styles.label}>
          Your answer: <MarkedText markKey={`${at}:written`} text={answer.written} />
        </Text>
      ) : null}
    </View>
  );
}

/**
 * A question the agent asked the user. While it waits it is answered in the card
 * (QuestionForm), or in the CLI's own prompt, in the terminal: the only way
 * where the card cannot type.
 */
export function QuestionCard({
  tool,
  questions,
  waiting,
  next,
}: {
  tool: ToolItem;
  questions: Question[];
  /** The question has no answer yet and the session can still take one. */
  waiting: boolean;
  /** It is the one the CLI's prompt shows: the card can answer it. */
  next: boolean;
}) {
  const canType = useContext(SessionKeysContext) !== null && next;
  const openTerminal = useContext(OpenTerminalContext);
  const reply = replyOf(tool, questions);
  const status = reply ? ENDED[reply.state] : waiting ? WAITING : null;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="help-circle-outline" size={16} color={colors.accent} />
        <Text style={styles.kind}>{questions.length > 1 ? 'Questions' : 'Question'}</Text>
        {status ? (
          <View style={[styles.status, { backgroundColor: status.background }]}>
            <Text style={[styles.statusText, { color: status.color }]} numberOfLines={1}>
              {status.label}
            </Text>
          </View>
        ) : null}
      </View>
      {status === WAITING && canType ? <QuestionForm id={tool.id} questions={questions} onOpenTerminal={openTerminal} /> : questions.map((question, index) => <Asked key={index} at={`${tool.id}:q${index}`} question={question} answer={reply?.answers[index]} />)}
      {status === WAITING && !canType && openTerminal ? (
        <Pressable onPress={openTerminal} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
          <Ionicons name="terminal-outline" size={15} color={chrome.button.text} />
          <Text style={styles.buttonText}>Answer in terminal</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(128,136,255,0.35)',
    backgroundColor: 'rgba(128,136,255,0.07)',
    padding: spacing.md,
    gap: spacing.md,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kind: { color: colors.accent, fontSize: 12.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  status: { marginStart: 'auto', borderRadius: 8, paddingHorizontal: spacing.sm, paddingVertical: 3, flexShrink: 1 },
  statusText: { fontSize: 12, fontWeight: '600' },
  question: { gap: 6 },
  header: { color: colors.textFaint, fontSize: 12, fontWeight: '600' },
  text: { color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  hint: { color: colors.textFaint, fontSize: 12 },
  option: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  chosen: { borderColor: colors.running, backgroundColor: 'rgba(76,175,143,0.14)' },
  number: { color: colors.textDim, fontSize: 14, lineHeight: 20 },
  choice: { flex: 1 },
  label: { color: colors.text, fontSize: 14, lineHeight: 20 },
  description: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  mark: { color: colors.running, fontSize: 12, fontWeight: '600' },
  button: {
    alignSelf: 'flex-start',
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    borderRadius: 10,
    backgroundColor: chrome.button.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: chrome.button.frame.borderColor ?? chrome.button.background,
  },
  pressed: { opacity: 0.7 },
  buttonText: { color: chrome.button.text, fontSize: 14, fontWeight: '600' },
});
