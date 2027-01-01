// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState, type ReactNode } from 'react';
import { Animated, StyleSheet, Text, useAnimatedValue, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';

import { useAreaWidth } from '@/layout/size';
import { swipeAction, type Side } from '@/notifications/swipe';
import { chrome, colors, spacing } from '@/theme';
import { BOXES, type NotificationAction, type NotificationBox } from '@axiboard/shared/notifications-model';
import { ACTION_ICONS } from './NotificationRow';

/** How far a finger moves sideways before the row follows it, and how far it must go to move the notification. */
const START = 16;
const FAR = 96;
const OUT_MS = 160;
/** The list is read again in less than this. */
const LIST_MS = 900;

const boxName = (to: NotificationAction['to']) => BOXES.find(({ key }) => key === to)?.label ?? '';

/** What is under the row as it goes: the box it goes to, lit once letting go moves it there. */
function Under({ action, side, far }: { action: NotificationAction; side: Side; far: boolean }) {
  const color = far ? chrome.button.text : colors.textDim;
  return (
    <View style={[styles.under, side < 0 && styles.underRight, far && styles.underFar]} aria-hidden>
      <Ionicons name={ACTION_ICONS[action.to]} size={20} color={color} />
      <Text style={[styles.underText, { color }]}>{boxName(action.to)}</Text>
    </View>
  );
}

type Props = { box: NotificationBox; onMove: (action: NotificationAction) => Promise<void>; children: ReactNode };

/**
 * A notification that a sideways swipe takes to the box beside its own: to the right from Unread to Read and on to Archived,
 * to the left back. The buttons of the row do the same for those who do not swipe.
 */
export function SwipeRow({ box, onMove, children }: Props) {
  const x = useAnimatedValue(0);
  const still = useReducedMotion();
  const width = useAreaWidth();
  const [toward, setToward] = useState<{ side: Side; far: boolean } | null>(null);
  const pan = useMemo(() => {
    const slide = (to: number, then?: () => void) => Animated.timing(x, { toValue: to, duration: still ? 0 : OUT_MS, useNativeDriver: true }).start(then);
    const back = () => slide(0, () => setToward(null));
    return Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-START, START])
      .failOffsetY([-START, START])
      .onUpdate(({ translationX }) => {
        const side: Side = translationX < 0 ? -1 : 1;
        const open = !!swipeAction(box, side);
        x.setValue(open ? translationX : 0);
        const far = Math.abs(translationX) >= FAR;
        setToward((now) => (!open ? null : now?.side === side && now.far === far ? now : { side, far }));
      })
      .onEnd(({ translationX }, success) => {
        const side: Side = translationX < 0 ? -1 : 1;
        const action = success && Math.abs(translationX) >= FAR ? swipeAction(box, side) : null;
        if (!action) return back();
        // Out on that side, until the list is read again without it; if the computer refused it, it comes back.
        slide(side * width, () => void onMove(action).finally(() => setTimeout(back, LIST_MS)));
      });
  }, [box, onMove, still, width, x]);
  const action = toward && swipeAction(box, toward.side);
  return (
    <GestureDetector gesture={pan}>
      <View collapsable={false} style={styles.row}>
        {toward && action ? <Under action={action} side={toward.side} far={toward.far} /> : null}
        <Animated.View style={[styles.over, { transform: [{ translateX: x }] }]}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  row: { overflow: 'hidden' },
  over: { backgroundColor: colors.background },
  under: { position: 'absolute', inset: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, backgroundColor: colors.surface },
  underRight: { flexDirection: 'row-reverse' },
  underFar: { backgroundColor: colors.accent },
  underText: { fontSize: 13, fontWeight: '600' },
});
