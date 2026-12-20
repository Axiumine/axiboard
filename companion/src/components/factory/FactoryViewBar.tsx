// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { FactoryView } from '@/factory/run-model';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';

/** The bar of the Factory tab's views, as the Git tab's: Jobs, the Timeline when there is one, and Settings. */
export function FactoryViewBar({ views, active, onChange }: { views: readonly { key: FactoryView; label: string }[]; active: FactoryView; onChange: (view: FactoryView) => void }) {
  return (
    <View style={styles.bar}>
      <View style={styles.box} accessibilityRole="tablist" accessibilityLabel="Factory view">
        {views.map(({ key, label }) => {
          const on = key === active;
          return (
            <Pressable key={key} onPress={() => onChange(key)} style={[styles.option, on && styles.optionOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[styles.text, on && styles.textOn]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, flexDirection: 'row' },
  box: { flexDirection: 'row', backgroundColor: colors.background, borderRadius: 10, padding: 3, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  option: { alignItems: 'center', justifyContent: 'center', borderRadius: 7, paddingHorizontal: spacing.md, minHeight: ON_COMPUTER ? 32 : 38 },
  optionOn: { backgroundColor: 'rgba(122,132,255,0.16)' },
  text: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  textOn: { color: '#e4e4fa' },
});
