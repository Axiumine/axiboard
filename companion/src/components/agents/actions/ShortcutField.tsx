// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shortcut of an action on a phone: shown and removed. Keys are recorded in Axiboard Remote (ShortcutField.web).

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '@/theme';
import { showKeys } from '@axiboard/shared/agents-actions-keys';

/** A phone records no keys: what they are of is read from them. */
export const recordsOnMac = (keys: string): boolean => keys.includes('Cmd');

export const shownKeys = (keys: string): string => showKeys(keys, recordsOnMac(keys));

export function ShortcutField({ keys, onChange }: { keys: string; onChange: (keys: string) => void }) {
  return (
    <View style={styles.row}>
      <Text style={keys ? styles.keys : styles.none}>{keys ? shownKeys(keys) : 'Not set'}</Text>
      {keys ? (
        <Pressable onPress={() => onChange('')} style={styles.button} accessibilityRole="button" accessibilityLabel="Remove the shortcut">
          <Text style={styles.link}>Remove</Text>
        </Pressable>
      ) : null}
      <Text style={styles.note}>Keys are recorded in Axiboard Remote.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md },
  keys: { color: colors.text, fontSize: 15 },
  none: { color: colors.textFaint, fontSize: 15 },
  button: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  link: { color: colors.accent, fontSize: 15 },
  note: { color: colors.textFaint, fontSize: 12 },
});
