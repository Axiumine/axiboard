// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Card, TableView } from '@/processes/page';
import { colors, spacing } from '@/theme';

// The small pieces of the Task Manager's cards and tables.

/** A 0 to 1 share as a width. */
export function percent(share: number): `${number}%` {
  return `${Math.round(Math.max(0, Math.min(1, share)) * 10000) / 100}%`;
}

export function Button({ label, spoken, onPress, disabled, danger, stop, small }: {
  label: string;
  /** What a screen reader says, when the label alone does not tell which one it is. */
  spoken?: string;
  onPress?: () => void; disabled?: boolean; danger?: boolean; stop?: boolean; small?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [styles.button, small && styles.buttonSmall, danger && styles.buttonDanger, stop && styles.buttonStop, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Text style={[styles.buttonText, small && styles.buttonTextSmall, (danger || stop) && styles.buttonTextDanger]}>{label}</Text>
    </Pressable>
  );
}

const CARDS: Record<Card, string> = { memory: 'Memory', disk: 'Disk', graphs: 'Code graphs' };

/** A card's name, and the button at its top right: the card takes the whole page, or gives it back. */
export function CardHead({ card, title, full, onFill }: { card: Card; title?: string; full: boolean; onFill: (card: Card) => void }) {
  return (
    <View style={styles.head}>
      <Text style={styles.label} accessibilityRole="header">{title ?? CARDS[card]}</Text>
      <Pressable
        onPress={() => onFill(card)}
        hitSlop={12}
        style={({ pressed }) => [styles.fill, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${full ? 'Back to all' : 'Fill the page'}: ${CARDS[card]}`}
      >
        <Ionicons name={full ? 'contract-outline' : 'expand-outline'} size={17} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

const VIEWS: { view: TableView; label: string }[] = [{ view: 'ram', label: 'RAM' }, { view: 'disk', label: 'Disk' }];

/** Which table is under the cards, or both, each under its card. */
export function ViewBar({ view, merged, onShow }: { view: TableView; merged: boolean; onShow: (change: { view?: TableView; merged?: boolean }) => void }) {
  return (
    <View style={styles.views}>
      <View style={styles.segments} accessibilityRole="tablist">
        {VIEWS.map((item) => {
          const on = merged || view === item.view;
          return (
            <Pressable
              key={item.view}
              onPress={() => onShow({ view: item.view })}
              disabled={merged}
              style={[styles.segment, on && styles.segmentOn, merged && styles.disabled]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on, disabled: merged }}
            >
              <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable onPress={() => onShow({ merged: !merged })} hitSlop={8} style={({ pressed }) => [styles.merge, pressed && styles.pressed]} accessibilityRole="checkbox" accessibilityState={{ checked: merged }}>
        <Ionicons name={merged ? 'checkbox' : 'square-outline'} size={19} color={merged ? colors.accent : colors.textDim} />
        <Text style={styles.mergeText}>Merge views</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  button: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.06)' },
  buttonSmall: { paddingHorizontal: 10, paddingVertical: 5 },
  buttonStop: { backgroundColor: 'rgba(224,108,117,0.12)' },
  buttonDanger: { backgroundColor: 'rgba(224,108,117,0.22)' },
  buttonText: { color: colors.text, fontSize: 13.5, fontWeight: '600' },
  buttonTextSmall: { fontSize: 12.5 },
  buttonTextDanger: { color: colors.danger },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.45 },

  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { flex: 1, color: colors.textFaint, fontSize: 11.5, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  fill: { width: 28, height: 28, marginTop: -4, marginRight: -4, marginBottom: -4, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },

  views: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginTop: spacing.sm },
  segments: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 10, padding: 3 },
  segment: { minWidth: 76, paddingHorizontal: spacing.md, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  segmentOn: { backgroundColor: 'rgba(128,136,255,0.2)' },
  segmentText: { color: colors.textDim, fontSize: 13.5, fontWeight: '600' },
  segmentTextOn: { color: colors.text },
  merge: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 6 },
  mergeText: { color: colors.text, fontSize: 13.5 },
});
