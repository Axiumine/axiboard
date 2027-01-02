// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors, spacing } from '@/theme';

/** What the button takes of the terminal's width. */
export const LOW_TOOLS_BUTTON = 44;

/**
 * The terminal's tools in a low window (a phone on its side), where bars over the terminal would leave it no room: a
 * button in its corner shows them over it, and takes them away again. `on` says that one of them is switched on.
 */
export function LowTools({ on, children }: { on: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.over} pointerEvents="box-none">
      {open ? <View style={styles.tools}>{children}</View> : null}
      <Pressable onPress={() => setOpen(!open)} hitSlop={4} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={open ? 'Hide the terminal tools' : 'Show the terminal tools'} accessibilityState={{ expanded: open }}>
        <Ionicons name={open ? 'close' : 'options-outline'} size={18} color={on ? colors.attention : colors.textDim} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  // Over the whole terminal, whose touches go through: a note that does not fit is cut, not drawn over the composer.
  over: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, overflow: 'hidden', flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'flex-end' },
  tools: { flex: 1, backgroundColor: colors.background },
  button: { width: 36, height: 36, margin: spacing.xs, alignItems: 'center', justifyContent: 'center', borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, opacity: 0.85 },
  pressed: { opacity: 1, backgroundColor: colors.raised },
});
