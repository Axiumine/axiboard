// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The heading of what needs the user: a tap folds the list to this line, with the first thing that waits, and another opens it.
// Nothing can be taken off the list, only answered.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text } from 'react-native';

import { SIDE_EDGE } from '@/computer/look';
import { useNeedsFold } from '@/needs/needs-fold';
import { useAsItWasAt } from '@/store/last-online';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import type { EveryNeed } from '@axiboard/shared/overview/everywhere';

export function NeedsHead({ needs }: { needs: readonly EveryNeed[] }) {
  const { isFolded, toggle } = useNeedsFold();
  const at = useAsItWasAt();
  const count = at ? `${needs.length} at ${at}` : String(needs.length);
  return (
    <Pressable onPress={toggle} style={({ pressed }) => [styles.head, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Needs you, ${count}`} accessibilityState={{ expanded: !isFolded }}>
      <Ionicons name={isFolded ? 'chevron-forward' : 'chevron-down'} size={14} color={colors.attention} />
      <Text style={styles.title}>Needs you</Text>
      <Text style={styles.count}>{count}</Text>
      {isFolded ? (
        <Text style={styles.first} numberOfLines={1}>
          {needs[0]?.row.text}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: { minHeight: ON_COMPUTER ? 28 : 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: SIDE_EDGE },
  title: { color: colors.attention, fontSize: 13, fontWeight: '600' },
  count: { color: colors.textDim, fontSize: 12, fontVariant: ['tabular-nums'] },
  first: { flex: 1, minWidth: 0, color: colors.textDim, fontSize: 12.5, paddingStart: spacing.xs },
  pressed: { opacity: 0.6 },
});
