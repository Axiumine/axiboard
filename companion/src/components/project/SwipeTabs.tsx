// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView, type LegacyPanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { InSight } from '@/components/voice-field/in-sight';
import { swipeTab, type ProjectTab } from '@/projects/tabs';

/** How far a finger moves sideways before the swipe takes the touch, or up or down before it gives it up. */
const START = 24;
/** The tab coming in slides this far, from the side the finger went towards. */
const SLIDE = 36;
const SLIDE_MS = 180;

const SwipeGesture = createContext<LegacyPanGesture | null>(null);

/**
 * The swipe between the tabs, for what scrolls sideways inside one (a wide
 * table or code in the chat, HScroll): its own gesture blocks this one, so
 * a sideways drag on it scrolls it and never changes tab. Null outside the
 * project page, where nothing swipes.
 */
export function useSwipeTabsGesture(): LegacyPanGesture | null {
  return useContext(SwipeGesture);
}

const HoldSwipe = createContext<((isHeld: boolean) => void) | null>(null);

/** While `isHeld` no swipe changes tab: something inside one is being dragged. */
export function useSwipeHold(isHeld: boolean): void {
  const hold = useContext(HoldSwipe);
  useEffect(() => {
    if (!isHeld || !hold) return undefined;
    hold(true);
    return () => hold(false);
  }, [hold, isHeld]);
}

/**
 * A tab's body, which stays mounted while hidden: what holds the swipe in it does so only while it is the one in sight
 * (a picture left zoomed in Files must not stop the swipe on the other tabs), and the microphone of a field in it closes
 * as it goes.
 */
export function SwipePane({ isShown, children }: { isShown: boolean; children: ReactNode }) {
  const hold = useContext(HoldSwipe);
  return (
    <InSight.Provider value={isShown}>
      <HoldSwipe.Provider value={isShown ? hold : null}>{children}</HoldSwipe.Provider>
    </InSight.Provider>
  );
}

/**
 * The project page's tabs, swiped through: a sideways swipe goes to the next
 * tab (to the left) or the one before (to the right), as the bar shows them,
 * and the tab that comes in slides in from that side.
 *
 * Only a clearly sideways move counts. Whatever scrolls inside a tab keeps
 * its touch: a list scrolling up or down, a row scrolling sideways (the
 * folder chips) once it moves, a wide table or code in the chat from the
 * first touch (HScroll, through useSwipeTabsGesture), and on Android the
 * terminal and the code viewer from the first touch (their WebViews set
 * nestedScrollEnabled). That is why this is the gesture builder's Pan: a
 * native view grabbing the touch cancels it, which the hook gestures ignore.
 */
export function SwipeTabs({ tabs, active, onChange, children }: { tabs: readonly { key: ProjectTab }[]; active: ProjectTab; onChange: (tab: ProjectTab) => void; children: ReactNode }) {
  const still = useReducedMotion();
  const [isHeld, setIsHeld] = useState(false);
  const shift = useSharedValue(0);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: shift.get() }],
    opacity: 1 - Math.abs(shift.get()) / (SLIDE * 3),
  }));

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .enabled(!isHeld)
        .activeOffsetX([-START, START])
        .failOffsetY([-START, START])
        .onEnd((event, success) => {
          if (!success || isHeld) return;
          const next = swipeTab(tabs, active, { dx: event.translationX, dy: event.translationY, vx: event.velocityX });
          if (!next) return;
          onChange(next);
          if (still) return;
          shift.set(withSequence(withTiming(event.translationX < 0 ? SLIDE : -SLIDE, { duration: 0 }), withTiming(0, { duration: SLIDE_MS })));
        }),
    [tabs, active, onChange, still, shift, isHeld],
  );

  return (
    <GestureHandlerRootView style={styles.fill}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.fill, style]}>
          <HoldSwipe.Provider value={setIsHeld}>
            <SwipeGesture.Provider value={pan}>{children}</SwipeGesture.Provider>
          </HoldSwipe.Provider>
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
