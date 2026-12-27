// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions the agents still wait on, from every project, above the center's list, as on the desktop: Answer leads to
// the session and sends nothing, Dismiss takes one out of here. Read again every few seconds while the center is mounted,
// and empty with Settings › Features turning it off on the computer.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { runAction } from '@/session-extras/run';
import { relativeTime } from '@/sessions/model';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { OpenQuestionDto } from '@axiboard/shared/remote/dto-session-extras';

const POLL_MS = 5000;

export function OpenQuestions({ now, onOpened }: { now: number; onOpened?: () => void }) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-open-questions');
  const { data, refetch } = useQuery({
    queryKey: ['open-questions'],
    queryFn: () => request('get-open-questions'),
    enabled: online && supported,
    refetchInterval: POLL_MS,
  });
  if (!online || !supported || !data?.length) return null;
  const answer = ({ sessionId }: OpenQuestionDto) => {
    router.push({ pathname: '/session/[id]', params: { id: sessionId } });
    onOpened?.();
  };
  const dismiss = async ({ callId }: OpenQuestionDto) => {
    await runAction(request('dismiss-open-question', [callId]));
    void refetch();
  };
  return (
    <View style={styles.section}>
      <Text style={styles.heading} accessibilityRole="header">
        Open questions
      </Text>
      <ScrollView style={styles.list}>
        {data.map((question) => (
          <View key={`${question.sessionId} ${question.callId}`} style={styles.row}>
            <Text style={styles.title} numberOfLines={1}>
              {question.session}
            </Text>
            <Text style={styles.about} numberOfLines={1}>
              {[question.project, relativeTime(new Date(question.at).toISOString(), now)].filter(Boolean).join(' · ')}
            </Text>
            <Text style={styles.body} numberOfLines={3}>
              {question.text}
            </Text>
            {question.more ? <Text style={styles.about}>{`+ ${question.more} more`}</Text> : null}
            <View style={styles.actions}>
              <Pressable onPress={() => answer(question)} style={styles.button} accessibilityRole="button" accessibilityLabel={`Answer: ${question.session}`}>
                <Text style={styles.buttonText}>Answer</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  void dismiss(question);
                }}
                style={styles.button}
                accessibilityRole="button"
                accessibilityLabel={`Dismiss: ${question.session}`}
              >
                <Text style={styles.buttonText}>Dismiss</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { maxHeight: 260, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  heading: { color: colors.textDim, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  list: { flexGrow: 0 },
  row: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: 2 },
  title: { color: colors.text, fontSize: 15 },
  about: { color: colors.textFaint, fontSize: 12 },
  body: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: spacing.md },
  button: { minHeight: 36, justifyContent: 'center' },
  buttonText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
});
