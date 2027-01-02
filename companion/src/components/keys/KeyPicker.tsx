// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A combination of keys chosen by hand, on a phone: what is held, and the key. Axiboard Remote records them instead.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Hint, SelectRow } from '@/components/form';
import { KEYS, keysFrom, modifiersOn, partsOf, type Modifier } from '@/keys/pick';
import { colors, spacing } from '@/theme';
import { showKeys } from '@axiboard/shared/agents-actions-keys';

interface Props {
  /** The combination it starts from, or ''. */
  keys: string;
  /** The keys are those of a Mac. */
  isMac: boolean;
  /** Why these keys cannot be chosen, or null. */
  problemOf?: (keys: string) => string | null;
  onPick: (keys: string) => void;
  onCancel: () => void;
}

function Held({ held, isMac, toggle }: { held: ReadonlySet<Modifier>; isMac: boolean; toggle: (key: Modifier) => void }) {
  return (
    <View style={styles.held}>
      {modifiersOn(isMac).map(({ key, label }) => {
        const on = held.has(key);
        return (
          <Pressable key={key} onPress={() => toggle(key)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: on }}>
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function KeyPicker({ keys, isMac, problemOf, onPick, onCancel }: Props) {
  const [{ held, code }, set] = useState(() => partsOf(keys));
  const chosen = keysFrom(held, code);
  const problem = chosen ? (problemOf?.(chosen) ?? null) : null;
  const canUse = chosen !== '' && problem === null;
  const toggle = (key: Modifier) => {
    const next = new Set(held);
    if (!next.delete(key)) next.add(key);
    set({ held: next, code });
  };
  return (
    <View style={styles.card} accessibilityLabel="Choose the keys">
      <Held held={held} isMac={isMac} toggle={toggle} />
      <SelectRow title="Key" choices={[...KEYS]} selected={code} onSelect={(next) => set({ held, code: next })} placeholder="Choose a key…" />
      {problem ? <ErrorText>{problem}</ErrorText> : <Hint>{chosen ? showKeys(chosen, isMac) : 'Choose what is held, then the key.'}</Hint>}
      <View style={styles.buttons}>
        <Pressable onPress={() => onPick(chosen)} disabled={!canUse} style={[styles.button, !canUse && styles.off]} accessibilityRole="button" accessibilityState={{ disabled: !canUse }}>
          <Text style={styles.link}>Use these keys</Text>
        </Pressable>
        <Pressable onPress={onCancel} style={styles.button} accessibilityRole="button">
          <Text style={styles.quiet}>Cancel</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { alignSelf: 'stretch', gap: spacing.sm, padding: spacing.md, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  held: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.15)' },
  chipText: { color: colors.textDim, fontSize: 15 },
  chipTextOn: { color: colors.text },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  button: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  off: { opacity: 0.5 },
  link: { color: colors.accent, fontSize: 15 },
  quiet: { color: colors.textDim, fontSize: 15 },
});
