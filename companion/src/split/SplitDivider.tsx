// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useState } from 'react';
import { PanResponder, Platform, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';

import { colors } from '@/theme';
import type { PaneDivider } from './geometry';

/** The last of a value, for a handler made once. */
class Latest<T> {
  private value: T;
  constructor(value: T) {
    this.value = value;
  }
  get(): T {
    return this.value;
  }
  set(value: T): void {
    this.value = value;
  }
}

/** How far an arrow key moves the line, as a share of what it divides. */
const STEP = 0.05;

const CURSOR = (isRow: boolean): object => (Platform.OS === 'web' ? { cursor: isRow ? 'col-resize' : 'row-resize' } : {});

/**
 * The line between two panes: dragged, or moved with the arrow keys. `onDrag` follows the pointer, `onSet` keeps the
 * place it was left at.
 */
export function SplitDivider({ divider, onDrag, onSet }: { divider: PaneDivider; onDrag: (ratio: number | null) => void; onSet: (ratio: number) => void }) {
  const { isRow, ratio, line } = divider;
  // What the drag reads, made once with the responder and told of each draw.
  const [latest] = useState(() => new Latest({ divider, onDrag, onSet }));
  useEffect(() => latest.set({ divider, onDrag, onSet }));
  const [focused, setFocused] = useState(false);
  const [responder] = useState(() => {
    let start = 0;
    const at = (gesture: { dx: number; dy: number }) => {
      const { isRow: row, area } = latest.get().divider;
      return start + (row ? gesture.dx / area.width : gesture.dy / area.height);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start = latest.get().divider.ratio;
        latest.get().onDrag(start);
      },
      onPanResponderMove: (_, gesture) => latest.get().onDrag(at(gesture)),
      onPanResponderRelease: (_, gesture) => {
        latest.get().onDrag(null);
        latest.get().onSet(at(gesture));
      },
      onPanResponderTerminate: () => latest.get().onDrag(null),
    });
  });
  const onKeyDown = (event: { key: string; preventDefault(): void }) => {
    const by = { [isRow ? 'ArrowLeft' : 'ArrowUp']: -STEP, [isRow ? 'ArrowRight' : 'ArrowDown']: STEP }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    onSet(ratio + by);
  };
  const onAction = (event: AccessibilityActionEvent) => onSet(ratio + (event.nativeEvent.actionName === 'increment' ? STEP : -STEP));
  const keys: object = Platform.OS === 'web' ? { onKeyDown, tabIndex: 0 } : {};
  return (
    <View
      {...responder.panHandlers}
      {...keys}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.grab, { left: line.x, top: line.y, width: line.width, height: line.height }, CURSOR(isRow)]}
      hitSlop={isRow ? { left: 8, right: 8 } : { top: 8, bottom: 8 }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={isRow ? 'Width of the panes' : 'Height of the panes'}
      accessibilityValue={{ min: 15, max: 85, now: Math.round(ratio * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={onAction}
    >
      <View style={[isRow ? styles.upright : styles.level, focused && styles.lit]} />
    </View>
  );
}

const styles = StyleSheet.create({
  grab: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  upright: { width: 1, height: '100%', backgroundColor: colors.border },
  level: { height: 1, width: '100%', backgroundColor: colors.border },
  lit: { backgroundColor: colors.accent },
});
