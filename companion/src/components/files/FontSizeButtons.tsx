// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, View } from 'react-native';

import { HeaderButton } from '@/components/HeaderButton';
import type { SheetOption } from '@/components/Sheet';
import { FONT_MAX, FONT_MIN, useEditorFont } from '@/editor/font';

/** A− and A+: the text size of every editor and of Markdown shown formatted. */
export function FontSizeButtons() {
  const size = useEditorFont((s) => s.size);
  const { bigger, smaller } = useEditorFont.getState();
  return (
    <View style={styles.row}>
      <HeaderButton text="A−" accessibilityLabel="Smaller text" onPress={smaller} disabled={size <= FONT_MIN} />
      <HeaderButton text="A+" accessibilityLabel="Larger text" onPress={bigger} disabled={size >= FONT_MAX} />
    </View>
  );
}

/** A− and A+ as rows of a menu, which stays open for the next step. */
export function useFontSizeOptions(): SheetOption[] {
  const size = useEditorFont((s) => s.size);
  const { bigger, smaller } = useEditorFont.getState();
  return [
    { label: 'Smaller text', onPress: smaller, disabled: size <= FONT_MIN, stay: true },
    { label: 'Larger text', onPress: bigger, disabled: size >= FONT_MAX, stay: true },
  ];
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 4 } });
