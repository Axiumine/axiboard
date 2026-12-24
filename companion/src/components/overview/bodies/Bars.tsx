// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useCardScale } from '@/overview/fit';
import { colors, spacing } from '@/theme';
import { columnsWithText, percentOf } from '@axiboard/shared/overview/content';
import type { Action, Bar } from '@axiboard/shared/overview/types';
import { CardText } from '../CardText';
import { ActionArea, More, TONES, type RunAction } from './parts';

// Bars: each with its text, one under the other as a list or side by side as columns.

type BarsProps = { bars: readonly Bar[]; as: 'list' | 'columns'; height: number; width: number; title: string; opens: Action | null; onAction: RunAction };

const colorOf = ({ tone }: Bar): string => (tone && tone !== 'neutral' ? TONES[tone] : colors.accent);

function BarBox({ bar, style, onAction, children }: { bar: Bar; style: StyleProp<ViewStyle>; onAction: RunAction; children: ReactNode }) {
  const all = `${bar.label}: ${bar.text}`;
  return bar.open
    ? <ActionArea action={bar.open} label={all} style={style} onAction={onAction}>{children}</ActionArea>
    : <View style={style} accessible accessibilityLabel={all}>{children}</View>;
}

function BarList({ bars, height, width, title, opens, onAction }: Omit<BarsProps, 'as'>) {
  const { fit, quietBar, tightTo } = useCardScale();
  const isTight = width <= tightTo;
  // As high as each other: with one that can be pressed, all are as high as a finger needs.
  const row = bars.some(({ open }) => open) ? fit.heights.bar : quietBar;
  const { count, more } = fit.fitRows(height, bars.map(() => row));
  return (
    <>
      {bars.slice(0, count).map((bar) => (
        <BarBox key={bar.key} bar={bar} style={[styles.bar, { height: row }]} onAction={onAction}>
          <CardText style={isTight ? styles.tightLabel : styles.label} numberOfLines={1}>{bar.label}</CardText>
          {isTight ? null : <View style={styles.track}><View style={[styles.part, { width: percentOf(bar.share), backgroundColor: colorOf(bar) }]} /></View>}
          <CardText style={[styles.text, isTight && styles.tightText]} numberOfLines={1}>{bar.text}</CardText>
        </BarBox>
      ))}
      <More more={more} shown={count} isLeast={false} title={title} opens={opens} onAction={onAction} />
    </>
  );
}

/** The texts of the tallest column and of the last one are in sight, the others are only read out: there is no room for all. */
function Columns({ bars, height, onAction }: Pick<BarsProps, 'bars' | 'height' | 'onAction'>) {
  const { line } = useCardScale();
  const top = line(TOP);
  const withText = columnsWithText(bars);
  return (
    <View style={[styles.columns, { height }]}>
      {bars.map((bar, index) => (
        <BarBox key={bar.key} bar={bar} style={styles.column} onAction={onAction}>
          <View style={[styles.fill, { paddingTop: top }]}>
            {withText.has(index) ? <CardText style={[styles.top, { height: top, marginTop: -top }]} numberOfLines={1} adjustsFontSizeToFit>{bar.text}</CardText> : null}
            <View style={[styles.body, { height: percentOf(bar.share), backgroundColor: colorOf(bar) }, index < bars.length - 1 && !bar.tone && styles.earlier]} />
          </View>
          <CardText style={[styles.unit, { height: line(UNIT) }]} numberOfLines={1} adjustsFontSizeToFit>{bar.label}</CardText>
        </BarBox>
      ))}
    </View>
  );
}

export function Bars({ as, ...props }: BarsProps) {
  return as === 'list' ? <BarList {...props} /> : <Columns {...props} />;
}

/** Over a column, for its text, and under it for its name. A large text shrinks to the width of the column. */
const TOP = 18;
const UNIT = 16;

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: 8 },
  label: { width: '32%', color: colors.text, fontSize: 14 },
  tightLabel: { flex: 1, color: colors.text, fontSize: 14 },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.08)' },
  part: { height: 6, borderRadius: 3 },
  text: { minWidth: 40, maxWidth: '50%', color: colors.textDim, fontSize: 13, textAlign: 'right', fontVariant: ['tabular-nums'] },
  tightText: { maxWidth: '70%' },
  columns: { flexDirection: 'row', gap: spacing.sm },
  column: { flex: 1, alignItems: 'center', gap: 4, borderRadius: 6 },
  fill: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'flex-end' },
  top: { color: colors.text, fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  body: { width: '60%', maxWidth: 32, minHeight: 2, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  earlier: { opacity: 0.55 },
  unit: { maxWidth: '100%', color: colors.textDim, fontSize: 12, lineHeight: UNIT },
});
