// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useDeferredValue, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Field, formStyles, PrimaryButton } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { useChoices, type Choice, type ChoiceKind, type ChoiceSource } from '@/forges/choices';
import { labelColor } from '@/gitlab/model';
import { colors, spacing } from '@/theme';

type Props = {
  title: string;
  source: ChoiceSource;
  kind: ChoiceKind;
  value: readonly Choice[];
  /** Several can be ticked, then saved; else a tap on one chooses it. */
  multi?: boolean;
  /** Without it the row only shows what is there. */
  onChange?: (next: Choice[]) => void;
  empty?: string;
};

/** A line of a form or of a page's side: what is chosen, and a sheet to choose it from the repository's own. */
export function PickRow({ title, source, kind, value, multi, onChange, empty = 'None' }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} disabled={!onChange} style={styles.row} accessibilityRole="button" accessibilityLabel={`${title}: ${value.map((item) => item.label).join(', ') || empty}`}>
        <Text style={styles.title}>{title}</Text>
        <Text style={value.length ? styles.value : styles.empty} numberOfLines={3}>
          {value.map((item) => item.label).join(', ') || empty}
        </Text>
        {onChange ? <Ionicons name="chevron-down" size={15} color={colors.textFaint} /> : null}
      </Pressable>
      {open && onChange ? (
        <Sheet visible title={title} onClose={() => setOpen(false)}>
          <PickList
            source={source}
            kind={kind}
            value={value}
            multi={multi}
            onDone={(next) => {
              setOpen(false);
              onChange(next);
            }}
          />
        </Sheet>
      ) : null}
    </>
  );
}

function PickList({ source, kind, value, multi, onDone }: { source: ChoiceSource; kind: ChoiceKind; value: readonly Choice[]; multi?: boolean; onDone: (next: Choice[]) => void }) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<readonly Choice[]>(value);
  const read = useChoices(source, kind, useDeferredValue(query.trim()), true);
  const found = read.data?.choices ?? [];
  const has = (key: string) => picked.some((item) => item.key === key);
  // What is ticked stays listed even when the search does not find it.
  const options = [...picked.filter((item) => !found.some((other) => other.key === item.key)), ...found];
  const flip = (item: Choice) => {
    if (!multi) {
      onDone(has(item.key) && kind !== 'branches' ? [] : [item]);
      return;
    }
    setPicked(has(item.key) ? picked.filter((other) => other.key !== item.key) : [...picked, item]);
  };
  return (
    <View style={styles.list}>
      <Field value={query} onChangeText={setQuery} placeholder="Filter" accessibilityLabel="Filter" />
      {read.isLoading ? <ActivityIndicator color={colors.accent} /> : null}
      <ErrorText>{read.error?.message}</ErrorText>
      {options.map((item) => (
        <Pressable key={item.key} onPress={() => flip(item)} style={styles.option} accessibilityRole="checkbox" accessibilityState={{ checked: has(item.key) }}>
          <Ionicons name={has(item.key) ? 'checkbox' : 'square-outline'} size={20} color={has(item.key) ? colors.accent : colors.textDim} />
          <Text style={[styles.value, item.color ? { color: labelColor(item.color) ?? colors.text } : null]} numberOfLines={1}>
            {item.label}
          </Text>
        </Pressable>
      ))}
      {read.data && !options.length ? <Text style={formStyles.empty}>Nothing found.</Text> : null}
      {multi ? <PrimaryButton label="Done" onPress={() => onDone([...picked])} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40, paddingVertical: 4 },
  title: { color: colors.textDim, fontSize: 13, fontWeight: '600', width: 92 },
  value: { flex: 1, color: colors.text, fontSize: 14 },
  empty: { flex: 1, color: colors.textFaint, fontSize: 14 },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.xs },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 42 },
});
