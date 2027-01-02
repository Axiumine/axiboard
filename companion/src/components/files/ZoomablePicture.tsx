// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useSwipeHold } from '@/components/project/SwipeTabs';
import { ON_COMPUTER } from '@/shell/words';
import { FIT, fromMiddle, kept, scaled, tapped, type Point, type Size, type Zoom } from './image-zoom';

/** How far apart the two taps of a double tap may be. */
const TAP_SLOP = 30;

/** The picture's zoom, and what holds it in sight: the box it is shown in, its margin there and its own shape. */
function useZoom(margin?: Point) {
  const zoom = useSharedValue<Zoom>(FIT);
  const box = useSharedValue<Size>({ width: 0, height: 0 });
  const ratio = useSharedValue(0);
  const keep = (next: Zoom) => {
    'worklet';
    return kept(next, box.get(), ratio.get(), margin);
  };
  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    const size = { width: layout.width, height: layout.height };
    box.set(size);
    zoom.set(kept(zoom.get(), size, ratio.get(), margin));
  };
  const onShape = ({ width, height }: Size) => {
    const shape = height ? width / height : 0;
    ratio.set(shape);
    zoom.set(kept(zoom.get(), box.get(), shape, margin));
  };
  return { zoom, box, keep, onLayout, onShape };
}

/** Two fingers: the picture grows around them, and moves with them. */
function usePinch({ zoom, box, keep }: ReturnType<typeof useZoom>, isDragOn: boolean, onEnd: () => void) {
  // The fingers as last seen: how many, and their middle.
  const seen = useSharedValue({ count: 0, x: 0, y: 0 });
  return usePinchGesture({
    onActivate: (e) => {
      seen.set({ count: e.numberOfPointers, ...fromMiddle({ x: e.focalX, y: e.focalY }, box.get()) });
    },
    onUpdate: (e) => {
      const at = fromMiddle({ x: e.focalX, y: e.focalY }, box.get());
      const before = seen.get();
      // A finger that comes or goes moves the middle of the fingers: that is no drag.
      const from = before.count === e.numberOfPointers ? before : at;
      seen.set({ count: e.numberOfPointers, ...at });
      // The pinch goes on with the one finger left. That finger is the drag's; with the drag off (the pinch began on
      // the whole picture) the pinch moves the picture with it. A trackpad's pinch counts none.
      if (e.numberOfPointers === 1 && isDragOn) return;
      zoom.set(keep(scaled(zoom.get(), zoom.get().scale * e.scaleChange, from, at)));
    },
    onDeactivate: onEnd,
  });
}

/** What the fingers do: two zoom and move the picture, one moves it once zoomed, a double tap goes in and back. */
function useZoomGestures(picture: ReturnType<typeof useZoom>) {
  const { zoom, box, keep } = picture;
  const [isZoomed, setZoomed] = useState(false);
  // A finger that moves the zoomed picture does not change the project's tab.
  useSwipeHold(isZoomed);
  // On the whole picture a finger is left to what is around it: the tabs' swipe, the way back. On a computer the
  // picture is only the chat's, with nothing around it, and the web's pinch ends as a finger lifts: always on there.
  const isDragOn = isZoomed || ON_COMPUTER;
  const pinch = usePinch(picture, isDragOn, () => {
    'worklet';
    scheduleOnRN(setZoomed, zoom.get().scale > 1);
  });
  const drag = usePanGesture({
    enabled: isDragOn,
    // Two fingers that scroll on an iPad's trackpad move it too.
    enableTrackpadTwoFingerGesture: true,
    onUpdate: (e) => {
      // Two fingers are the pinch's, which moves the picture itself.
      if (e.numberOfPointers > 1) return;
      const now = zoom.get();
      zoom.set(keep({ scale: now.scale, x: now.x + e.changeX, y: now.y + e.changeY }));
    },
  });
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    maxDistance: TAP_SLOP,
    onActivate: (e) => {
      const next = keep(tapped(zoom.get(), fromMiddle(e, box.get())));
      zoom.set(withTiming(next));
      scheduleOnRN(setZoomed, next.scale > 1);
    },
  });
  return useSimultaneousGestures(pinch, drag, doubleTap);
}

type Props = {
  /** What the whole picture leaves free on each side of the box. */
  margin?: Point;
  /** Draws the picture, fitted, and gives `onShape` its size once it is known. */
  children: (onShape: (source: Size) => void) => ReactNode;
};

/** A picture that zooms: pinch to zoom, drag while zoomed, double tap to zoom in where tapped and back. */
export function ZoomablePicture({ margin, children }: Props) {
  const picture = useZoom(margin);
  const gesture = useZoomGestures(picture);
  const { zoom, onLayout, onShape } = picture;
  const style = useAnimatedStyle(() => {
    const { scale, x, y } = zoom.get();
    return { transform: [{ translateX: x }, { translateY: y }, { scale }] };
  });
  return (
    <GestureDetector gesture={gesture}>
      {/* The fingers are read against this view, which stays still while the picture moves inside it. */}
      <View collapsable={false} style={styles.box} onLayout={onLayout}>
        <Animated.View style={[styles.fill, { paddingHorizontal: margin?.x, paddingVertical: margin?.y }, style]}>{children(onShape)}</Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  box: { flex: 1, overflow: 'hidden' },
});
