// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useCardScale } from '@/overview/fit';
import { colors, spacing } from '@/theme';
import { barText, columnsWithText, hasWideTexts, percentOf } from '@axiboard/shared/overview/content';
import type { Action, Bar } from '@axiboard/shared/overview/types';
import { CardText } from '../CardText';
import { wholeText } from '../explain';
import { ActionArea, More, TONES, type RunAction } from './parts';

// Bars: each with its text, one under the other as a list or side by side as columns, one or two for each label.

type BarsProps = {
  bars: readonly Bar[];
  as: 'list' | 'columns';
  series?: readonly [string, string] | undefined;
  height: number;
  width: number;
  title: string;
  opens: Action | null;
  onAction: RunAction;
};

const colorOf = ({ tone }: Bar): string => (tone && tone !== 'neutral' ? TONES[tone] : colors.accent);

/** A long press reads it whole: there is no room for the text of each column, nor for a long name. */
function BarBox({ bar, title, style, onAction, children }: { bar: Bar; title: string; style: StyleProp<ViewStyle>; onAction: RunAction; children: ReactNode }) {
  const all = barText(bar);
  return bar.open ? (
    <ActionArea action={bar.open} label={all} longPress={wholeText(title, all)} style={style} onAction={onAction}>
      {children}
    </ActionArea>
  ) : (
    <View style={style} accessible accessibilityLabel={all}>
      {children}
    </View>
  );
}

function BarList({ bars, height, width, title, opens, onAction }: Omit<BarsProps, 'as' | 'series'>) {
  const { fit, quietBar, tightTo } = useCardScale();
  const isTight = width <= tightTo;
  // As high as each other: with one that can be pressed, all are as high as a finger needs.
  const row = bars.some(({ open }) => open) ? fit.heights.bar : quietBar;
  const { count, more } = fit.fitRows(
    height,
    bars.map(() => row),
  );
  return (
    <>
      {bars.slice(0, count).map((bar) => (
        <BarBox key={bar.key} bar={bar} title={title} style={[styles.bar, { height: row }]} onAction={onAction}>
          <CardText style={isTight ? styles.tightLabel : styles.label} numberOfLines={1}>
            {bar.label}
          </CardText>
          {isTight ? null : (
            <View style={styles.track}>
              <View style={[styles.part, { width: percentOf(bar.share), backgroundColor: colorOf(bar) }]} />
            </View>
          )}
          <CardText style={[styles.text, isTight && styles.tightText]} numberOfLines={1}>
            {bar.text}
          </CardText>
        </BarBox>
      ))}
      <More more={more} shown={count} isLeast={false} title={title} opens={opens} onAction={onAction} />
    </>
  );
}

/** `wide` is the side its text goes out to, when it is wider than the column. */
type ColumnProps = { share: number; text: string | null; color: string; isHalf?: boolean; wide?: 'left' | 'right' | undefined; style?: StyleProp<ViewStyle> };

function Column({ share, text, color, isHalf = false, wide, style }: ColumnProps) {
  const { line } = useCardScale();
  const top = line(TOP);
  return (
    <View style={[styles.fill, isHalf && !wide && styles.half, wide && (wide === 'left' ? styles.toLeft : styles.toRight), { paddingTop: top }]}>
      {text === null ? null : (
        <CardText style={[styles.top, !isHalf && styles.wider, { height: top, marginTop: -top }, wide && [styles.wide, { textAlign: wide === 'left' ? 'right' : 'left' }]]} numberOfLines={1} adjustsFontSizeToFit={!wide}>
          {text}
        </CardText>
      )}
      <View style={[styles.body, isHalf && (wide ? styles.thin : styles.whole), { height: percentOf(share), backgroundColor: color }, style]} />
    </View>
  );
}

/** The colours of two columns that stand side by side, whatever the label. */
const SERIES = [colors.textFaint, colors.accent] as const;

/** The columns of a label: one, in its tone or fainter when it is not the last; or two, each in the colour of its series. */
function Sides({ bar: { share, text, tone, second }, color, isLast, hasText, isWide }: { bar: Bar; color: string; isLast: boolean; hasText: boolean; isWide: boolean }) {
  if (!second) return <Column share={share} text={hasText ? text : null} color={color} style={!isLast && !tone && styles.earlier} />;
  return (
    <>
      <Column share={share} text={hasText ? text : null} color={SERIES[0]} isHalf wide={isWide ? 'left' : undefined} />
      <Column share={second.share} text={hasText ? second.text : null} color={SERIES[1]} isHalf wide={isWide ? 'right' : undefined} />
    </>
  );
}

/** Which column is which: a square of its colour, and its name. The columns are read out with it. */
function Legend({ series, height }: { series: readonly [string, string]; height: number }) {
  const { line } = useCardScale();
  return (
    <View style={[styles.legend, { height }]} aria-hidden>
      {series.map((name, index) => (
        <View key={name} style={[styles.serie, { height: line(SERIE) }]}>
          <View style={[styles.square, { backgroundColor: SERIES[index] }]} />
          <CardText style={styles.name}>{name}</CardText>
        </View>
      ))}
    </View>
  );
}

/** The texts of the tallest column and of the last one are in sight, the others are only read out: there is no room for all. */
function Columns({ bars, series, height, width, title, onAction }: Omit<BarsProps, 'as' | 'opens'>) {
  const { fit, line } = useCardScale();
  const isWide = hasWideTexts(bars);
  const withText = isWide && fit.isNarrow(width) ? null : columnsWithText(bars);
  // The columns come first: in a low card their names are only read out.
  const legend = series && height - fit.heights.line >= fit.least ? fit.heights.line : 0;
  return (
    <>
      {series && legend ? <Legend series={series} height={legend} /> : null}
      <View style={[styles.columns, isWide && styles.room, { height: height - legend }]}>
        {bars.map((bar, index) => (
          <BarBox key={bar.key} bar={bar} title={title} style={styles.column} onAction={onAction}>
            <View style={styles.sides}>
              <Sides bar={bar} color={colorOf(bar)} isLast={index === bars.length - 1} hasText={!!withText?.has(index)} isWide={isWide} />
            </View>
            <CardText style={[styles.unit, !!series && styles.wider, { height: line(UNIT) }]} numberOfLines={1} adjustsFontSizeToFit>
              {bar.label}
            </CardText>
          </BarBox>
        ))}
      </View>
    </>
  );
}

export function Bars({ as, series, ...props }: BarsProps) {
  return as === 'list' ? <BarList {...props} /> : <Columns {...props} series={series} />;
}

/** Over a column, for its text, and under it for its name. A large text shrinks to the width of the column. */
const TOP = 18;
const UNIT = 16;
/** The name of a series. */
const SERIE = 20;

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
  sides: { flex: 1, alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'center', gap: 2 },
  fill: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  top: { color: colors.text, fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  body: { width: '60%', maxWidth: 32, minHeight: 2, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  // One of two: as close as they can be, however wide the room of their label.
  half: { maxWidth: 32 },
  whole: { width: '100%' },
  // Its text goes out to its side, over the room of the label beside it, and the column is thin to leave that room.
  wide: { width: 80, maxWidth: 80 },
  thin: { width: 14, maxWidth: '100%' },
  toLeft: { alignItems: 'flex-end' },
  toRight: { alignItems: 'flex-start' },
  room: { paddingRight: spacing.md },
  earlier: { opacity: 0.55 },
  legend: { flexDirection: 'row', gap: spacing.md },
  serie: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  square: { width: 8, height: 8, borderRadius: 2 },
  name: { color: colors.textDim, fontSize: 13 },
  unit: { maxWidth: '100%', color: colors.textDim, fontSize: 12, lineHeight: UNIT },
  // An amount over a column, and the month some of the names have, are wider than the columns, and not than the space around them.
  wider: { maxWidth: '150%', marginHorizontal: -spacing.sm },
});
