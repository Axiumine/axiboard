// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces the lists and the pages of issues, merge requests and pipelines draw the same.
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { actionStyles as s } from '@/components/actions/parts';
import { labelColor } from '@/gitlab/model';
import { colors, spacing } from '@/theme';

/** A repository's labels: the name on the colour the service gave it, or on the surface when it gave none. */
export function LabelPills({ labels }: { labels: readonly { name: string; color: string }[] }) {
  if (!labels.length) return null;
  return (
    <View style={styles.pills}>
      {labels.map((label) => {
        const tint = labelColor(label.color);
        return (
          <View key={label.name} style={[styles.pill, { backgroundColor: tint ? `${tint}33` : 'rgba(255,255,255,0.07)', borderColor: tint ?? 'transparent', borderWidth: tint ? StyleSheet.hairlineWidth : 0 }]}>
            <Text style={[styles.pillText, { color: colors.text }]} numberOfLines={1}>
              {label.name}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function Loading({ text }: { text: string }) {
  return (
    <View style={s.loading}>
      <ActivityIndicator color={colors.accent} />
      <Text style={s.emptyText}>{text}</Text>
    </View>
  );
}

export function Problem({ title, text, onRetry }: { title: string; text: string; onRetry?: () => void }) {
  return (
    <View style={s.center}>
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptyText}>{text}</Text>
      {onRetry ? (
        <Pressable onPress={onRetry} accessibilityRole="button">
          <Text style={s.link}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export const partStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  title: { color: colors.text, fontSize: 15, fontWeight: '600', lineHeight: 20 },
  meta: { color: colors.textFaint, fontSize: 12, marginTop: 3 },
  flex: { flex: 1, minWidth: 0 },
  more: { alignItems: 'center', paddingVertical: spacing.lg },
});

/** The pills of a row: labels here, states in components/gitlab/parts.tsx. */
export const pillStyles = StyleSheet.create({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 4 },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, maxWidth: 220 },
  pillText: { fontSize: 11.5, fontWeight: '600' },
});

const styles = pillStyles;
