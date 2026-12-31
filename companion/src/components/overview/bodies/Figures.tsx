// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Sheet } from '@/components/Sheet';
import { figureLookFor, FIGURES_GAP, useCardScale } from '@/overview/fit';
import { colors } from '@/theme';
import { lengthOf, moreFigure, placeFigures, placeItems, widthOfFigure, wordsOf } from '@axiboard/shared/overview/figures';
import type { Action, Figure } from '@axiboard/shared/overview/types';
import { CardText } from '../CardText';
import { wholeText } from '../explain';
import { Whole } from '../Whole';
import { ActionArea, isSecondPress, TONES, type RunAction } from './parts';

// Figures: big numbers, each with its word under it, or beside it in a card of one line. The ones that fit
// (shared/src/overview/figures.ts); the last place says how many there are more.

const LINE_GAP = 8;

/** Where a figure goes, and how it is written there. */
type FigurePlace = { width: number; height: number; isInline: boolean };

function Inside({ figure, isInline, color }: { figure: Figure; isInline: boolean; color: string }) {
  const length = lengthOf(figure);
  return (
    <>
      <CardText style={[styles.value, isInline && styles.valueInline, length !== 'short' && styles[length], { color }]} numberOfLines={1}>
        {figure.value}
      </CardText>
      <CardText style={[styles.word, isInline && styles.wordInline]} numberOfLines={1}>
        {figure.label}
      </CardText>
    </>
  );
}

type FigureBoxProps = FigurePlace & {
  figure: Figure;
  /** Its word, or its value, has no room. */
  isCut: boolean;
  /** The widget's. */
  title: string;
  onAction: RunAction;
};

/** A long press says all of a figure: what is cut, and what is good to know of it. */
function FigureBox({ figure, isCut, title, isInline, width, height, onAction }: FigureBoxProps) {
  const { tone, hint, open } = figure;
  const box = [styles.figure, isInline && styles.inline, { width, height }];
  const all = [wordsOf(figure), hint].filter(Boolean).join('. ');
  const inside = <Inside figure={figure} isInline={isInline} color={tone && tone !== 'neutral' ? TONES[tone] : colors.text} />;
  if (!open)
    return (
      <Whole title={title} text={all} isCut={isCut || !!hint} style={box}>
        {inside}
      </Whole>
    );
  return (
    <ActionArea action={open} label={all} {...((isCut || hint) && { longPress: wholeText(title, all) })} style={box} onAction={onAction}>
      {inside}
    </ActionArea>
  );
}

type MoreFiguresProps = FigurePlace & { rest: readonly Figure[]; title: string; opens: Action | null; onAction: RunAction };

/** “+2 more”, in the place of a figure: it opens the tab of the widget, or a sheet with them where it has none. */
function MoreFigures({ rest, title, opens, isInline, width, height, onAction }: MoreFiguresProps) {
  const [isOpen, setIsOpen] = useState(false);
  const figure = moreFigure(rest);
  const box = [styles.figure, isInline && styles.inline, { width, height }];
  const label = `${wordsOf(figure)}: ${rest.map(wordsOf).join(', ')}`;
  const inside: ReactNode = <Inside figure={figure} isInline={isInline} color={colors.textDim} />;
  if (opens)
    return (
      <ActionArea action={opens} label={`${label}. Open ${title}`} style={box} onAction={onAction}>
        {inside}
      </ActionArea>
    );
  return (
    <>
      <Pressable
        onPress={() => {
          if (!isSecondPress()) setIsOpen(true);
        }}
        style={({ pressed }) => [box, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        {inside}
      </Pressable>
      <Sheet
        visible={isOpen}
        title={title}
        options={rest.map((one) => {
          const { open, hint } = one;
          return {
            label: wordsOf(one),
            ...(hint && { hint }),
            disabled: !open,
            onPress: () => {
              if (open) void onAction(open, {});
            },
          };
        })}
        onClose={() => setIsOpen(false)}
        closeLabel="Close"
      />
    </>
  );
}

type ListedProps = Omit<FigureBoxProps, 'isCut'> & { /** How many names have room. */ lines: number };

/** A figure, and under it the first of what it counts, by name; a long press says all of one that is cut. */
function Listed({ lines, ...box }: ListedProps) {
  const { fit } = useCardScale();
  const { figure, width, title, onAction } = box;
  return (
    <View style={{ width }}>
      <View style={styles.over}>
        <FigureBox isCut={false} {...box} />
      </View>
      {figure.items?.slice(0, lines).map(({ key, text, open }) => (
        <ActionArea key={key} action={open} label={text} longPress={wholeText(title, text)} style={[styles.item, { height: fit.heights.row }]} onAction={onAction}>
          <CardText style={styles.name} numberOfLines={1}>
            {text}
          </CardText>
        </ActionArea>
      ))}
    </View>
  );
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
  const scale = useCardScale();
  const { fit } = scale;
  const isInline = fit.isInline(height);
  const look = figureLookFor(scale, isInline);
  const widthOf = (figure: Figure) => widthOfFigure(figure, look);
  const listed = placeItems(fit, figures, { width, height, gap: FIGURES_GAP, widthOf });
  if (listed) {
    const place: FigurePlace = { width: Math.floor((width - (listed.columns - 1) * FIGURES_GAP) / listed.columns), height: fit.heights.figures - LINE_GAP, isInline };
    return (
      <View style={[styles.figures, styles.close]}>
        {figures.map((figure) => (
          <Listed key={figure.key} figure={figure} lines={listed.lines} title={title} {...place} onAction={onAction} />
        ))}
      </View>
    );
  }
  const { shown, rest, columns } = placeFigures(figures, { width, lines: fit.linesOfFigures(height), gap: FIGURES_GAP, widthOf });
  const placeOf = (index: number): FigurePlace => ({ width: columns[index % columns.length] ?? width, height: fit.heights.figures - LINE_GAP, isInline });
  return (
    <View style={styles.figures}>
      {shown.map((figure, index) => {
        const place = placeOf(index);
        return <FigureBox key={figure.key} figure={figure} isCut={widthOf(figure) > place.width} title={title} {...place} onAction={onAction} />;
      })}
      {rest.length ? <MoreFigures rest={rest} title={title} opens={opens} {...placeOf(shown.length)} onAction={onAction} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  figures: { flexDirection: 'row', flexWrap: 'wrap', columnGap: FIGURES_GAP, rowGap: LINE_GAP },
  // Where names stand under them, the space is over the names.
  close: { rowGap: 0 },
  over: { marginBottom: LINE_GAP },
  item: { justifyContent: 'center', borderTopWidth: 1, borderTopColor: colors.border },
  name: { color: colors.text, fontSize: 13 },
  figure: { justifyContent: 'center', borderRadius: 6 },
  inline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 6 },
  value: { fontSize: 20, lineHeight: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  valueInline: { flexShrink: 0, fontSize: 20 },
  long: { fontSize: 17 },
  longest: { fontSize: 15 },
  word: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  wordInline: { flexShrink: 1 },
  pressed: { backgroundColor: 'rgba(255,255,255,0.05)' },
});
