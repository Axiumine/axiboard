// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { progressShare, progressText, type Stat } from '@/activity/model';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import type { ActivityProgress } from '@axiboard/shared/activity-types';

// The small pieces of the Activity tab, shared by its views: a bar of choices, the totals, a row with a figure at its end, a button,
// the line that says how much of the past is read, and the words for loading, nothing and failure.

/** A bar of choices, one picked: the views of the tab, and the periods. */
export function ChoiceBar<K extends string>({ label, items, value, onChange }: { label: string; items: readonly { key: K; label: string }[]; value: K; onChange: (key: K) => void }) {
  return (
    <View style={styles.box} accessibilityRole="tablist" accessibilityLabel={label}>
      {items.map((item) => {
        const on = item.key === value;
        return (
          <Pressable key={item.key} onPress={() => onChange(item.key)} style={[styles.option, on && styles.optionOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
            <Text style={[styles.optionText, on && styles.optionTextOn]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Figures in a grid of tiles: two to a row on a phone, as many as fit on a computer. */
export function StatGrid({ stats }: { stats: readonly Stat[] }) {
  return (
    <View style={styles.grid}>
      {stats.map(({ label, value }) => (
        <View key={label} style={styles.tile} accessible accessibilityLabel={`${label}: ${value}`}>
          <Text style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>
            {value}
          </Text>
          <Text style={styles.tileLabel}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

/** A row: a title and a line under it, and a figure at its end. A tap on it, when there is something to do. */
export function Line({ title, detail, trailing, mono, danger, onPress }: { title: string; detail?: string; trailing?: string; mono?: boolean; danger?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.line, pressed && styles.pressed]} accessibilityRole={onPress ? 'button' : undefined}>
      <View style={styles.lineBody}>
        <Text style={[styles.lineTitle, mono && styles.mono, danger && styles.danger]} numberOfLines={2}>
          {title}
        </Text>
        {detail ? (
          <Text style={styles.lineDetail} numberOfLines={3}>
            {detail}
          </Text>
        ) : null}
      </View>
      {trailing ? (
        <Text style={styles.trailing} numberOfLines={1}>
          {trailing}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** A thin bar filled to `share` (0 to 1). */
export function Bar({ share }: { share: number }) {
  return (
    <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}>
      <View style={[styles.fill, { width: `${Math.round(Math.min(1, Math.max(0, share)) * 100)}%` }]} />
    </View>
  );
}

/** "Reading past sessions: 12 of 340 transcripts", with its bar, while there is still past to read. */
export function ProgressLine({ progress }: { progress: ActivityProgress | null }) {
  if (!progress) return null;
  return (
    <View style={styles.progress}>
      <Text style={styles.progressText}>{progressText(progress)}</Text>
      <Bar share={progressShare(progress)} />
    </View>
  );
}

/** A button of the tab, as the Factory tab's. */
export function ActivityButton({ label, onPress, busy, disabled }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean }) {
  const off = busy || disabled;
  return (
    <Pressable onPress={onPress} disabled={off} style={({ pressed }) => [styles.button, off && styles.off, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ disabled: !!off, busy: !!busy }}>
      {busy ? <ActivityIndicator size="small" color={colors.accent} /> : null}
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export const Note = ({ children }: { children: ReactNode }) => <Text style={styles.note}>{children}</Text>;
export const Empty = ({ children }: { children: ReactNode }) => <Text style={styles.empty}>{children}</Text>;
export const Failure = ({ error }: { error: unknown }) =>
  error ? (
    <Text style={styles.error} accessibilityLiveRegion="polite">
      {error instanceof Error ? error.message : String(error)}
    </Text>
  ) : null;
export const Loading = () => <ActivityIndicator color={colors.accent} style={styles.loading} />;

export const activityStyles = StyleSheet.create({
  bar: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  barRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
});

const MIN_TILE = ON_COMPUTER ? 120 : 96;

const styles = StyleSheet.create({
  box: { flexDirection: 'row', backgroundColor: colors.background, borderRadius: 10, padding: 3, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, alignSelf: 'flex-start' },
  option: { alignItems: 'center', justifyContent: 'center', borderRadius: 7, paddingHorizontal: spacing.md, minHeight: ON_COMPUTER ? 32 : 38 },
  optionOn: { backgroundColor: 'rgba(122,132,255,0.16)' },
  optionText: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  optionTextOn: { color: '#e4e4fa' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: { flexGrow: 1, flexBasis: MIN_TILE, backgroundColor: colors.raised, borderRadius: 10, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  tileValue: { color: colors.text, fontSize: 20, fontWeight: '600' },
  tileLabel: { color: colors.textFaint, fontSize: 12, marginTop: 2 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingVertical: spacing.sm, minHeight: ON_COMPUTER ? 36 : 44 },
  pressed: { opacity: 0.6 },
  lineBody: { flex: 1, gap: 2 },
  lineTitle: { color: colors.text, fontSize: 14 },
  lineDetail: { color: colors.textFaint, fontSize: 12, lineHeight: 17 },
  mono: { fontFamily: 'Menlo', fontSize: 12.5 },
  danger: { color: colors.danger },
  trailing: { color: colors.textDim, fontSize: 13, fontWeight: '600', maxWidth: '40%' },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.raised, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
  progress: { gap: spacing.xs, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  progressText: { color: colors.textDim, fontSize: 13 },
  button: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: ON_COMPUTER ? 40 : 44, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: 8, backgroundColor: colors.raised },
  buttonText: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  off: { opacity: 0.4 },
  note: { color: colors.textFaint, fontSize: 12, lineHeight: 17, marginTop: spacing.xs },
  empty: { color: colors.textFaint, fontSize: 13, paddingVertical: spacing.sm },
  error: { color: colors.danger, fontSize: 13, paddingVertical: spacing.sm },
  loading: { marginVertical: spacing.xl },
});
