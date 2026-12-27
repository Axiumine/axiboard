// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, View } from 'react-native';

import { HEIGHTS, useCardScale } from '@/overview/fit';
import { spacing } from '@/theme';
import { rowsThatFit } from '@axiboard/shared/overview/fit';
import type { Body } from '@axiboard/shared/overview/types';
import { Later } from './Later';

const BARS = [72, 54, 64, 40] as const;

/** The shape of a content that is being read, in grey. Its height is there at once, so that the cards under it do not move twice. */
export function Skeleton({ shape, room }: { shape: Body['kind']; room: number }) {
  const { figures } = useCardScale().fit.heights;
  const isFigures = shape === 'figures';
  const count = isFigures
    ? BARS.length
    : rowsThatFit(
        room,
        BARS.map(() => HEIGHTS.row),
      );
  const height = isFigures ? figures : count * HEIGHTS.row;
  return (
    <View style={{ height: Math.min(room, height) }} accessible accessibilityLabel="Reading…">
      {shape === 'own' ? null : (
        <Later>
          <View style={isFigures ? styles.figures : null}>
            {BARS.slice(0, count).map((width) => (
              <View key={width} style={isFigures ? styles.figure : [styles.bar, { width: `${width}%` }]} />
            ))}
          </View>
        </Later>
      )}
    </View>
  );
}

const BAR = 12;

const styles = StyleSheet.create({
  bar: { height: BAR, marginVertical: (HEIGHTS.row - BAR) / 2, borderRadius: BAR / 2, backgroundColor: 'rgba(255,255,255,0.06)' },
  figures: { flexDirection: 'row', gap: spacing.xl, paddingTop: spacing.xs },
  figure: { width: 56, height: 36, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.06)' },
});
