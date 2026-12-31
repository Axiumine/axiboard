// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useRef, type ReactNode } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import type { PanelPlace, Passing } from '@/git/graph';
import { colors, spacing } from '@/theme';

/** Where a panel opened under a Git Graph row sits, and how the graph's lines go on beside it. */
export type FrameGeometry = {
  below: Passing[];
  place: PanelPlace;
  shift: Animated.AnimatedInterpolation<number>;
  colour: (index: number) => string;
  /** Room taken before the graph (the checkboxes): the lines move over by it. */
  leading?: number;
};

/**
 * The frame of the panel a Git Graph row opens under it (the commit's details,
 * the uncommitted changes): the lines passing beside it, then the panel itself,
 * which starts after them and scrolls sideways with the list, moved back by
 * `shift` once it reaches the left edge so it stays in sight. `onShown` is called
 * once, when it is laid out and `ready` (its content is there): the list can
 * then scroll to show all of it.
 */
export function DetailsFrame({
  below,
  place,
  shift,
  colour,
  leading = 0,
  ready = true,
  onShown,
  children,
}: FrameGeometry & {
  ready?: boolean;
  onShown?: () => void;
  children: ReactNode;
}) {
  const announced = useRef(false);
  return (
    <View
      style={styles.wrap}
      onLayout={() => {
        if (announced.current || !ready) return;
        announced.current = true;
        onShown?.();
      }}
    >
      {below.map((line) => (
        <View key={line.x} style={[styles.line, { left: spacing.sm + leading + line.x - 1, backgroundColor: colour(line.colorIndex) }]} />
      ))}
      <Animated.View style={[styles.panel, { marginLeft: place.left, width: place.width || undefined, transform: [{ translateX: shift }] }]}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingBottom: spacing.sm },
  line: { position: 'absolute', top: 0, bottom: 0, width: 2 },
  panel: {
    padding: spacing.md,
    borderRadius: 6,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
