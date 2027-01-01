// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useStatusBarShown } from '@/computer/StatusBar';
import { useShown } from '@/layout/shown';
import { useAreaWidth } from '@/layout/size';
import { request, useCapability, useConnection } from '@/store/connection';
import { chrome, colors } from '@/theme';
import { computerFigures, quotaFigures, type FigureLevel } from '@/usage/header-figures';
import { useQuotas } from '@/usage/useQuotas';
import { CliMark, PartIcon } from './FigureIcons';

/** The computer is measured again this often, while the page is on screen. The quotas keep their own pace: they come from the CLIs' servers. */
const MEASURE_MS = 10_000;

/** The room a phone held upright has: beside more than five figures it takes the percent signs away, so the computer's name keeps some. */
const crowded = (count: number, width: number) => count > 5 && width < 440;

const ICON = 12;
const LEVEL = { low: undefined, mid: { color: colors.attention }, high: { color: colors.danger } } as const;

/** A number, with its letter before it when it has one. */
function Percent({ percent, level, sign, bare }: { percent: number; level: FigureLevel; sign?: string; bare: boolean }) {
  return (
    <>
      {sign ? (
        <Text style={styles.sign} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {sign}
        </Text>
      ) : null}
      <Text style={[styles.number, LEVEL[level]]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {bare ? percent : `${percent}%`}
      </Text>
    </>
  );
}

type Group = { icon: ComponentProps<typeof Ionicons>['name']; name: string; /** How many figures it draws: its share of the room the line has left. */ parts: number; spoken: readonly string[]; onPress: () => void; children: ReactNode };

/** The figures of a page, which open it; the page's icon until there is a figure. */
function FigureGroup({ icon, name, parts, spoken, onPress, children }: Group) {
  return (
    <Pressable onPress={onPress} hitSlop={{ bottom: 14 }} style={({ pressed }) => [styles.group, { flexGrow: Math.max(1, parts) }, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={[name, ...spoken].join('. ')}>
      <View />
      {spoken.length ? children : <Ionicons name={icon} size={15} color={colors.textDim} />}
    </Pressable>
  );
}

/**
 * The Task Manager and Stats, one press away beside the computer's name under every title: the first with the computer's
 * CPU, free memory and free disk, the second with what is left of Claude and Codex. Not where the status bar says it already.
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
  const left = quotas.flatMap(({ figures }) => figures);
  const bare = crowded(computer.length + left.length, width);
  return (
    <>
      {measures ? (
        <FigureGroup icon="hardware-chip-outline" name="Task Manager" parts={computer.length} spoken={computer.map(({ spoken }) => spoken)} onPress={() => router.push('/processes')}>
          {computer.map(({ part, percent, level }) => (
            <View key={part} style={styles.figure}>
              <PartIcon part={part} size={ICON} />
              <Percent percent={percent} level={level} bare={bare} />
            </View>
          ))}
        </FigureGroup>
      ) : null}
      <FigureGroup icon="bar-chart-outline" name="Stats" parts={quotas.length} spoken={left.map(({ spoken }) => spoken)} onPress={() => router.push('/stats')}>
        {quotas.map(({ cli, figures }) => (
          <View key={cli} style={styles.figure}>
            <CliMark cli={cli} size={ICON} />
            {figures.map(({ sign, percent, level }) => (
              <Percent key={sign} sign={sign} percent={percent} level={level} bare={bare} />
            ))}
          </View>
        ))}
      </FigureGroup>
    </>
  );
}

const styles = StyleSheet.create({
  // The line is full from edge to edge: the room left goes before each figure in equal parts (before the first one too, hence
  // the empty view), and the last one ends at the right. A figure that grows by itself would take the whole line.
  group: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24, gap: 8 },
  figure: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  number: { color: chrome.header.text, fontSize: 12, lineHeight: 16, includeFontPadding: false, fontVariant: ['tabular-nums'] },
  sign: { color: colors.textDim, fontSize: 12, lineHeight: 16, includeFontPadding: false },
  pressed: { opacity: 0.5 },
});
