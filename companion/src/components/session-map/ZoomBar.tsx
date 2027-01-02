// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the map, at its foot: closer, farther, the actual size, all of it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fit, middleOf, zoomAt, type Size } from '@/session-map/camera';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import type { MapCamera } from './useCamera';

const STEP = 1.2;

export function ZoomBar({ camera, map }: { camera: MapCamera; map: Size }) {
  const { zoom } = camera.drawn;
  const insets = useSafeAreaInsets();
  const closer = (factor: number) => camera.move(zoomAt(camera.current(), factor, middleOf(camera.view)));
  return (
    <View style={[styles.bar, { bottom: insets.bottom + spacing.sm }]}>
      <Tool label="Zoom out" onPress={() => closer(1 / STEP)}>
        <Ionicons name="remove" size={18} color={colors.textDim} />
      </Tool>
      <Tool label="Actual size" onPress={() => closer(1 / camera.current().zoom)}>
        <Text style={styles.percent}>{`${Math.round(zoom * 100)}%`}</Text>
      </Tool>
      <Tool label="Zoom in" onPress={() => closer(STEP)}>
        <Ionicons name="add" size={18} color={colors.textDim} />
      </Tool>
      <Tool label="Fit" onPress={() => camera.move(fit(map, camera.view))}>
        <Ionicons name="scan-outline" size={17} color={colors.textDim} />
      </Tool>
    </View>
  );
}

function Tool({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.tool, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label}>
      {children}
    </Pressable>
  );
}

const SIDE = ON_COMPUTER ? 30 : 44;

const styles = StyleSheet.create({
  bar: { position: 'absolute', right: spacing.sm, flexDirection: 'row', padding: 2, borderRadius: 9, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface },
  tool: { minWidth: SIDE, height: SIDE, alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
  pressed: { backgroundColor: colors.raised },
  percent: { minWidth: 40, color: colors.textDim, fontSize: 12, textAlign: 'center' },
});
