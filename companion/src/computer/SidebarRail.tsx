// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is left in the main window while the sidebar is in one of its own.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/theme';
import { attachSidebar } from '@/windows/sidebar-window';
import { SIDE_BACKGROUND } from './look';

export function SidebarRail() {
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.rail, { paddingTop: top + 12 }]}>
      <Pressable onPress={attachSidebar} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Attach the sidebar to this window">
        <Ionicons name="enter-outline" size={18} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  rail: { flex: 1, alignItems: 'center', backgroundColor: SIDE_BACKGROUND },
  button: { width: 34, height: 34, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: colors.raised },
});
