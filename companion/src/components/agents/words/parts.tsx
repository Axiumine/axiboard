// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The card of the Overview and of the Instructions: a titled section with a note under its title, and a bar.

import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Section } from '@/components/project/Section';
import { colors, spacing } from '@/theme';

export function Card({ title, meta, children }: { title: string; meta?: string; children?: ReactNode }) {
  return (
    <Section title={title}>
      {meta ? <Text style={words.meta}>{meta}</Text> : null}
      {children}
    </Section>
  );
}

/** A figure out of a whole, drawn; the words beside it say the figure. */
export function Bar({ percent }: { percent: number }) {
  return (
    <View style={words.track} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[words.fill, { width: `${Math.max(0, Math.min(100, percent))}%` }]} />
    </View>
  );
}

export const words = StyleSheet.create({
  text: { color: colors.text, fontSize: 14, lineHeight: 20 },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  meta: { color: colors.textFaint, fontSize: 12, marginBottom: spacing.xs },
  warn: { color: colors.attention, fontSize: 13, lineHeight: 18 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden', marginTop: 2 },
  fill: { height: 4, backgroundColor: colors.accent },
});
