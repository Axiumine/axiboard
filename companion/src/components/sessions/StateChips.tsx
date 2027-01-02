// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminals by what they are doing: All, Needs you, Working, Awaiting, Unread, each with how many.
import { useState, type ReactElement } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { shownState, type ShownState } from '@/sessions/model';
import type { ListGroup, SessionFacts } from '@/sessions/view';
import { colors, spacing } from '@/theme';

type Chip = 'all' | 'attention' | 'working' | 'awaiting' | 'unread';

const CHIPS: readonly [Chip, string, readonly ShownState[] | null][] = [
  ['all', 'All', null],
  ['attention', 'Needs you', ['attention']],
  ['working', 'Working', ['busy', 'subagent']],
  ['awaiting', 'Awaiting', ['awaiting']],
  ['unread', 'Unread', ['unread']],
];

/** The groups with the cards of the chosen chip, and the row of chips. */
export function useStateChips(groups: ListGroup[], { live, notices, reviewing }: SessionFacts): { shown: ListGroup[]; chips: ReactElement } {
  const [chosen, setChosen] = useState<Chip>('all');
  const stateOf = (id: string): ShownState => (reviewing?.has(id) ? 'attention' : shownState(id, live[id], notices));
  const cards = groups.flatMap((group) => group.cards);
  const countOf = (states: readonly ShownState[] | null): number => (states ? cards.filter((card) => states.includes(stateOf(card.id))).length : cards.length);
  const states = CHIPS.find(([key]) => key === chosen)?.[2] ?? null;
  const isShown = (id: string): boolean => !states || states.includes(stateOf(id));
  const shown = states ? groups.map((group) => ({ ...group, cards: group.cards.filter((card) => isShown(card.id)), older: [] })).filter((group) => group.cards.length) : groups;
  const chips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.row}>
      {CHIPS.map(([key, label, of]) => (
        <Pressable key={key} onPress={() => setChosen(key)} style={[styles.chip, chosen === key && styles.on]} accessibilityRole="button" accessibilityState={{ selected: chosen === key }}>
          <Text style={[styles.text, chosen === key && styles.textOn]}>{`${label} ${countOf(of)}`}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
  return { shown, chips };
}

const styles = StyleSheet.create({
  // The cards under it must not take its height.
  scroll: { flexGrow: 0, flexShrink: 0 },
  row: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  on: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.18)' },
  text: { color: colors.textDim, fontSize: 15 },
  textOn: { color: colors.text, fontWeight: '600' },
});
