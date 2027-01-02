// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, spacing } from '@/theme';
import type { CodeProblem } from '@axiboard/shared/remote/dto-code';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** How much the language server found wrong in the file, and what is wrong at the cursor; a press lists it all. */
export function ProblemsLine({ problems, here, onPress }: { problems: CodeProblem[]; here: string; onPress: () => void }) {
  const errors = problems.filter(({ severity }) => severity === 'error').length;
  const warnings = problems.filter(({ severity }) => severity === 'warning').length;
  if (!errors && !warnings && !here) return null;
  const label = [errors ? plural(errors, 'error') : '', warnings ? plural(warnings, 'warning') : ''].filter(Boolean).join(', ') || 'Problems';
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.line, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={here ? `${label}: ${here}` : label}>
      {errors ? <Ionicons name="close-circle" size={14} color={colors.danger} /> : null}
      {errors ? <Text style={styles.count}>{errors}</Text> : null}
      {warnings ? <Ionicons name="warning" size={14} color={colors.attention} /> : null}
      {warnings ? <Text style={styles.count}>{warnings}</Text> : null}
      <Text style={styles.here} numberOfLines={2}>
        {here}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 30, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.raised },
  count: { color: colors.textDim, fontSize: 12, marginEnd: spacing.xs },
  here: { flex: 1, color: colors.text, fontSize: 12 },
});
