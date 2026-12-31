// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme';
import { SIDE_EDGE } from './look';

type Beside = { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void };

/** The sidebar's main action on a computer, across its width as on the desktop: New project, New session. `beside` is a smaller button after it, `count` a number after the label. */
export function SideAction({ label, onPress, disabled, beside, count }: { label: string; onPress: () => void; disabled?: boolean; beside?: Beside; count?: number }) {
  return (
    <View style={styles.row}>
      <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.off]} accessibilityRole="button" accessibilityLabel={count ? `${label}, ${count}` : label}>
        <Ionicons name="add" size={17} color={colors.accent} />
        <Text style={styles.label}>{label}</Text>
        {count ? <Text style={styles.count}>{count}</Text> : null}
      </Pressable>
      {beside ? (
        <Pressable onPress={beside.onPress} style={({ pressed }) => [styles.beside, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={beside.label}>
          <Ionicons name={beside.icon} size={17} color={colors.textDim} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, marginHorizontal: SIDE_EDGE, marginTop: 10, marginBottom: 4 },
  beside: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  action: {
    flex: 1,
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(128,136,255,0.4)',
    backgroundColor: 'rgba(128,136,255,0.12)',
  },
  label: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  count: { color: colors.textDim, fontSize: 13, fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.7 },
  off: { opacity: 0.4 },
});
