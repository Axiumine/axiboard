// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Sheet } from '@/components/Sheet';
import { COMPUTER } from '@/settings/rows';
import { useConnection } from '@/store/connection';
import { placeOf } from '@/store/desktops';
import { switchComputer } from '@/store/switch-computer';
import { colors, spacing } from '@/theme';

// iOS cannot show an alert while the sheet is still sliding away.
const AFTER_SHEET_MS = Platform.OS === 'ios' ? 450 : 0;

/** The paired computers to choose from, and the way to add one. */
export function ComputerChoices({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const desktops = useConnection((s) => s.desktops);
  const desktop = useConnection((s) => s.desktop);
  return (
    <Sheet
      visible={visible}
      title={COMPUTER.choose}
      options={[
        ...desktops.map((d) => ({
          label: d.name,
          hint: d.deviceId === desktop?.deviceId ? `${placeOf(d)} · in use` : placeOf(d),
          onPress: () => {
            setTimeout(() => {
              switchComputer(d.deviceId).catch(() => {});
            }, AFTER_SHEET_MS);
          },
        })),
        { label: COMPUTER.add, onPress: () => router.push('/pair') },
      ]}
      onClose={onClose}
    />
  );
}

/**
 * Over the Sessions and the Projects, with more than one computer paired: the
 * one in use, and a tap to use another. With one there is nothing to choose,
 * and nothing shows.
 */
export function ComputerSwitcher() {
  const desktops = useConnection((s) => s.desktops);
  const desktop = useConnection((s) => s.desktop);
  const online = useConnection((s) => s.status.state === 'online');
  const [open, setOpen] = useState(false);
  if (!desktop || desktops.length < 2) return null;
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={({ pressed }) => [styles.bar, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Computer: ${desktop.name}, ${online ? 'connected' : 'not connected'}`} accessibilityHint="Chooses another computer">
        <View style={[styles.dot, { backgroundColor: online ? colors.running : colors.textFaint }]} />
        <Text style={styles.name} numberOfLines={1}>
          {desktop.name}
        </Text>
        <Text style={styles.place} numberOfLines={1}>
          {placeOf(desktop)}
        </Text>
        <Ionicons name="chevron-down" size={14} color={colors.textDim} />
      </Pressable>
      <ComputerChoices visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 40,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  pressed: { opacity: 0.7 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { flexShrink: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  place: { flex: 1, minWidth: 0, color: colors.textFaint, fontSize: 12 },
});
