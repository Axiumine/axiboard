// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A switch between two or three views of one page.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme';

export function Segmented<K extends string>({ items, selected, onSelect }: { items: readonly (readonly [K, string])[]; selected: K; onSelect: (key: K) => void }) {
  return (
    <View style={styles.box} accessibilityRole="tablist">
      {items.map(([key, label]) => (
        <Pressable key={key} onPress={() => onSelect(key)} style={[styles.item, key === selected && styles.on]} accessibilityRole="tab" accessibilityState={{ selected: key === selected }}>
          <Text style={[styles.text, key === selected && styles.textOn]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', padding: 2, borderRadius: 10, backgroundColor: colors.surface },
  item: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  on: { backgroundColor: 'rgba(128,136,255,0.22)' },
  text: { color: colors.textDim, fontSize: 15 },
  textOn: { color: colors.text, fontWeight: '600' },
});
