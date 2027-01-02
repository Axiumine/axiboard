// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chips, Label } from '@/components/form';
import { HeaderButton } from '@/components/HeaderButton';
import { Sheet } from '@/components/Sheet';
import { COLUMN_CHOICES, OWN_SIZES, ROW_CHOICES, SIZES, parseOverviewView, steppedSize, useOverviewView } from '@/sessions/overview-view';
import { loadPrefs } from '@/store/prefs';
import { colors, spacing } from '@/theme';

const counts = (choices: readonly number[]) => choices.map((count) => ({ key: String(count), label: count ? String(count) : 'Auto' }));
const COLUMNS = counts(COLUMN_CHOICES);
const ROWS = counts(ROW_CHOICES);

/** Less, how much, more: "Auto" while it is the card's own. */
function SizeRow({ label, size, least, most, onStep }: { label: string; size: number; least: number; most: number; onStep: (direction: 1 | -1) => void }) {
  const step = (name: 'remove' | 'add', words: string, direction: 1 | -1, off: boolean) => (
    <Pressable onPress={() => onStep(direction)} disabled={off} style={({ pressed }) => [styles.step, pressed && styles.pressed, off && styles.off]} accessibilityRole="button" accessibilityLabel={`${words} ${label.toLowerCase()}`} accessibilityState={{ disabled: off }}>
      <Ionicons name={name} size={18} color={colors.text} />
    </Pressable>
  );
  return (
    <View style={styles.size}>
      <Text style={styles.sizeLabel}>{label}</Text>
      {step('remove', 'Less', -1, size === least)}
      <Text style={styles.number} accessibilityLiveRegion="polite">
        {size || 'Auto'}
      </Text>
      {step('add', 'More', 1, size === most)}
    </View>
  );
}

/**
 * The View menu, as the desktop's: columns and rows, or the size of a card, whichever was said last; the groups as sections or
 * carousels, which way these go and whether their cards share the room; and Reset view for the sizes.
 */
export function OverviewViewButton() {
  const [open, setOpen] = useState(false);
  const chosen = useOverviewView((s) => s.view);
  const change = useOverviewView((s) => s.change);
  const view = chosen ?? parseOverviewView(loadPrefs().overviewView);
  return (
    <>
      <HeaderButton icon="grid-outline" label="View" accessibilityLabel="View" onPress={() => setOpen(true)} />
      <Sheet visible={open} title="View" onClose={() => setOpen(false)} closeLabel="Done">
        <View style={styles.body}>
          <Label>Columns</Label>
          <Chips items={COLUMNS} selected={String(view.columns)} onSelect={(key) => change({ columns: Number(key), cardWidth: 0 })} />
          <SizeRow label="Card width" size={view.cardWidth} {...SIZES.cardWidth} onStep={(direction) => change({ cardWidth: steppedSize('cardWidth', view.cardWidth, direction), columns: 0 })} />
          <Label>Rows on a page</Label>
          <Chips items={ROWS} selected={String(view.rows)} onSelect={(key) => change({ rows: Number(key), cardHeight: 0 })} />
          <SizeRow label="Card height" size={view.cardHeight} {...SIZES.cardHeight} onStep={(direction) => change({ cardHeight: steppedSize('cardHeight', view.cardHeight, direction), rows: 0 })} />
          <Label>Groups as</Label>
          <Chips
            items={[
              { key: 'sections', label: 'Sections' },
              { key: 'carousels', label: 'Carousels' },
            ]}
            selected={view.carousels ? 'carousels' : 'sections'}
            onSelect={(key) => change({ carousels: key === 'carousels' })}
          />
          {view.carousels ? (
            <>
              <Label>Carousels go</Label>
              <Chips
                items={[
                  { key: 'across', label: 'Across' },
                  { key: 'down', label: 'Down' },
                ]}
                selected={view.axis}
                onSelect={(axis) => change({ axis })}
              />
              <Label>Cards in a carousel</Label>
              <Chips
                items={[
                  { key: 'fit', label: 'Fit' },
                  { key: 'scroll', label: 'Scroll' },
                ]}
                selected={view.fit ? 'fit' : 'scroll'}
                onSelect={(key) => change({ fit: key === 'fit' })}
              />
            </>
          ) : null}
          <Pressable onPress={() => change(OWN_SIZES)} style={({ pressed }) => [styles.reset, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.resetText}>Reset view</Text>
          </Pressable>
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.xl, paddingBottom: spacing.sm, gap: spacing.sm },
  size: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  sizeLabel: { flex: 1, color: colors.text, fontSize: 15 },
  step: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface },
  number: { minWidth: 48, color: colors.text, fontSize: 15, textAlign: 'center', fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.7 },
  off: { opacity: 0.4 },
  reset: { minHeight: 44, justifyContent: 'center' },
  resetText: { color: colors.accent, fontSize: 15 },
});
