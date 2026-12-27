// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { View } from 'react-native';

import type { HoverProps } from './Hover';

/** What hears the mouse come over it and leave, on a computer. */
export function Hover({ onEnter, onLeave, onLayout, style, children }: HoverProps) {
  return (
    <View style={style} onLayout={onLayout} onPointerEnter={onEnter} onPointerLeave={onLeave}>
      {children}
    </View>
  );
}
