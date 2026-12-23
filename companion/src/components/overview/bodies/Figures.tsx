// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { useCardScale } from '@/overview/fit';
import { colors } from '@/theme';
import { isLong, placeFigures, wordsOf } from '@axiboard/shared/overview/content';
import type { Action, Figure } from '@axiboard/shared/overview/types';
import { CardText } from '../CardText';
import { ActionArea, TONES, type RunAction } from './parts';

// Figures: big numbers, each with its word under it, or beside it in a card of one line. The ones that fit; the last place
// says how many there are more.

const COLUMN_GAP = 12;
const LINE_GAP = 8;

type FigureBoxProps = { value: string; word: string; color: string; long: boolean; inline: boolean; label: string; width: number; height: number; open?: Action | null | undefined; onAction: RunAction };

function FigureBox({ value, word, color, long, inline, label, width, height, open, onAction }: FigureBoxProps) {
  const box = [styles.figure, inline && styles.inline, { width, height }];
  const inside: ReactNode = (
    <>
      <CardText style={[styles.value, inline && styles.valueInline, long && styles.valueLong, { color }]} numberOfLines={1}>{value}</CardText>
      <CardText style={[styles.word, inline && styles.wordInline]} numberOfLines={1}>{word}</CardText>
    </>
  );
  if (open) return <ActionArea action={open} label={label} style={box} onAction={onAction}>{inside}</ActionArea>;
  return <View style={box} accessible accessibilityLabel={label}>{inside}</View>;
}

type FiguresProps = {
  figures: readonly Figure[];
  /** Infinity where the card grows with them. */
  height: number;
  width: number;
  title: string;
  opens: Action | null;
  onAction: RunAction;
};

export function Figures({ figures, height, width, title, opens, onAction }: FiguresProps) {
  const { fit } = useCardScale();
  const inline = fit.isInline(height);
  const columns = inline ? fit.inlineFiguresIn(width) : fit.figuresIn(width);
  const { shown, rest } = placeFigures(figures, columns * fit.linesOfFigures(height));
  const places = Math.min(columns, figures.length);
  const common = { inline, width: Math.floor((width - (places - 1) * COLUMN_GAP) / places), height: fit.heights.figures - LINE_GAP, onAction };
  const count = `+${rest.length}`;
  return (
    <View style={styles.figures}>
      {shown.map((figure) => (
        <FigureBox
          key={figure.key}
          value={figure.value}
          word={figure.label}
          color={figure.tone && figure.tone !== 'neutral' ? TONES[figure.tone] : colors.text}
          long={isLong(figure)}
          label={[wordsOf(figure), figure.hint].filter(Boolean).join('. ')}
          open={figure.open}
          {...common}
        />
      ))}
      {rest.length ? <FigureBox value={count} word="more" color={colors.textDim} long={false} label={`${count} more: ${rest.map(wordsOf).join(', ')}${opens ? `. Open ${title}` : ''}`} open={opens} {...common} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  figures: { flexDirection: 'row', flexWrap: 'wrap', columnGap: COLUMN_GAP, rowGap: LINE_GAP },
  figure: { justifyContent: 'center', borderRadius: 8 },
  inline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 6 },
  value: { fontSize: 23, lineHeight: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  valueInline: { flexShrink: 0, fontSize: 19 },
  valueLong: { fontSize: 16 },
  word: { color: colors.textDim, fontSize: 13, lineHeight: 17 },
  wordInline: { flexShrink: 1 },
});
