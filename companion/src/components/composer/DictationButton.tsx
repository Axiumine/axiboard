// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { finishDictation, startDictation, useDictation } from '@/dictation/dictation';
import { chrome, colors } from '@/theme';

/** How much of the field's right side it takes. */
export const DICTATION_ROOM = 42;

type Props = {
  sessionId: string;
  /** What is done with the text, for a field that is no session's. */
  take?: (said: string) => void;
  /** How large it is in a field of another height than the chat's, whose place the field gives. */
  side?: number;
};

/**
 * The microphone at the end of the chat's field: a tap opens it, another
 * closes it, and what was said comes into the field, written by the computer.
 * What it is doing is in the strip over the field (DictationStrip). The other
 * fields have it too (voice-field/Microphone).
 */
export function DictationButton({ sessionId, take, side }: Props) {
  const phase = useDictation((s) => s.phase);
  const isHere = useDictation((s) => s.sessionId === sessionId);
  const isListening = isHere && phase === 'listening';
  // Another chat's dictation has the microphone.
  const isBusy = phase !== 'idle' && !isListening;
  const into = take ? 'field' : 'message';
  return (
    <Pressable
      onPress={() => {
        void (isListening ? finishDictation() : startDictation(sessionId, take));
      }}
      disabled={isBusy}
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      style={({ pressed }) => [styles.button, side ? { width: side, height: side, borderRadius: side / 2 } : styles.atEnd, isListening && styles.on, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={isListening ? 'Finish dictating' : 'Dictate'}
      accessibilityHint={isListening ? `What you said goes into the ${into}; nothing is sent` : `Your computer writes what you say into the ${into}`}
      accessibilityState={{ disabled: isBusy, busy: isHere && isBusy }}
    >
      {isHere && isBusy ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name={isListening ? 'checkmark' : 'mic-outline'} size={side ? side * 0.56 : 20} color={isListening ? chrome.button.text : colors.textDim} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // 36pt visible in the field's last line; with the hit slop the target is 44.
  button: { alignItems: 'center', justifyContent: 'center' },
  atEnd: { position: 'absolute', right: 4, bottom: 4, width: 36, height: 36, borderRadius: 18 },
  on: { backgroundColor: chrome.button.background },
  pressed: { opacity: 0.6 },
});
