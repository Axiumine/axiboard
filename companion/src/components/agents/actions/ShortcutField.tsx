// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A shortcut on a phone, which has no keys to press: they are chosen from lists. Axiboard Remote records them (ShortcutField.web).

import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { KeyPicker } from '@/components/keys/KeyPicker';
import { useComputerIsMac } from '@/keys/queries';
import { colors, spacing } from '@/theme';
import { showKeys } from '@axiboard/shared/agents-actions-keys';

/** The keys are those of the computer. One that does not say what it is: what they are of is read from them. */
export function useKeysOnMac(keys: string): boolean {
  return useComputerIsMac() ?? keys.includes('Cmd');
}

interface Props {
  /** The combination, or '' for none. */
  keys: string;
  onChange: (keys: string) => void;
  /** Whose keys they are, where the one who draws it knows. */
  isMac?: boolean;
  /** Why some keys cannot be chosen, or null. */
  problemOf?: (keys: string) => string | null;
}

function Button({ label, says, onPress }: { label: string; says?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.button} accessibilityRole="button" accessibilityLabel={says ?? label}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

export function ShortcutField({ keys, onChange, isMac, problemOf }: Props) {
  const [choosing, setChoosing] = useState(false);
  const known = useComputerIsMac() !== undefined || isMac !== undefined;
  const ofMac = useKeysOnMac(keys);
  const onMac = isMac ?? ofMac;
  if (choosing) {
    const pick = (next: string) => {
      setChoosing(false);
      onChange(next);
    };
    return <KeyPicker keys={keys} isMac={onMac} problemOf={problemOf} onPick={pick} onCancel={() => setChoosing(false)} />;
  }
  return (
    <View style={styles.row}>
      <Text style={keys ? styles.keys : styles.none}>{keys ? showKeys(keys, onMac) : 'Not set'}</Text>
      {known ? <Button label={keys ? 'Change' : 'Set'} says={keys ? 'Change the shortcut' : 'Set the shortcut'} onPress={() => setChoosing(true)} /> : null}
      {keys ? <Button label="Remove" says="Remove the shortcut" onPress={() => onChange('')} /> : null}
      {known ? null : <Text style={styles.note}>Keys are recorded in Axiboard Remote.</Text>}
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
