// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A switch between two or three views of one page. On a computer it is a low pill as wide as its words.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ON_COMPUTER } from '@/shell/words';
import { colors } from '@/theme';

export function Segmented<K extends string>({ items, selected, onSelect }: { items: readonly (readonly [K, string])[]; selected: K; onSelect: (key: K) => void }) {
  return (
    <View style={[styles.box, low?.box]} accessibilityRole="tablist">
      {items.map(([key, label]) => (
        <Pressable key={key} onPress={() => onSelect(key)} style={[styles.item, low ? low.item : styles.fill, key === selected && styles.on]} accessibilityRole="tab" accessibilityState={{ selected: key === selected }}>
          <Text style={[styles.text, low?.text, key === selected && styles.textOn]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Over the styles below, on a computer alone.
const low = ON_COMPUTER ? StyleSheet.create({ box: { alignSelf: 'flex-start', borderRadius: 8 }, item: { minHeight: 24, paddingHorizontal: 10 }, text: { fontSize: 13 } }) : undefined;

const styles = StyleSheet.create({
  box: { flexDirection: 'row', padding: 2, borderRadius: 10, backgroundColor: colors.surface },
  item: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  // As wide as its share of the row; on a computer as wide as its word.
  fill: { flex: 1 },
  on: { backgroundColor: 'rgba(128,136,255,0.22)' },
  text: { color: colors.textDim, fontSize: 15 },
  textOn: { color: colors.text, fontWeight: '600' },
});
