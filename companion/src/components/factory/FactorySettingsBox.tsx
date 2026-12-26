// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Field, Hint, Label } from '@/components/form';
import type { NumberBoxView, NumberKey } from '@/factory/settings-fields-model';
import { colors, spacing } from '@/theme';

/** A field of the settings: its label, what it holds, and what it means. */
export function FieldBlock({ label, hint, children }: { label: string; hint?: string | undefined; children: ReactNode }) {
  return (
    <View style={styles.block}>
      <Label>{label}</Label>
      <View style={styles.control}>{children}</View>
      {hint ? <Hint>{hint}</Hint> : null}
    </View>
  );
}

/** A number typed in a box: it is kept as text, and the computer fits it to its limits when it is saved. */
export function NumberBox<K extends string = NumberKey>({ box, caption, onChange }: { box: NumberBoxView<K>; caption?: string | undefined; onChange: (key: K, text: string) => void }) {
  return (
    <View style={styles.box}>
      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
      <Field
        value={box.value} onChangeText={(text) => onChange(box.key, text)} placeholder={box.placeholder} keyboardType={box.decimal ? 'decimal-pad' : 'number-pad'}
        accessibilityLabel={box.label} accessibilityHint={box.title}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: spacing.xs },
  control: { gap: spacing.sm, marginVertical: spacing.xs },
  box: { gap: 2 },
  caption: { color: colors.textFaint, fontSize: 12 },
});
