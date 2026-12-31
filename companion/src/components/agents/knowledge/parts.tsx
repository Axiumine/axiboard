// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces of the Memory and Skills tabs: a row of buttons, the warnings, and what a list says before it is read.

import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '@/theme';

export type Action = { label: string; onPress: () => void; disabled?: boolean; danger?: boolean; name?: string; selected?: boolean };

/** The buttons under an entry, a skill or a toolbar. */
export function Actions({ items }: { items: readonly (Action | null | false)[] }) {
  return (
    <View style={styles.actions}>
      {items.map((item) =>
        item ? (
          <Pressable
            key={item.label}
            onPress={item.onPress}
            disabled={item.disabled}
            style={({ pressed }) => [styles.button, item.selected && styles.selected, pressed && styles.pressed, item.disabled && styles.off]}
            accessibilityRole="button"
            accessibilityLabel={item.name ?? item.label}
            accessibilityState={{ disabled: !!item.disabled, selected: item.selected }}
          >
            <Text style={[styles.buttonText, item.danger && styles.danger]}>{item.label}</Text>
          </Pressable>
        ) : null,
      )}
    </View>
  );
}

/** What was noticed in a text, or what is no longer valid, above it. */
export function Warnings({ warnings }: { warnings: readonly string[] | undefined }) {
  if (!warnings?.length) return null;
  return (
    <View>
      {warnings.map((warning) => (
        <Text key={warning} style={styles.warn}>
          {warning}
        </Text>
      ))}
    </View>
  );
}

type Read = { data: unknown; error: Error | null; online: boolean; reload: () => unknown };

/**
 * The content once something was read; before that, loading, the computer's refusal with Retry, or that it is not connected.
 * What was read stays on screen while the connection is down.
 */
export function ReadState({ read, children }: { read: Read; children: ReactNode }) {
  if (read.data !== undefined) return <>{children}</>;
  if (read.error)
    return (
      <View style={styles.state}>
        <Text style={styles.warn} accessibilityLiveRegion="polite">
          {read.error.message}
        </Text>
        <Actions items={[{ label: 'Retry', onPress: () => void read.reload() }]} />
      </View>
    );
  if (!read.online) return <Text style={[styles.note, styles.state]}>The computer is not connected.</Text>;
  return (
    <View style={styles.state} accessible accessibilityLabel="Loading">
      <ActivityIndicator color={colors.accent} />
    </View>
  );
}

export const styles = StyleSheet.create({
  content: { paddingBottom: 48 },
  head: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: spacing.sm },
  item: { paddingVertical: spacing.sm, gap: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  text: { color: colors.text, fontSize: 15, lineHeight: 21 },
  name: { color: colors.text, fontSize: 15, fontFamily: 'Menlo' },
  note: { color: colors.textFaint, fontSize: 12, lineHeight: 17 },
  warn: { color: colors.attention, fontSize: 13, lineHeight: 18 },
  removed: { color: colors.textFaint, textDecorationLine: 'line-through', fontSize: 15, lineHeight: 21 },
  link: { color: colors.accent, fontSize: 12 },
  linkBox: { minHeight: 44, justifyContent: 'center' },
  reference: { minHeight: 44, justifyContent: 'center', paddingVertical: spacing.sm, gap: 2 },
  state: { padding: spacing.lg, gap: spacing.sm },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: colors.accent },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: { minHeight: 44, minWidth: 64, paddingHorizontal: spacing.md, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  selected: { borderColor: colors.accent },
  danger: { color: colors.danger },
  pressed: { opacity: 0.6 },
  off: { opacity: 0.4 },
  sheet: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.sm },
  area: { minHeight: 180, maxHeight: 280, textAlignVertical: 'top' },
  diff: { fontFamily: 'Menlo', fontSize: 12, lineHeight: 17 },
  row: { flexDirection: 'row', gap: spacing.md, minHeight: 44, alignItems: 'flex-start', paddingVertical: spacing.sm },
  flex: { flex: 1, gap: 2 },
});
