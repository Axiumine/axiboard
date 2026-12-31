// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session born from Ask offers above the composer (the desktop's AskReturn): Insert in “<the session it was asked
// from>”, or Copy answer where the answer can only be copied. The words go in this phone's own composer, not sent.

import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { useAgentRead, useAgentSend } from '@/agents/api';
import { shareWords } from '@/agents/ask/share';
import { putInComposer } from '@/agents/composer';
import { colors, spacing } from '@/theme';

/** How long the line says that it did what it does. */
const SAID_MS = 2500;

function useSaid(): [string, (said: string) => void] {
  const [said, setSaid] = useState('');
  useEffect(() => {
    if (!said) return undefined;
    const timer = setTimeout(() => setSaid(''), SAID_MS);
    return () => clearTimeout(timer);
  }, [said]);
  return [said, setSaid];
}

function Line({ label, icon, onPress }: { label: string; icon: 'checkmark' | 'return-down-back-outline'; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.line, pressed && styles.pressed]} accessibilityRole={onPress ? 'button' : 'text'} accessibilityLabel={label} accessibilityLiveRegion="polite">
      <Ionicons name={icon} size={16} color={colors.accent} />
      <Text style={styles.text} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function Return({ sessionId }: { sessionId: string }) {
  const origin = useAgentRead('get-agent-ask-origin', [sessionId]);
  const { send } = useAgentSend();
  const [said, setSaid] = useSaid();
  const running = useRef(false);
  const to = origin.data;
  if (!to) return null;
  const run = async () => {
    if (running.current) return;
    running.current = true;
    const answer = await send('insert-agent-answer', [sessionId, 'copy']);
    running.current = false;
    if (!answer) return;
    if (to.canInsert) {
      putInComposer(to.sessionId, answer.text);
      shareWords(to.sessionId, answer.text);
    } else await Clipboard.setStringAsync(answer.text);
    setSaid(to.canInsert ? 'Put in the other session, not sent' : 'Copied');
  };
  if (said) return <Line label={said} icon="checkmark" onPress={to.canInsert ? () => router.push({ pathname: '/session/[id]', params: { id: to.sessionId, tab: 'chat' } }) : undefined} />;
  return <Line label={to.canInsert ? `Insert in “${to.title}”` : 'Copy answer'} icon="return-down-back-outline" onPress={() => void run()} />;
}

/** Nothing for a session that was not born from Ask. */
export function AskReturn({ sessionId }: { sessionId: string }) {
  return <Return key={sessionId} sessionId={sessionId} />;
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.raised },
  text: { flexShrink: 1, color: colors.accent, fontSize: 15, fontWeight: '600' },
});
