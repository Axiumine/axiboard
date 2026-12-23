// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, GestureHandlerRootView, useHoverGesture } from 'react-native-gesture-handler';

export type HoverProps = {
  onEnter: () => void;
  onLeave: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * What hears the mouse come over it and leave. On Android (DeX) React Native says neither to a Pressable: the gesture handler
 * does. It has a root of its own, as the app has none around its screens. On a computer: Hover.web.tsx.
 */
export function Hover({ onEnter, onLeave, onLayout, style, children }: HoverProps) {
  const hover = useHoverGesture({ runOnJS: true, onBegin: onEnter, onFinalize: onLeave });
  return (
    <GestureHandlerRootView style={style} onLayout={onLayout}>
      <GestureDetector gesture={hover}>
        <View>{children}</View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}
