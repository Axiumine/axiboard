// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, type RefObject } from 'react';
import { Pressable, StyleSheet, View, type FlatList } from 'react-native';

import { useGlobalSettings } from '@/settings/queries';
import { colors, spacing } from '@/theme';
import type { ChatRow } from '@axiboard/shared/chat/chat-groups';
import { usePromptKeys } from './prompt-keys';
import { promptStep } from './prompt-steps';

type Props = { list: RefObject<FlatList<ChatRow> | null>; rows: readonly ChatRow[]; shown: RefObject<ReadonlySet<string>> };

/** Previous and Next prompt, beside the conversation, while Settings › Features leaves them on. */
export function PromptArrows(props: Props) {
  const on = useGlobalSettings().data?.values.promptNavigation !== false;
  return on && props.rows.length ? <Arrows {...props} /> : null;
}

function Arrows({ list, rows, shown }: Props) {
  const at = useRef<string | null>(null);
  const step = (direction: -1 | 1) => {
    const index = promptStep(rows, shown.current, at.current, direction);
    if (index === null) return;
    at.current = rows[index]?.id ?? null;
    // The list is upside down: the end of its window is the top of what is seen.
    list.current?.scrollToIndex({ index, viewPosition: 1, animated: true });
  };
  usePromptKeys(step);
  return (
    <View style={styles.arrows} pointerEvents="box-none">
      <Pressable onPress={() => step(-1)} style={styles.arrow} accessibilityRole="button" accessibilityLabel="Previous prompt">
        <Ionicons name="chevron-up" size={18} color={colors.text} />
      </Pressable>
      <Pressable onPress={() => step(1)} style={styles.arrow} accessibilityRole="button" accessibilityLabel="Next prompt">
        <Ionicons name="chevron-down" size={18} color={colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  arrows: { position: 'absolute', right: spacing.sm, top: spacing.sm, gap: spacing.xs, zIndex: 1 },
  arrow: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
});
