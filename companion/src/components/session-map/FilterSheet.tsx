// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The choices of one filter: any number of its values, and whether the others are hidden or only dimmed.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Sheet } from '@/components/Sheet';
import { runtimeLabel } from '@/sessions/model';
import { colors, spacing } from '@/theme';
import { FILTER_WORDS, type FilterChoice, type FilterKey } from '@axiboard/shared/session-map/filters';

/** Of the CLIs a choice has the id: its words are the app's. */
export const choiceName = (key: FilterKey, { value, name }: FilterChoice): string => (key === 'cli' ? runtimeLabel(value) : name);

export function Tick({ label, checked, onPress }: { label: string; checked: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.tick, pressed && styles.pressed]} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked }}>
      <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={18} color={checked ? colors.accent : colors.textDim} />
      <Text style={styles.text} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

type Props = {
  filter: FilterKey | null;
  choices: readonly FilterChoice[];
  chosen: readonly string[];
  hides: boolean;
  onChosen: (values: string[]) => void;
  onHides: (hides: boolean) => void;
  onClose: () => void;
};

export function FilterSheet({ filter, choices, chosen, hides, onChosen, onHides, onClose }: Props) {
  const toggle = (value: string) => onChosen(chosen.includes(value) ? chosen.filter((one) => one !== value) : [...chosen, value]);
  return (
    <Sheet visible={!!filter} title={filter ? FILTER_WORDS[filter] : ''} onClose={onClose} closeLabel="Done">
      {filter ? choices.map((choice) => <Tick key={choice.value} label={choiceName(filter, choice)} checked={chosen.includes(choice.value)} onPress={() => toggle(choice.value)} />) : null}
      <View style={styles.line} />
      <Tick label="Hide the others" checked={hides} onPress={() => onHides(!hides)} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tick: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, paddingHorizontal: spacing.lg },
  pressed: { backgroundColor: colors.surface },
  text: { flexShrink: 1, color: colors.text, fontSize: 15 },
  line: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: spacing.xs },
});
