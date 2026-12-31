// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';

import { useSwipeTabsGesture } from '@/components/project/SwipeTabs';
import { useNeighbors, type Neighbor, type Neighbors } from '@/sessions/neighbors';
import type { Session } from '@/sessions/model';
import { colors, spacing } from '@/theme';

/** How far a finger moves sideways before the header takes it, and how far it must go to change session. */
const START = 24;
const FAR = 64;

function Step({ icon, label, onPress }: { icon: 'chevron-back' | 'chevron-forward'; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={{ top: 6, bottom: 6 }} style={({ pressed }) => [styles.step, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={18} color={colors.textDim} />
    </Pressable>
  );
}

const named = (which: string, to: Neighbor, total: number) => `${which} session, ${to.title}, ${to.at} of ${total}`;

/** "‹ 2 of 5 ›": where this session is among the open ones, and, while the header is swiped, where the finger leads. */
function Place({ around, toward, onStep }: { around: Neighbors; toward: -1 | 0 | 1; onStep: (to: Session) => void }) {
  const { at, total, previous, next } = around;
  const to = toward > 0 ? next : toward < 0 ? previous : null;
  const onAction = (event: AccessibilityActionEvent) => onStep((event.nativeEvent.actionName === 'increment' ? next : previous).session);
  return (
    <View style={styles.place}>
      <Step icon="chevron-back" label={named('Previous', previous, total)} onPress={() => onStep(previous.session)} />
      <View style={styles.count} accessible accessibilityRole="adjustable" accessibilityLabel="Open session" accessibilityValue={{ text: `${at} of ${total}` }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={onAction}>
        <Text style={[styles.countText, to && styles.countTo]} numberOfLines={1}>
          {to ? `${to.title} · ${to.at} of ${total}` : `${at} of ${total}`}
        </Text>
      </View>
      <Step icon="chevron-forward" label={named('Next', next, total)} onPress={() => onStep(next.session)} />
    </View>
  );
}

/**
 * A session's header that a sideways swipe takes to the next open session (to the left) or the previous one, on a phone.
 * Only the header takes the finger: the terminal, the chat and the composer scroll as before. The arrows under it do the
 * same for those who do not swipe. Nothing moves on screen as it goes, so there is nothing to reduce.
 */
export function SessionSwipe({ sessionId, onStep, beside, children }: { sessionId: string; onStep: (to: Session) => void; /** In the row of the arrows. */ beside?: ReactNode; children: ReactNode }) {
  const around = useNeighbors(sessionId);
  const [toward, setToward] = useState<-1 | 0 | 1>(0);
  // In a project page the header's swipe goes before the one between the tabs.
  const tabs = useSwipeTabsGesture();
  const pan = useMemo(() => {
    const gesture = Gesture.Pan()
      .runOnJS(true)
      .enabled(!!around)
      .activeOffsetX([-START, START])
      .failOffsetY([-START, START])
      .onUpdate((event) => setToward(event.translationX < 0 ? 1 : -1))
      .onEnd((event, success) => {
        if (success && around && Math.abs(event.translationX) >= FAR) onStep((event.translationX < 0 ? around.next : around.previous).session);
      })
      .onFinalize(() => setToward(0));
    return tabs ? gesture.blocksExternalGesture(tabs) : gesture;
  }, [around, onStep, tabs]);
  return (
    <GestureHandlerRootView style={styles.root}>
      <GestureDetector gesture={pan}>
        <View collapsable={false}>
          {children}
          <View style={[styles.under, around && styles.ruled]}>
            {around ? <Place around={around} toward={toward} onStep={onStep} /> : null}
            {beside}
          </View>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flexGrow: 0 },
  under: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm },
  ruled: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  place: { flex: 1, minWidth: 150, flexDirection: 'row', alignItems: 'center', height: 32 },
  step: { width: 44, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  pressed: { backgroundColor: colors.raised },
  count: { flex: 1, height: 32, alignItems: 'center', justifyContent: 'center' },
  countText: { color: colors.textDim, fontSize: 13 },
  countTo: { color: colors.text, fontWeight: '600' },
});
