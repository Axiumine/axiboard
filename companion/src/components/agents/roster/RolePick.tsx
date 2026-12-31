// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The field of an agent's place in a project: a label and the list of agents.

import { StyleSheet, Text, View } from 'react-native';

import { SelectRow } from '@/components/form';
import { colors, spacing } from '@/theme';
import type { Choice } from '@/worktrees/model';

export type RoleChoice = { shown: boolean; choices: Choice[]; chosen: string; busy: boolean; pick: (id: string) => void };

/** `title` names the field for a screen reader and heads its list; `label` is what is written above it. */
export function RolePick({ value, title, label, help }: { value: RoleChoice; title: string; label: string; help?: string }) {
  if (!value.shown) return null;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {help ? <Text style={styles.help}>{help}</Text> : null}
      <SelectRow title={title} choices={value.choices} selected={value.chosen} onSelect={value.pick} loading={value.busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: spacing.md, gap: 6 },
  label: { color: colors.text, fontSize: 15, fontWeight: '600' },
  help: { color: colors.textFaint, fontSize: 12, lineHeight: 17 },
});
