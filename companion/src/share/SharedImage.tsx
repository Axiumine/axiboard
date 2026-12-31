// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '@/theme';

/** The shared image that goes with the first message, with a way to leave it out. */
export function SharedImage({ uri, onRemove }: { uri: string; onRemove: () => void }) {
  return (
    <>
      <Text style={styles.label}>Shared with Axiboard</Text>
      <View style={styles.row}>
        <Image source={{ uri }} style={styles.picture} contentFit="cover" accessibilityLabel="Shared image" />
        <Text style={styles.note}>Sent to the computer when you tap Start, and named in the first message.</Text>
        <Pressable onPress={onRemove} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove the shared image">
          <Text style={styles.remove}>Remove</Text>
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  label: { color: colors.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, marginTop: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  picture: { width: 64, height: 64, borderRadius: 8 },
  note: { flex: 1, color: colors.textFaint, fontSize: 12 },
  remove: { color: colors.accent, fontSize: 14 },
});
