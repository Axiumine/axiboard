// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useRef, useState, type RefObject } from 'react';
import { Pressable, StyleSheet, View, type FlatList } from 'react-native';

import { useGlobalSettings } from '@/settings/queries';
import { colors, spacing } from '@/theme';
import type { ChatRow } from '@axiboard/shared/chat/chat-groups';
import { promptsOf } from '@axiboard/shared/chat/prompts';
import { usePromptKeys } from './prompt-keys';
import { promptStep } from './prompt-steps';
import { PromptsSheet, type Earlier } from './PromptsSheet';

type Props = Earlier & { list: RefObject<FlatList<ChatRow> | null>; rows: readonly ChatRow[]; shown: RefObject<ReadonlySet<string>>; now: number };

/** Previous and Next prompt and the list of the prompts, beside the conversation, while Settings › Features leaves them on. */
export function PromptArrows(props: Props) {
  const on = useGlobalSettings().data?.values.promptNavigation !== false;
  return on && (props.rows.length || props.earlier) ? <Arrows {...props} /> : null;
}

function Arrows({ list, rows, shown, now, ...earlier }: Props) {
  const at = useRef<string | null>(null);
  const [listed, setListed] = useState(false);
  const goTo = (index: number) => {
    at.current = rows[index]?.id ?? null;
    // The list is upside down: the end of its window is the top of what is seen.
    list.current?.scrollToIndex({ index, viewPosition: 1, animated: true });
  };
  const step = (direction: -1 | 1) => {
    const index = promptStep(rows, shown.current, at.current, direction);
    if (index !== null) goTo(index);
  };
  const pick = (id: string) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) goTo(index);
  };
  // In reading order: the rows are newest first.
  const prompts = useMemo(() => (listed ? promptsOf(rows.flatMap((row) => (row.kind === 'item' ? [row.item] : [])).reverse()) : []), [listed, rows]);
  usePromptKeys(step);
  return (
    <View style={styles.arrows} pointerEvents="box-none">
      <Pressable onPress={() => step(-1)} style={styles.arrow} accessibilityRole="button" accessibilityLabel="Previous prompt">
        <Ionicons name="chevron-up" size={18} color={colors.text} />
      </Pressable>
      <Pressable onPress={() => step(1)} style={styles.arrow} accessibilityRole="button" accessibilityLabel="Next prompt">
        <Ionicons name="chevron-down" size={18} color={colors.text} />
      </Pressable>
      <Pressable onPress={() => setListed(true)} style={styles.arrow} accessibilityRole="button" accessibilityLabel="Prompts">
        <Ionicons name="list" size={18} color={colors.text} />
      </Pressable>
      {listed ? <PromptsSheet prompts={prompts} now={now} onPick={pick} onClose={() => setListed(false)} {...earlier} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  arrows: { position: 'absolute', right: spacing.sm, top: spacing.sm, gap: spacing.xs, zIndex: 1 },
  arrow: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
});
