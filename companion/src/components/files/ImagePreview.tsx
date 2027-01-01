// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Image, StyleSheet, View, type ImageLoadEvent, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useSwipeHold } from '@/components/project/SwipeTabs';
import { FIT, fromMiddle, kept, scaled, tapped, type Size, type Zoom } from './image-zoom';

/** How far apart the two taps of a double tap may be. */
const TAP_SLOP = 30;

/** The picture's zoom, and what holds it in sight: the box it is shown in and its own shape. */
function useZoom() {
  const zoom = useSharedValue<Zoom>(FIT);
  const box = useSharedValue<Size>({ width: 0, height: 0 });
  const ratio = useSharedValue(0);
  const keep = (next: Zoom) => {
    'worklet';
    return kept(next, box.get(), ratio.get());
  };
  return { zoom, box, ratio, keep };
}

/** Two fingers: the picture grows around them, and moves with them. */
function usePinch({ zoom, box, keep }: ReturnType<typeof useZoom>, onEnd: () => void) {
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
      // The pinch goes on with the one finger left, which is the drag's. A trackpad's pinch counts none.
      if (e.numberOfPointers === 1) return;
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
  const pinch = usePinch(picture, () => {
    'worklet';
    scheduleOnRN(setZoomed, zoom.get().scale > 1);
  });
  const drag = usePanGesture({
    // On the whole picture a finger is left to what is around it: the tabs' swipe, the way back.
    enabled: isZoomed,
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

/** A file's picture: pinch to zoom, drag while zoomed, double tap to zoom in where tapped and back. */
export function ImagePreview({ uri }: { uri: string }) {
  const picture = useZoom();
  const gesture = useZoomGestures(picture);
  const { zoom, box, ratio } = picture;
  const style = useAnimatedStyle(() => {
    const { scale, x, y } = zoom.get();
    return { transform: [{ translateX: x }, { translateY: y }, { scale }] };
  });
  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    const size = { width: layout.width, height: layout.height };
    box.set(size);
    zoom.set(kept(zoom.get(), size, ratio.get()));
  };
  const onLoad = ({ nativeEvent: { source } }: ImageLoadEvent) => {
    const shape = source.height ? source.width / source.height : 0;
    ratio.set(shape);
    zoom.set(kept(zoom.get(), box.get(), shape));
  };
  return (
    <GestureHandlerRootView style={styles.fill}>
      <GestureDetector gesture={gesture}>
        {/* The fingers are read against this view, which stays still while the picture moves inside it. */}
        <View collapsable={false} style={styles.box} onLayout={onLayout}>
          <Animated.View style={[styles.fill, style]}>
            <Image source={{ uri }} style={styles.fill} resizeMode="contain" onLoad={onLoad} />
          </Animated.View>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  box: { flex: 1, overflow: 'hidden' },
});
