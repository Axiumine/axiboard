// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet } from 'react-native';

import { colors } from '@/theme';

/** Shows and hides the terminal's key bar, where the window is too low to hold the bar and the terminal together. */
export function KeysButton({ shown, onPress }: { shown: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={2} style={({ pressed }) => [styles.button, (pressed || shown) && styles.on]} accessibilityRole="button" accessibilityLabel={shown ? 'Hide the keys' : 'Show the keys'} accessibilityState={{ expanded: shown }}>
      <Ionicons name="keypad-outline" size={20} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // 40pt visible; with the hit slop the target is 44, as AttachButton's.
  button: { width: 40, height: 40, borderRadius: 20, margin: 2, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colors.border },
});
