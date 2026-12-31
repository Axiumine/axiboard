// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useStatusBarShown } from '@/computer/StatusBar';
import { useShown } from '@/layout/shown';
import { useAreaWidth } from '@/layout/size';
import { request, useCapability, useConnection } from '@/store/connection';
import { chrome, colors, spacing } from '@/theme';
import { computerFigures, quotaFigures, type Figure } from '@/usage/header-figures';
import { useQuotas } from '@/usage/useQuotas';

/** The computer is measured again this often, while the page is on screen. The quotas keep their own pace: they come from the CLIs' servers. */
const MEASURE_MS = 10_000;

/** How the row fits a phone held upright: five figures take their short names under 380 points; more take them under 440, and leave the icons out under 412. */
function fitOf(count: number, width: number): { short: boolean; icons: boolean } {
  if (count > 5) return { short: width < 440, icons: width >= 412 };
  return { short: count === 5 && width < 380, icons: true };
}

const LEVEL = { low: undefined, mid: { color: colors.attention }, high: { color: colors.danger } } as const;

type Group = { icon: ComponentProps<typeof Ionicons>['name']; name: string; figures: readonly Figure[]; fit: ReturnType<typeof fitOf>; onPress: () => void };

/** An icon with its figures, which open its page; the page's name until there is a figure. */
function FigureGroup({ icon, name, figures, fit, onPress }: Group) {
  const spoken = [name, ...figures.map((figure) => figure.spoken)].join('. ');
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.group, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={spoken}>
      {fit.icons ? <Ionicons name={icon} size={18} color={colors.textDim} /> : null}
      {figures.length ? null : <Text style={styles.label}>{name}</Text>}
      {figures.map(({ key, percent, label, short, level }) => (
        <View key={key} style={styles.figure}>
          <Text style={[styles.number, LEVEL[level]]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
            {percent}%
          </Text>
          <Text style={styles.label} numberOfLines={1} maxFontSizeMultiplier={1.2}>
            {fit.short ? short : label}
          </Text>
        </View>
      ))}
    </Pressable>
  );
}

/**
 * The Task Manager and Stats, one press away under every title: the first with the computer's CPU, free memory and free
 * disk, the second with what is left of Claude and Codex. Not where the status bar says it already.
 */
export function HeaderFigures() {
  const width = useAreaWidth();
  const inBar = useStatusBarShown();
  const shown = useShown() && !inBar;
  const online = useConnection((s) => s.status.state === 'online');
  const measures = useCapability('get-process-usage');
  // The Task Manager's query: one measurement serves both.
  const usage = useQuery({
    queryKey: ['process-usage'],
    queryFn: () => request('get-process-usage', [], { timeoutMs: 20000 }),
    enabled: online && measures && shown,
    refetchInterval: MEASURE_MS,
    meta: { quiet: true },
  });
  const quotas = quotaFigures(useQuotas(shown));
  if (inBar) return null;
  const computer = online ? computerFigures(usage.data) : [];
  const fit = fitOf(computer.length + quotas.length, width);
  return (
    <View style={styles.row}>
      {measures ? <FigureGroup icon="hardware-chip-outline" name="Task Manager" figures={computer} fit={fit} onPress={() => router.push('/processes')} /> : null}
      {measures ? <View style={styles.divider} /> : null}
      <FigureGroup icon="bar-chart-outline" name="Stats" figures={quotas} fit={fit} onPress={() => router.push('/stats')} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingStart: spacing.lg, paddingEnd: spacing.md, paddingBottom: spacing.xs, backgroundColor: chrome.header.background },
  group: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0, minHeight: 44, gap: 10 },
  figure: { flexShrink: 1, minWidth: 0 },
  number: { color: chrome.header.text, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  label: { color: colors.textDim, fontSize: 12 },
  divider: { width: StyleSheet.hairlineWidth, height: 24, backgroundColor: colors.border },
  pressed: { opacity: 0.5 },
});
