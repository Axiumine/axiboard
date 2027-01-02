// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DICTATION_MS } from '@axiboard/shared/dictation';
import { cancelDictation, clearProblem, finishDictation, LEVELS, useDictation, type DictationProblem } from '@/dictation/dictation';
import { openMicrophoneSettings } from '@/dictation/microphone';
import { clockOf } from '@/dictation/model';
import { colors, spacing } from '@/theme';

const BAR = 24;
const LEAST_BAR = 3;

/** How loud the voice was in the last seconds, the newest at the right; `most`: how many there is room for. */
export function Levels({ most = LEVELS }: { most?: number }) {
  const levels = useDictation((s) => s.levels);
  const shown = [...Array<number>(LEVELS - levels.length).fill(0), ...levels].slice(-most);
  return (
    <View style={styles.levels} testID="dictation-levels" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shown.map((level, i) => (
        <View key={i} style={[styles.bar, { height: Math.max(LEAST_BAR, level * BAR) }]} />
      ))}
    </View>
  );
}

function Action({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={{ top: 4, bottom: 4 }} style={({ pressed }) => [styles.action, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

function Problem({ problem }: { problem: DictationProblem }) {
  return (
    <View style={[styles.strip, styles.wrong]}>
      <Text style={styles.wrongText} accessibilityRole="alert">
        {problem.text}
      </Text>
      {problem.isRefused ? (
        <Action
          label="Open settings"
          onPress={() => {
            openMicrophoneSettings().catch(() => {
              /* the text says where to go */
            });
          }}
        />
      ) : null}
      <Pressable onPress={clearProblem} hitSlop={12} style={({ pressed }) => pressed && styles.pressed} accessibilityRole="button" accessibilityLabel="Dismiss">
        <Ionicons name="close" size={18} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

/** Over the chat's field while a dictation is on for it: how loud the voice is and for how long, that it is being written, or what went wrong. `isShown`: the user can see it. */
export function DictationStrip({ sessionId, isShown }: { sessionId: string; isShown: boolean }) {
  const isHere = useDictation((s) => s.sessionId === sessionId);
  const phase = useDictation((s) => s.phase);
  const seconds = useDictation((s) => clockOf(s.ms));
  const problem = useDictation((s) => s.problem);
  // Out of sight, the chat closes the microphone, whether it is left or something covers it; what was said still goes into this session's field.
  useEffect(() => {
    if (!isShown) return undefined;
    return () => {
      if (useDictation.getState().sessionId === sessionId) void finishDictation();
    };
  }, [sessionId, isShown]);

  if (!isHere) return null;
  if (problem) return <Problem problem={problem} />;
  if (phase === 'opening') return null;
  const isListening = phase === 'listening';
  return (
    <View style={styles.strip}>
      <Text style={isListening ? styles.hidden : styles.text} accessibilityLiveRegion="polite">
        {isListening ? 'Listening' : 'Writing what you said…'}
      </Text>
      {isListening ? (
        <>
          <Levels />
          <Text style={styles.time}>{`${seconds} of ${clockOf(DICTATION_MS)}`}</Text>
        </>
      ) : null}
      <Action label="Cancel" onPress={cancelDictation} />
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { minHeight: 48, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  levels: { flex: 1, height: BAR, flexDirection: 'row', alignItems: 'center', gap: 2, overflow: 'hidden' },
  bar: { flex: 1, maxWidth: 4, borderRadius: 2, backgroundColor: colors.accent },
  text: { flex: 1, color: colors.textDim, fontSize: 13 },
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  time: { color: colors.textDim, fontSize: 13, fontVariant: ['tabular-nums'] },
  action: { height: 36, borderRadius: 10, paddingHorizontal: 11, justifyContent: 'center', backgroundColor: colors.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  actionText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.6 },
  wrong: { backgroundColor: 'rgba(224,108,117,0.10)', borderBottomColor: 'rgba(224,108,117,0.28)' },
  wrongText: { flex: 1, color: colors.text, fontSize: 13, lineHeight: 18 },
});
