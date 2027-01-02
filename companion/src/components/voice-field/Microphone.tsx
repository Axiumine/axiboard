// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone of a field that is not the chat's: always in sight at its end, and while it is open a line over the field
// says how loud the voice is and for how long. What went wrong is said in a dialog, as a field has no room for it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect } from 'react';
import { Alert, Pressable, StyleSheet, Text, View, type ColorValue } from 'react-native';

import { DictationButton } from '@/components/composer/DictationButton';
import { Levels } from '@/components/composer/DictationStrip';
import { cancelDictation, clearProblem, finishDictation, useDictation } from '@/dictation/dictation';
import { openMicrophoneSettings } from '@/dictation/microphone';
import { clockOf } from '@/dictation/model';
import { useDictationReady } from '@/dictation/queries';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import { useInSight } from './in-sight';

const SIDE = ON_COMPUTER ? 24 : 32;
/** How much of the field's end it takes. */
export const MICROPHONE_ROOM = SIDE + 4;
/** A narrow field has room for the last of them. */
const BARS = 12;
const LINE = 40;

type Props = {
  /** The field's own name among the dictations. */
  id: string;
  take: (said: string) => void;
  /** The field has several lines: it stands at the last one. */
  isTall?: boolean;
  /** It stands over a text with no end of its own: it shows its own round. */
  isRaised?: boolean;
  /** What is behind the text of the field. */
  background?: ColorValue;
  /** Told whether it is there, for the text to leave it its room. */
  onThere?: (isThere: boolean) => void;
};

/** Closes the microphone once its field is out of sight: what was said still goes in, unless the field is gone. */
function useClosesOutOfSight(id: string): void {
  const isInSight = useInSight();
  useEffect(() => {
    if (!isInSight && useDictation.getState().sessionId === id) void finishDictation();
  }, [id, isInSight]);
  useEffect(
    () => () => {
      if (useDictation.getState().sessionId === id) cancelDictation();
    },
    [id],
  );
}

/** What went wrong, said once. */
function useTellsProblem(id: string): void {
  const problem = useDictation((s) => (s.sessionId === id ? s.problem : null));
  useEffect(() => {
    if (!problem) return;
    clearProblem();
    const settings = {
      text: 'Open settings',
      onPress: () => {
        openMicrophoneSettings().catch(() => {
          /* the text says where to go */
        });
      },
    };
    Alert.alert('Nothing was written', problem.text, problem.isRefused ? [{ text: 'Not now', style: 'cancel' }, settings] : undefined);
  }, [problem]);
}

/** Over the field while its microphone is open, and while the computer writes. */
function Line({ isTall, background = colors.surface }: Pick<Props, 'isTall' | 'background'>) {
  const isListening = useDictation((s) => s.phase === 'listening');
  const time = useDictation((s) => clockOf(s.ms));
  return (
    <View style={[styles.line, isTall ? styles.low : styles.whole, { backgroundColor: background }]}>
      <Text style={isListening ? styles.hidden : styles.text} numberOfLines={1} accessibilityLiveRegion="polite">
        {isListening ? 'Listening' : 'Writing…'}
      </Text>
      {isListening ? (
        <>
          <Levels most={BARS} />
          <Text style={styles.text}>{time}</Text>
        </>
      ) : null}
      <Pressable onPress={cancelDictation} hitSlop={6} style={({ pressed }) => [styles.cancel, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Cancel dictating">
        <Ionicons name="close" size={16} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

function Ready({ id, take, isTall, isRaised, background }: Omit<Props, 'onThere'>) {
  const isOpen = useDictation((s) => s.sessionId === id && (s.phase === 'listening' || s.phase === 'writing'));
  useClosesOutOfSight(id);
  useTellsProblem(id);
  return (
    <>
      {isOpen ? <Line isTall={isTall} background={background} /> : null}
      <View style={[styles.place, isTall ? styles.atFoot : styles.middle, isRaised && styles.raised]} pointerEvents="box-none">
        <DictationButton sessionId={id} take={take} side={SIDE} />
      </View>
    </>
  );
}

/** A dictation into the field goes on, or ended in a way not told yet: it keeps its microphone, though the computer is gone. */
export const useDictatesIn = (id: string): boolean => useDictation((s) => s.sessionId === id && (s.phase !== 'idle' || s.problem !== null));

/** Nothing where the computer does not write what is said. It is put over the end of its field, in the same view. */
export function Microphone({ onThere, ...field }: Props) {
  const isReady = useDictationReady();
  const isUsed = useDictatesIn(field.id);
  const isThere = isReady || isUsed;
  useEffect(() => onThere?.(isThere), [isThere, onThere]);
  return isThere ? <Ready {...field} /> : null;
}

const styles = StyleSheet.create({
  place: { position: 'absolute', right: 2 },
  middle: { top: 0, bottom: 0, justifyContent: 'center' },
  atFoot: { bottom: 4 },
  raised: { borderRadius: SIDE / 2, backgroundColor: colors.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  line: { position: 'absolute', left: 1, right: MICROPHONE_ROOM, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingStart: spacing.sm, borderRadius: 6, overflow: 'hidden' },
  whole: { top: 1, bottom: 1 },
  low: { bottom: 1, height: LINE },
  text: { flexShrink: 1, color: colors.textDim, fontSize: 13, fontVariant: ['tabular-nums'] },
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  cancel: { width: SIDE, height: SIDE, marginStart: 'auto', alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
