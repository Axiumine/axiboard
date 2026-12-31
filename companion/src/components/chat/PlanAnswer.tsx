// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { APPROVE_PLAN_KEYS, changePlanKeys } from '@axiboard/shared/chat/answer-keys';
import { chrome, colors, spacing } from '@/theme';
import { AnswerField, NotSent, useSendAnswer } from './SessionKeys';

function Button({ label, onPress, primary = false, disabled = false }: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.button, primary && styles.primary, (pressed || disabled) && styles.pressed]} accessibilityRole="button" accessibilityState={{ disabled }}>
      <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>
  );
}

/**
 * The answer to a plan that waits: Approve (Claude starts and does not ask for
 * each edit), or Change plan with what to change. Both are typed into the CLI's
 * own prompt, as its first and its last choice.
 */
export function PlanAnswer() {
  const { sent, failed, send } = useSendAnswer();
  const [changing, setChanging] = useState(false);
  const [text, setText] = useState('');
  if (sent)
    return (
      <View style={styles.actions}>
        <Button label="Sent" onPress={() => {}} primary disabled />
      </View>
    );
  return (
    <>
      {failed ? <NotSent why={failed} /> : null}
      {changing ? <AnswerField label="What to change in the plan" placeholder="Tell Claude what to change" value={text} onChange={setText} tall /> : null}
      <View style={styles.actions}>
        {changing ? <Button label="Send changes" primary disabled={!text.trim()} onPress={() => send(changePlanKeys(text))} /> : <Button label="Approve" primary onPress={() => send(APPROVE_PLAN_KEYS)} />}
        <Button label={changing ? 'Cancel' : 'Change plan'} onPress={() => setChanging(!changing)} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  primary: { backgroundColor: chrome.button.background, borderColor: chrome.button.frame.borderColor ?? chrome.button.background },
  pressed: { opacity: 0.6 },
  buttonText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  primaryText: { color: chrome.button.text },
});
