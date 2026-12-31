// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Send back": on the row of an agent's session whose pull request has failed checks.

import { Pressable, StyleSheet, Text } from 'react-native';

import { useSendBack } from '@/agents/away/send-back';
import { colors } from '@/theme';

export function SendBackMark({ sessionId }: { sessionId: string }) {
  const back = useSendBack(sessionId);
  if (!back) return null;
  return (
    <Pressable onPress={back.send} disabled={back.sending} hitSlop={16} accessibilityRole="button" accessibilityLabel={back.title} accessibilityState={{ disabled: back.sending, busy: back.sending }}>
      <Text style={styles.mark}>{back.sending ? 'Sending…' : 'Send back'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  mark: { color: colors.accent, fontSize: 12, fontWeight: '600' },
});
