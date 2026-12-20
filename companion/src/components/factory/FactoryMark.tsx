// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text } from 'react-native';

import { markView } from '@/factory/mark-model';
import type { FactoryMarks } from '@/factory/mark-model';
import { colors, spacing } from '@/theme';
import type { FactoryRemoteAction } from '@axiboard/shared/remote/dto-factory';

/**
 * The mark of the factory on a row of the plan or of the todos: a sparkle that marks the item for the next run of the queue, or, once
 * a job works on it, the stage the job is in. Nothing while the factory is off, or for a row with no key (a plan still in its files).
 */
export function FactoryMark({ factory, itemKey, busy, onSend }: { factory: FactoryMarks | null; itemKey: string | null; busy: boolean; onSend: (action: FactoryRemoteAction) => void }) {
  const view = markView(factory, itemKey);
  if (view === null) return null;
  if (view.kind === 'chip') return <Text style={styles.chip} accessibilityLabel={view.title} numberOfLines={1}>{view.text}</Text>;
  return (
    <Pressable
      onPress={() => onSend(view.request)}
      disabled={busy}
      hitSlop={11}
      style={[styles.mark, view.on && styles.markOn]}
      accessibilityRole="button"
      accessibilityLabel={view.title}
      accessibilityState={{ selected: view.on }}
    >
      <Ionicons name={view.on ? 'sparkles' : 'sparkles-outline'} size={14} color={view.on ? colors.accent : colors.textFaint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  mark: { padding: 4, borderRadius: 6 },
  markOn: { backgroundColor: colors.raised },
  chip: { color: colors.accent, fontSize: 11, fontWeight: '600', paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: 6, backgroundColor: colors.raised, overflow: 'hidden' },
});
